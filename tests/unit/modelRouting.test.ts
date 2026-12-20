import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { RETIRED_MODEL_REPLACEMENTS, replaceRetiredModel } from "@/lib/modelCatalog";
import {
  isIntimateSceneContext,
  proseShowsIntimateScene,
  resolveChoiceModelChain,
  resolveCreativeModelChain,
} from "@/lib/oocNarrativeEngine";
import { normalizeLegacyModelId } from "@/components/LlmProviderSelector";

const ROOT = path.resolve(__dirname, "../..");

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(p);
    return /\.(ts|tsx)$/.test(e.name) ? [p] : [];
  });
}

describe("retired models", () => {
  it("maps every retired model to a different, non-retired model", () => {
    for (const [oldId, newId] of Object.entries(RETIRED_MODEL_REPLACEMENTS)) {
      expect(newId).not.toBe(oldId);
      expect(RETIRED_MODEL_REPLACEMENTS[newId]).toBeUndefined();
    }
  });

  it("translates saved settings that name a retired model", () => {
    expect(replaceRetiredModel("google/gemini-2.5-flash")).toBe("google/gemini-3.5-flash-lite");
    expect(normalizeLegacyModelId("sao10k/l3.1-euryale-70b")).toBe("thedrummer/skyfall-36b-v2");
    expect(normalizeLegacyModelId("anthropic/claude-sonnet-4.6")).toBe("anthropic/claude-sonnet-4.6");
  });

  it("never puts a retired model in a fallback chain", () => {
    const retired = new Set(Object.keys(RETIRED_MODEL_REPLACEMENTS));
    const chains = [
      resolveChoiceModelChain(""),
      resolveChoiceModelChain("", true),
      resolveChoiceModelChain("sao10k/l3.1-euryale-70b"),
      resolveCreativeModelChain(""),
      resolveCreativeModelChain("", true),
      resolveCreativeModelChain("anthracite-org/magnum-v4-72b", true),
    ];
    for (const chain of chains) {
      expect(chain.filter((m) => retired.has(m))).toEqual([]);
      expect(new Set(chain).size).toBe(chain.length);
    }
  });

  it("no source file outside the catalog names a retired model", () => {
    const offenders: string[] = [];
    for (const dir of ["app", "lib", "components"]) {
      for (const file of sourceFiles(path.join(ROOT, dir))) {
        if (file.endsWith(path.join("lib", "modelCatalog.ts"))) continue;
        const text = fs.readFileSync(file, "utf8");
        for (const oldId of Object.keys(RETIRED_MODEL_REPLACEMENTS)) {
          if (text.includes(`"${oldId}"`)) offenders.push(`${path.relative(ROOT, file)}: ${oldId}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe("proseShowsIntimateScene", () => {
  it.each([
    ["everyday prose with common words", 'A merchant licked his lips and leaned in, knees cracking. "North." A shiver of wind.', false],
    ["bed and ankle", "She sat on the edge of the bed, rubbing her ankle after the long march.", false],
    ["a single suggestive word", "Mira kicked off her boots and curled up barefoot on the couch.", false],
    ["a kiss", "He kissed her slowly, lips parting, her tongue brushing his.", true],
    ["undressing", "She began to undress, letting the robe fall from her shoulders.", true],
    ["straddling", "She straddled his lap, breath catching.", true],
  ])("%s", (_label, prose, expected) => {
    expect(proseShowsIntimateScene(prose)).toBe(expected);
  });
});

describe("isIntimateSceneContext (picks the narration model)", () => {
  const opening =
    "Evelyn leans back against the balustrade. A faint, razor-thin smile touches her lips as she studies the stranger.";

  it("ignores everyday narration in recent history (found in a playtest)", () => {
    expect(
      isIntimateSceneContext({
        actionText: "I step into the lantern light and tell her I'm only passing through.",
        recentHistory: [{ speaker: "Evelyn", text: opening }],
      })
    ).toBe(false);
  });

  it("still reacts to what the player writes", () => {
    expect(isIntimateSceneContext({ actionText: "I lean in and kiss her." })).toBe(true);
    expect(isIntimateSceneContext({ actionText: "[Flirt/Tease]: 'Nice view.' + wink" })).toBe(false);
    expect(isIntimateSceneContext({ actionText: "[Tease/Bold]: 'Careful now.' + grin" })).toBe(true);
  });

  it("still reacts to an explicit scene already under way", () => {
    expect(
      isIntimateSceneContext({
        actionText: "I hold her gaze.",
        recentHistory: [{ speaker: "Mira", text: "She let the robe slip and began to undress." }],
      })
    ).toBe(true);
  });

  it("still uses relationship meters and wardrobe", () => {
    expect(isIntimateSceneContext({ actionText: "Hello.", presentCompanions: [{ affection: 55 }] })).toBe(true);
    expect(isIntimateSceneContext({ actionText: "Hello.", presentCompanions: [{ activeWardrobe: "nightwear" }] })).toBe(true);
  });
});
