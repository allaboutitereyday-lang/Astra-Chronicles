import { describe, expect, it } from "vitest";
import { sanitizeTurnResponse } from "@/lib/turnStateSchema";

const paths = (issues: { path: string }[]) => issues.map((i) => i.path);

describe("sanitizeTurnResponse", () => {
  it("leaves a well-formed reply untouched and reports nothing", () => {
    const reply = {
      speaker: "Mira",
      narrative_text: "Rain hammered the shutters.",
      suggested_choices: ["[A]: 'x' + y", "[B]: 'x' + y"],
      state_updates: { affection_delta: 1, present_companions: ["Mira"], story_clash: null, extra_world_field: 7 },
      player_progression: { exp_gained: 20, items_dropped: [{ name: "Rope", type: "material", rarity: "common" }] },
      _userStats: { turnsUsed: 3 },
    };
    const { data, issues } = sanitizeTurnResponse(structuredClone(reply));
    expect(issues).toEqual([]);
    expect(data).toEqual(reply);
  });

  it("keeps fields the model left out absent", () => {
    const { data } = sanitizeTurnResponse({ narrative_text: "x", state_updates: { mood: "calm" } });
    expect("player_progression" in data).toBe(false);
    expect("affection_delta" in (data.state_updates as object)).toBe(false);
  });

  it("converts numbers sent as text instead of letting them concatenate", () => {
    const { data, issues } = sanitizeTurnResponse({
      player_progression: { exp_gained: "15", hp_change: "-8" },
      state_updates: { affection_delta: "2", cash_delta: "x" },
    });
    expect(data.player_progression).toMatchObject({ exp_gained: 15, hp_change: -8 });
    expect(data.state_updates).toMatchObject({ affection_delta: 2, cash_delta: 0 });
    expect(paths(issues)).toEqual(
      expect.arrayContaining(["player_progression.exp_gained", "state_updates.cash_delta"])
    );
  });

  it("repairs lists and objects of the wrong shape", () => {
    const { data } = sanitizeTurnResponse({
      suggested_choices: "[A]: 'only one' + act",
      narrative_text: ["Para one.", "Para two."],
      state_updates: { present_companions: ["Mira", 4, { name: "x" }], story_clash: "none" },
      player_progression: { gear_granted: "Sword", items_dropped: "a sword" },
    });
    expect(data.suggested_choices).toEqual(["[A]: 'only one' + act"]);
    expect(data.narrative_text).toBe("Para one.\n\nPara two.");
    expect(data.state_updates?.present_companions).toEqual(["Mira", "4"]);
    expect(data.state_updates?.story_clash).toBeNull();
    expect(data.player_progression?.gear_granted).toBeNull();
    expect(data.player_progression?.items_dropped).toEqual([]);
  });

  it("drops loot without a name and fixes unknown enum values", () => {
    const { data } = sanitizeTurnResponse({
      player_progression: {
        items_dropped: [
          { name: "Moon Blade", type: "Weapon", rarity: "legendary" },
          { description: "no name" },
          "junk",
        ],
      },
    });
    expect(data.player_progression?.items_dropped).toEqual([
      { name: "Moon Blade", type: "weapon", rarity: "common" },
    ]);
  });

  it("checks quest updates and new quests", () => {
    const { data } = sanitizeTurnResponse({
      system_updates: {
        quest_updates: [
          { quest_id: "q1", status: "done", completed_objective_indices: [0, "1", -1, "x"] },
          { status: "completed" },
        ],
        new_quest: {
          id: "q2",
          difficulty: "SSS",
          objectives: ["Find the board", { text: "Sign on", completed: "false" }, 3],
          rewards: { exp: "-40", gold: "120" },
        },
      },
    });
    expect(data.system_updates?.quest_updates).toEqual([
      { quest_id: "q1", status: "active", completed_objective_indices: [0, 1] },
    ]);
    expect(data.system_updates?.new_quest).toMatchObject({
      difficulty: "D",
      objectives: ["Find the board", { text: "Sign on", completed: false }],
      rewards: { exp: 0, gold: 120 },
    });
  });

  it("keeps enemy HP whole and non-negative", () => {
    const { data } = sanitizeTurnResponse({
      state_updates: { story_clash: { isActive: "true", enemyHp: -12.6, enemyMaxHp: 0, threatRank: "s" } },
    });
    expect(data.state_updates?.story_clash).toMatchObject({ isActive: true, enemyHp: 0, enemyMaxHp: 1, threatRank: "S" });
  });
});
