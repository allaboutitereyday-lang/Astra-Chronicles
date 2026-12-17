/**
 * Turn replay tests: one recorded turn per world, run through the real /api/turn
 * route (streaming on, as the play page uses it) with the model replies served
 * from fixtures. Each test checks the full turn result against a snapshot, so any
 * change in how the engine builds prompts or applies state shows up here.
 *
 *   npm test                         replay (offline, free)
 *   npm run test:record              re-record fixtures with real model calls (costs a few cents)
 *   UPDATE_PROMPT_HASHES=1 npm test  accept intended prompt changes, keep recorded replies
 *   npx vitest -u                    accept intended result changes (review the snapshot diff!)
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { installModelFetch, seededRandom } from "../helpers/llmFixtures";

vi.mock("@/lib/userAccess", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/userAccess")>();
  return {
    ...actual,
    // Never touch data/usage_tracking.json from tests.
    recordUserTurn: vi.fn((key: string) => ({
      key,
      name: "Replay Tester",
      role: "admin",
      maxTurns: -1,
      turnsUsed: 1,
      remainingTurns: -1,
      totalTokens: 0,
      promptTokens: 0,
      completionTokens: 0,
    })),
  };
});

const ROOT = path.resolve(__dirname, "../..");
const FIXTURE_DIR = path.join(__dirname, "fixtures");
// `npm run test:record` runs vitest with --mode record (works the same on Windows and macOS/Linux).
const RECORD = process.env.RECORD_FIXTURES === "1" || import.meta.env.MODE === "record";
const TEST_KEY = "REPLAY-TEST-KEY";

function loadStory(id: string) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, "data/stories", `${id}.json`), "utf8"));
}

/** A realistic mid-game request for a world: its opening scene, first companions present. */
function buildTurnBody(storyId: string, action: string, modelId?: string) {
  const story = loadStory(storyId);
  const node = story.startingNodes?.[0] ?? {};
  const presentNames: string[] = Array.isArray(node.presentCompanions) ? node.presentCompanions : [];
  const companions: any[] = Array.isArray(story.companions) ? story.companions : [];
  const partyMembers = companions.slice(0, 4).map((c, i) => ({
    ...c,
    isPresent: presentNames.length > 0 ? presentNames.includes(c.name) : i === 0,
  }));
  return {
    stream: true,
    ...(modelId ? { modelId } : {}),
    action,
    isCustom: true,
    storyContext: story,
    narrativeDepth: "standard",
    max_tokens: 900,
    gameState: {
      location: node.location || story.worldContext?.settingName || "Unknown",
      speaker: node.speaker || "Narrator",
      dialogue: String(node.dialogue || "").slice(0, 600),
      mood: "Curious",
      presentCompanions: partyMembers.filter((c) => c.isPresent).map((c) => c.name),
    },
    playerProfile: {
      name: "Kai Ward",
      role: "Wanderer",
      race: "Human",
      gender: "Male",
      level: 2,
      gold: 120,
      stats: { hp: 24, maxHp: 24, mp: 10, maxMp: 10, str: 6, int: 5, dex: 7 },
      inventory: [{ id: "itm_rope", name: "Coil of Rope", rarity: "common", description: "Fifty feet of hemp." }],
      gear: { weapon: "Short Sword", armor: "Leather Jerkin" },
    },
    partyMembers,
    recentHistory: [
      { speaker: node.speaker || "Narrator", text: String(node.dialogue || "The scene opens.").slice(0, 400) },
    ],
    plotMemories: ["Kai arrived the day before and is still learning the lay of the land."],
    currentTurnNumber: 3,
  };
}

const WORLDS: Array<{ id: string; action: string }> = [
  { id: "astra-chronicles", action: "I ask the nearest guard where I can find work, keeping my voice friendly." },
  { id: "ash-and-velvet", action: "I offer to help with the dishes and ask how everyone's day went." },
  { id: "starfall-labyrinth", action: "I check the notice board by the Star Gate for a first-floor party request." },
  { id: "port-solaris", action: "I order a drink at the bar and listen for rumours about the harbour." },
  { id: "sovereign-spire", action: "I bow politely and ask who holds authority on these terraces." },
  { id: "neon-eclipse", action: "I scan the server racks for an open terminal and keep watch on the door." },
];

async function runStreamedTurn(body: unknown) {
  const { POST } = await import("@/app/api/turn/route");
  const res = await POST(
    new Request("http://localhost/api/turn", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-key": TEST_KEY },
      body: JSON.stringify(body),
    })
  );
  const text = await res.text();
  const events = text
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
  return { contentType: res.headers.get("content-type") || "", events };
}

describe("turn replay", () => {
  beforeAll(() => {
    process.env.ALLOWED_USERS = JSON.stringify({
      [TEST_KEY]: { name: "Replay Tester", maxTurns: -1, role: "admin" },
    });
    if (RECORD) {
      const env = fs.readFileSync(path.join(ROOT, ".env.local"), "utf8");
      const key = /^OPENROUTER_API_KEY=(.+)$/m.exec(env)?.[1]?.trim();
      if (!key) throw new Error("Recording needs OPENROUTER_API_KEY in .env.local");
      process.env.OPENROUTER_API_KEY = key;
      fs.mkdirSync(FIXTURE_DIR, { recursive: true });
    } else {
      process.env.OPENROUTER_API_KEY = "sk-or-replay-placeholder";
    }
  });

  beforeEach(() => {
    // Pin the clock and randomness so replays are identical.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T20:00:00Z"));
    vi.spyOn(Math, "random").mockImplementation(seededRandom(42));
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // two-pass: the default engine (streamed prose, then a state pass).
  // single-pass: the JSON engine used when two-pass fails or a local model runs.
  const MODES = [
    { name: "two-pass", suffix: "", modelId: undefined },
    { name: "single-pass", suffix: ".single-pass", modelId: "single-pass-flash" },
  ] as const;

  for (const mode of MODES) for (const world of WORLDS) {
    const fixtureFile = path.join(FIXTURE_DIR, `${world.id}${mode.suffix}.json`);
    const available = RECORD || fs.existsSync(fixtureFile);

    it.runIf(available)(`${world.id} (${mode.name}): turn matches the recorded result`, async () => {
      const modelFetch = installModelFetch(fixtureFile, RECORD ? "record" : "replay");
      try {
        const { contentType, events } = await runStreamedTurn(buildTurnBody(world.id, world.action, mode.modelId));

        expect(contentType).toContain("application/x-ndjson");
        const final = events.at(-1);
        expect(final?.type).toBe("final");
        expect(final.status).toBe(200);

        const prose = events.filter((e) => e.type === "prose");
        if (mode.name === "two-pass") expect(prose.length).toBeGreaterThan(0);
        expect(prose.every((e) => !String(e.text).includes("==="))).toBe(true);

        const data = final.data;
        expect(typeof data.narrative_text).toBe("string");
        expect(data.narrative_text.length).toBeGreaterThan(100);
        expect(Array.isArray(data.suggested_choices)).toBe(true);
        expect(data.suggested_choices.length).toBeGreaterThanOrEqual(2);

        expect(data).toMatchSnapshot();
        expect(modelFetch.unusedCalls()).toBe(0);
        modelFetch.persist();
      } finally {
        modelFetch.restore();
      }
    });
  }
});
