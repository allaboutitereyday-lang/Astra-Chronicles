/**
 * Save-format versioning.
 *
 * Every save is stamped with `formatVersion`. Saves written before versioning existed
 * count as version 1. When the save shape changes:
 *   1. bump SAVE_FORMAT_VERSION,
 *   2. add a migration { from: N, to: N + 1 } to SAVE_MIGRATIONS that turns an
 *      old save into the new shape (pure function: copy, don't mutate),
 *   3. add a test with a real old save in tests/unit/saveFormat.test.ts.
 * Migrations run in order before normalizeSaveSlotData, which keeps doing the
 * defensive clean-up for missing or broken fields.
 *
 * A save from a newer version than this build understands still loads (unknown
 * fields pass through), but saveStorage keeps a backup before overwriting it, because
 * this build would drop the fields it doesn't know.
 */

export const SAVE_FORMAT_VERSION = 1;

/** Version assumed for saves written before versioning existed. */
export const UNVERSIONED_SAVE_VERSION = 1;

export interface SaveMigration {
  from: number;
  to: number;
  /** One line on what changed, for the console when a save is upgraded. */
  describe: string;
  migrate: (save: Record<string, any>) => Record<string, any>;
}

/** Ordered migrations. Empty while the format is still at version 1. */
export const SAVE_MIGRATIONS: SaveMigration[] = [];

export function saveFormatVersionOf(save: unknown): number {
  const v = (save as { formatVersion?: unknown } | null)?.formatVersion;
  return typeof v === "number" && Number.isInteger(v) && v >= 1 ? v : UNVERSIONED_SAVE_VERSION;
}

export interface MigrationResult {
  save: Record<string, any>;
  fromVersion: number;
  /** Migrations applied, in order. */
  applied: string[];
  /** The save comes from a newer build than this one. */
  isFromNewerBuild: boolean;
}

/**
 * Brings a raw save up to SAVE_FORMAT_VERSION. Non-objects are returned unchanged
 * (normalizeSaveSlotData rejects them). Throws only if the migration list has a gap,
 * which is a programming error caught by the tests.
 */
export function migrateSave(
  raw: unknown,
  migrations: SaveMigration[] = SAVE_MIGRATIONS,
  targetVersion: number = SAVE_FORMAT_VERSION
): MigrationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { save: raw as any, fromVersion: UNVERSIONED_SAVE_VERSION, applied: [], isFromNewerBuild: false };
  }
  const fromVersion = saveFormatVersionOf(raw);
  if (fromVersion > targetVersion) {
    return { save: raw as Record<string, any>, fromVersion, applied: [], isFromNewerBuild: true };
  }

  let save = raw as Record<string, any>;
  let version = fromVersion;
  const applied: string[] = [];
  while (version < targetVersion) {
    const step = migrations.find((m) => m.from === version);
    if (!step || step.to !== version + 1) {
      throw new Error(`No save migration from format version ${version}`);
    }
    save = { ...step.migrate(save), formatVersion: step.to };
    applied.push(`v${step.from}→v${step.to}: ${step.describe}`);
    version = step.to;
  }
  return { save: { ...save, formatVersion: version }, fromVersion, applied, isFromNewerBuild: false };
}
