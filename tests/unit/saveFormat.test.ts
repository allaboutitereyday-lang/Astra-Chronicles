import { describe, expect, it } from "vitest";
import { migrateSave, saveFormatVersionOf, SAVE_FORMAT_VERSION, type SaveMigration } from "@/lib/saveFormat";
import { normalizeSaveSlotData } from "@/lib/saveStorage";

const oldSave = () => ({
  slotId: 1,
  savedAt: "yesterday",
  player: { name: "Kai", level: 3, stats: { hp: 20, maxHp: 30 } },
  playerAvatar: null,
  gameState: { location: "Imperial Capital Imperium", speaker: "Evelyn" },
  party: [],
  memories: [],
  chatLog: [],
});

describe("migrateSave", () => {
  it("treats saves from before versioning as version 1", () => {
    expect(saveFormatVersionOf(oldSave())).toBe(1);
    expect(saveFormatVersionOf({ formatVersion: "2" })).toBe(1);
    const r = migrateSave(oldSave());
    expect(r.fromVersion).toBe(1);
    expect(r.save.formatVersion).toBe(SAVE_FORMAT_VERSION);
  });

  it("applies migrations in order and never mutates the input", () => {
    const migrations: SaveMigration[] = [
      { from: 1, to: 2, describe: "rename gold", migrate: (s) => ({ ...s, coins: s.gold, gold: undefined }) },
      { from: 2, to: 3, describe: "double coins", migrate: (s) => ({ ...s, coins: s.coins * 2 }) },
    ];
    const input = { gold: 5 };
    const r = migrateSave(input, migrations, 3);
    expect(r.save).toMatchObject({ coins: 10, formatVersion: 3 });
    expect(r.applied).toHaveLength(2);
    expect(input).toEqual({ gold: 5 });
    expect(migrateSave({ formatVersion: 2, coins: 1 }, migrations, 3).save.coins).toBe(2);
  });

  it("refuses a gap in the migration list", () => {
    expect(() => migrateSave({}, [{ from: 1, to: 3, describe: "", migrate: (s) => s }], 3)).toThrow(/version 1/);
  });

  it("flags saves from a newer build and leaves them untouched", () => {
    const newer = { ...oldSave(), formatVersion: SAVE_FORMAT_VERSION + 1, futureField: { x: 1 } };
    const r = migrateSave(newer);
    expect(r.isFromNewerBuild).toBe(true);
    expect(r.save).toBe(newer);
  });

  it("migration list covers every version up to the current one", () => {
    expect(() => migrateSave({ ...oldSave() })).not.toThrow();
  });
});

describe("normalizeSaveSlotData", () => {
  it("stamps the version on old saves and keeps unknown fields of newer ones", () => {
    expect(normalizeSaveSlotData(oldSave())?.formatVersion).toBe(SAVE_FORMAT_VERSION);
    const newer = normalizeSaveSlotData({ ...oldSave(), formatVersion: 99, futureField: "kept" }) as any;
    expect(newer.formatVersion).toBe(99);
    expect(newer.futureField).toBe("kept");
  });
});
