import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isWorld, resolveWorld } from "@/lib/worlds";
import { defaultPrompts } from "@/lib/worlds/default";

const ctx = { playerName: "Kai Ward", playerFirstName: "Kai" };

describe("resolveWorld", () => {
  it.each([
    ["ash-and-velvet", "ash-and-velvet"],
    ["starfall-labyrinth", "starfall-labyrinth"],
    ["port-solaris", "port-solaris"],
    ["astra-chronicles", "default"],
    ["sovereign-spire", "default"],
    ["neon-eclipse", "default"],
  ])("preset story %s uses the %s world", (storyId, worldId) => {
    const story = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, "../../data/stories", `${storyId}.json`), "utf8")
    );
    expect(resolveWorld(story).id).toBe(worldId);
  });

  it("applies Ash & Velvet rules to any adult-rated custom story", () => {
    expect(resolveWorld({ id: "my-custom", contentRating: "adult_18" }).id).toBe("ash-and-velvet");
  });

  it("falls back to the default world", () => {
    expect(resolveWorld(null).id).toBe("default");
    expect(resolveWorld({ id: "custom-123" }).id).toBe("default");
    expect(isWorld({ id: "port-solaris" }, "port-solaris")).toBe(true);
    expect(isWorld({ id: "port-solaris" }, "starfall-labyrinth")).toBe(false);
  });
});

describe("world prompt packs", () => {
  it("every world fills every prompt piece", () => {
    for (const id of ["ash-and-velvet", "starfall-labyrinth", "port-solaris", "custom"]) {
      const { prompts } = resolveWorld({ id });
      for (const key of Object.keys(defaultPrompts) as Array<keyof typeof defaultPrompts>) {
        expect(typeof prompts[key](ctx)).toBe("string");
      }
      expect(prompts.choiceExamples(ctx).split("\n").filter((l) => l.trim().startsWith("- ")).length).toBe(4);
    }
  });

  it("each world states its own death rules", () => {
    expect(resolveWorld({ id: "custom" }).prompts.stakesDirective(ctx)).toContain("PROTAGONIST DEATH");
    expect(resolveWorld({ id: "starfall-labyrinth" }).prompts.stakesDirective(ctx)).toContain("Kai Ward");
    expect(resolveWorld({ id: "port-solaris" }).prompts.stakesDirective(ctx)).toContain('"death_event" MUST ALWAYS BE null');
  });

  it("world-only schema fields appear only in their world", () => {
    expect(resolveWorld({ id: "starfall-labyrinth" }).prompts.worldUpdatesSchemaFields(ctx)).toContain("starfall_updates");
    expect(resolveWorld({ id: "port-solaris" }).prompts.worldUpdatesSchemaFields(ctx)).toBe("");
    expect(resolveWorld({ id: "ash-and-velvet" }).prompts.speakerMeterSchemaFields(ctx)).toContain("lust_delta");
    expect(resolveWorld({ id: "custom" }).prompts.speakerMeterSchemaFields(ctx)).toBe("");
  });
});
