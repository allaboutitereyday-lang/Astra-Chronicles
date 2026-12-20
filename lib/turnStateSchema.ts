/**
 * Schema for the game-state part of a turn reply, checked before the route applies it.
 *
 * Models occasionally return the right field with the wrong shape: a number as text
 * ("15"), a single string where a list belongs, an object where a string belongs, or
 * an unknown enum value. Each field here repairs or drops its own bad value, so one
 * bad field never costs the player the whole turn. Every repair is reported so it can
 * be logged.
 *
 * Shape only: game-balance limits (EXP per turn, HP loss, affection pacing) stay in
 * the deterministic engines that already enforce them. Unknown keys pass through
 * untouched, and a field the model left out stays left out.
 */
import { z } from "zod";

export interface TurnStateIssue {
  path: string;
  problem: string;
}

// Repairs are reported through this collector while sanitizeTurnResponse runs.
// Parsing is synchronous, so one module-level collector is safe.
let issues: TurnStateIssue[] | null = null;
function report(path: string, problem: string) {
  issues?.push({ path, problem });
}

function describe(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "a list";
  if (typeof value === "string") return value.length > 24 ? `text "${value.slice(0, 24)}…"` : `text "${value}"`;
  return typeof value === "object" ? "an object" : `${typeof value} ${String(value)}`;
}

/** A number. Numeric text is converted; anything else becomes `fallback`. */
function num(path: string, opts: { int?: boolean; min?: number; fallback?: number } = {}) {
  const fallback = opts.fallback ?? 0;
  return z
    .unknown()
    .transform((v) => {
      let n: number;
      if (typeof v === "number" && Number.isFinite(v)) n = v;
      else if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) {
        n = Number(v);
        report(path, `number sent as ${describe(v)}`);
      } else if (v === null) {
        return fallback;
      } else {
        report(path, `expected a number, got ${describe(v)}`);
        return fallback;
      }
      if (opts.int) n = Math.round(n);
      if (opts.min !== undefined && n < opts.min) {
        report(path, `${n} is below ${opts.min}`);
        n = opts.min;
      }
      return n;
    })
    .optional();
}

/** true/false. "true"/"false" text is converted; anything else becomes false. */
function bool(path: string) {
  return z
    .unknown()
    .transform((v) => {
      if (typeof v === "boolean") return v;
      if (v === "true" || v === "false") {
        report(path, `boolean sent as ${describe(v)}`);
        return v === "true";
      }
      if (v !== null) report(path, `expected true/false, got ${describe(v)}`);
      return false;
    })
    .optional();
}

/** Text or null. Numbers become text; a list of strings is joined into paragraphs. */
function text(path: string) {
  return z
    .unknown()
    .transform((v): string | null => {
      if (typeof v === "string" || v === null) return v;
      if (typeof v === "number" || typeof v === "boolean") return String(v);
      if (Array.isArray(v) && v.every((p) => typeof p === "string")) {
        report(path, "paragraphs sent as a list");
        return v.join("\n\n");
      }
      report(path, `expected text, got ${describe(v)}`);
      return null;
    })
    .optional();
}

/** One of a fixed set of values (case-insensitive); anything else becomes `fallback`. */
function oneOf<T extends string>(path: string, values: readonly T[], fallback: T) {
  return z
    .unknown()
    .transform((v): T => {
      const match = typeof v === "string" ? values.find((x) => x.toLowerCase() === v.trim().toLowerCase()) : undefined;
      if (match) return match;
      report(path, `${describe(v)} is not one of ${values.join("/")}`);
      return fallback;
    })
    .optional();
}

/** A list of text. A single string becomes a one-item list; other entries are dropped. */
function textList(path: string) {
  return z
    .unknown()
    .transform((v): string[] | null => {
      if (v === null) return null;
      if (typeof v === "string") {
        report(path, "single text sent instead of a list");
        return v.trim() ? [v] : [];
      }
      if (!Array.isArray(v)) {
        report(path, `expected a list, got ${describe(v)}`);
        return [];
      }
      const out: string[] = [];
      v.forEach((item, i) => {
        if (typeof item === "string") out.push(item);
        else if (typeof item === "number") out.push(String(item));
        else report(`${path}[${i}]`, `dropped ${describe(item)}`);
      });
      return out;
    })
    .optional();
}

/** A list of whole numbers ≥ 0 (indices). */
function indexList(path: string) {
  return z
    .unknown()
    .transform((v): number[] => {
      if (!Array.isArray(v)) {
        if (v !== null) report(path, `expected a list, got ${describe(v)}`);
        return [];
      }
      return v.flatMap((item, i) => {
        const n = typeof item === "number" ? item : typeof item === "string" ? Number(item) : NaN;
        if (Number.isInteger(n) && n >= 0) return [n];
        report(`${path}[${i}]`, `dropped ${describe(item)}`);
        return [];
      });
    })
    .optional();
}

/** An object with known fields (unknown fields kept), or null. */
function obj<S extends z.ZodRawShape>(path: string, shape: S) {
  const schema = z.looseObject(shape);
  return z
    .unknown()
    .transform((v): z.output<typeof schema> | null => {
      if (v === null) return null;
      if (typeof v !== "object" || Array.isArray(v)) {
        report(path, `expected an object, got ${describe(v)}`);
        return null;
      }
      return schema.parse(v);
    })
    .optional();
}

/**
 * A list of objects; entries that are not objects, or fail `keep`, are dropped.
 * With `allowText`, plain-text entries are kept as they are (for lists the engine
 * also accepts in short form, such as quest objectives).
 */
function objList<S extends z.ZodRawShape>(
  path: string,
  shape: (itemPath: string) => S,
  keep: (item: Record<string, unknown>) => boolean = () => true,
  opts: { allowText?: boolean } = {}
) {
  return z
    .unknown()
    .transform((v) => {
      if (v === null) return null;
      if (!Array.isArray(v)) {
        report(path, `expected a list, got ${describe(v)}`);
        return [];
      }
      const out: Array<Record<string, unknown> | string> = [];
      v.forEach((item, i) => {
        const itemPath = `${path}[${i}]`;
        if (opts.allowText && typeof item === "string") {
          if (item.trim()) out.push(item);
          return;
        }
        if (typeof item !== "object" || item === null || Array.isArray(item)) {
          report(itemPath, `dropped ${describe(item)}`);
          return;
        }
        const parsed = z.looseObject(shape(itemPath)).parse(item) as Record<string, unknown>;
        if (keep(parsed)) out.push(parsed);
        else report(itemPath, "dropped: missing required fields");
      });
      return out;
    })
    .optional();
}

const hasText = (v: unknown) => typeof v === "string" && v.trim().length > 0;

export const ITEM_TYPES = ["weapon", "armor", "relic", "consumable", "material"] as const;
export const ITEM_RARITIES = ["common", "uncommon", "rare", "relic", "cursed"] as const;
export const QUEST_STATUSES = ["active", "completed", "failed"] as const;
export const QUEST_TYPES = ["scenario", "sub", "urgent", "hidden", "penalty"] as const;
export const RANKS = ["E", "D", "C", "B", "A", "S"] as const;
export const QUEST_DIFFICULTIES = [...RANKS, "Calamity"] as const;

const ASH_VELVET_DELTAS = [
  "lust_delta",
  "sensitivity_delta",
  "submission_delta",
  "trust_delta",
  "jealousy_delta",
  "vice_delta",
  "composure_delta",
  "cash_delta",
] as const;

export const turnResponseSchema = z.looseObject({
  speaker: text("speaker"),
  // Expression and wardrobe keys vary per world and art set, so only the type is checked.
  expression_key: text("expression_key"),
  player_execution: text("player_execution"),
  narrative_text: text("narrative_text"),
  narrative: text("narrative"),
  mechanics: text("mechanics"),
  new_memory_unlocked: text("new_memory_unlocked"),
  suggested_choices: textList("suggested_choices"),

  state_updates: obj("state_updates", {
    current_location: text("state_updates.current_location"),
    mood: text("state_updates.mood"),
    expression_key: text("state_updates.expression_key"),
    wardrobe_key: text("state_updates.wardrobe_key"),
    affected_companion: text("state_updates.affected_companion"),
    affection_delta: num("state_updates.affection_delta"),
    ...Object.fromEntries(ASH_VELVET_DELTAS.map((k) => [k, num(`state_updates.${k}`)])),
    advance_time_slot: bool("state_updates.advance_time_slot"),
    companion_sentiment: text("state_updates.companion_sentiment"),
    new_plot_memory: text("state_updates.new_plot_memory"),
    present_companions: textList("state_updates.present_companions"),
    newly_encountered_heroines: textList("state_updates.newly_encountered_heroines"),
    core_memory_unlocked: obj("state_updates.core_memory_unlocked", {
      id: text("state_updates.core_memory_unlocked.id"),
      title: text("state_updates.core_memory_unlocked.title"),
      summary: text("state_updates.core_memory_unlocked.summary"),
    }),
    knowledge_unlocked: obj("state_updates.knowledge_unlocked", {
      knowsName: bool("state_updates.knowledge_unlocked.knowsName"),
      knowsClass: bool("state_updates.knowledge_unlocked.knowsClass"),
      knowsOrigin: bool("state_updates.knowledge_unlocked.knowsOrigin"),
      learned_fact: text("state_updates.knowledge_unlocked.learned_fact"),
    }),
    story_clash: obj("state_updates.story_clash", {
      isActive: bool("state_updates.story_clash.isActive"),
      enemyName: text("state_updates.story_clash.enemyName"),
      enemyHp: num("state_updates.story_clash.enemyHp", { int: true, min: 0 }),
      enemyMaxHp: num("state_updates.story_clash.enemyMaxHp", { int: true, min: 1, fallback: 1 }),
      enemyDesc: text("state_updates.story_clash.enemyDesc"),
      enemyVisualPrompt: text("state_updates.story_clash.enemyVisualPrompt"),
      threatRank: oneOf("state_updates.story_clash.threatRank", RANKS, "C"),
      enemyArchetype: text("state_updates.story_clash.enemyArchetype"),
      enemyAttackPower: num("state_updates.story_clash.enemyAttackPower", { min: 0 }),
      tacticalObjective: text("state_updates.story_clash.tacticalObjective"),
    }),
  }),

  player_progression: obj("player_progression", {
    exp_gained: num("player_progression.exp_gained", { int: true }),
    exp_reason: text("player_progression.exp_reason"),
    hp_change: num("player_progression.hp_change", { int: true }),
    mp_change: num("player_progression.mp_change", { int: true }),
    vitals_reason: text("player_progression.vitals_reason"),
    new_ability_unlocked: text("player_progression.new_ability_unlocked"),
    gear_granted: obj("player_progression.gear_granted", {
      weapon: text("player_progression.gear_granted.weapon"),
      armor: text("player_progression.gear_granted.armor"),
      relic: text("player_progression.gear_granted.relic"),
    }),
    items_dropped: objList(
      "player_progression.items_dropped",
      (p) => ({
        id: text(`${p}.id`),
        name: text(`${p}.name`),
        type: oneOf(`${p}.type`, ITEM_TYPES, "material"),
        rarity: oneOf(`${p}.rarity`, ITEM_RARITIES, "common"),
        description: text(`${p}.description`),
        effect: text(`${p}.effect`),
      }),
      (item) => hasText(item.name)
    ),
  }),

  system_updates: obj("system_updates", {
    plausibility_delta: num("system_updates.plausibility_delta"),
    plausibility_reason: text("system_updates.plausibility_reason"),
    system_announcement: text("system_updates.system_announcement"),
    quest_updates: objList(
      "system_updates.quest_updates",
      (p) => ({
        quest_id: text(`${p}.quest_id`),
        status: oneOf(`${p}.status`, QUEST_STATUSES, "active"),
        completed_objective_indices: indexList(`${p}.completed_objective_indices`),
        progress_note: text(`${p}.progress_note`),
      }),
      (u) => hasText(u.quest_id)
    ),
    new_quest: obj("system_updates.new_quest", {
      id: text("system_updates.new_quest.id"),
      title: text("system_updates.new_quest.title"),
      description: text("system_updates.new_quest.description"),
      type: oneOf("system_updates.new_quest.type", QUEST_TYPES, "sub"),
      difficulty: oneOf("system_updates.new_quest.difficulty", QUEST_DIFFICULTIES, "D"),
      objectives: objList(
        "system_updates.new_quest.objectives",
        (p) => ({ text: text(`${p}.text`), completed: bool(`${p}.completed`) }),
        (o) => hasText(o.text),
        { allowText: true }
      ),
      rewards: obj("system_updates.new_quest.rewards", {
        exp: num("system_updates.new_quest.rewards.exp", { int: true, min: 0 }),
        gold: num("system_updates.new_quest.rewards.gold", { int: true, min: 0 }),
        items: textList("system_updates.new_quest.rewards.items"),
      }),
    }),
  }),

  death_event: obj("death_event", {
    is_fatal: bool("death_event.is_fatal"),
    cause_of_death: text("death_event.cause_of_death"),
    killer_or_hazard: text("death_event.killer_or_hazard"),
  }),

  timeline_echo_unlocked: obj("timeline_echo_unlocked", {
    title: text("timeline_echo_unlocked.title"),
    summary: text("timeline_echo_unlocked.summary"),
    foreshadow_key: text("timeline_echo_unlocked.foreshadow_key"),
  }),

  starfall_updates: obj("starfall_updates", {
    floor_cleared: bool("starfall_updates.floor_cleared"),
    hero_casualties: objList(
      "starfall_updates.hero_casualties",
      (p) => ({ name: text(`${p}.name`), cause: text(`${p}.cause`) }),
      (c) => hasText(c.name)
    ),
    star_shards_earned: num("starfall_updates.star_shards_earned", { int: true, min: 0 }),
    master_command: text("starfall_updates.master_command"),
    master_trust_delta: num("starfall_updates.master_trust_delta", { int: true }),
  }),
});

export type TurnResponse = z.output<typeof turnResponseSchema>;

/**
 * Repairs the shape of a turn reply. Never throws for bad fields: it returns the
 * repaired reply plus a list of what was changed.
 */
export function sanitizeTurnResponse<T extends Record<string, unknown>>(
  raw: T
): { data: T & TurnResponse; issues: TurnStateIssue[] } {
  const collected: TurnStateIssue[] = [];
  issues = collected;
  try {
    return { data: turnResponseSchema.parse(raw) as T & TurnResponse, issues: collected };
  } finally {
    issues = null;
  }
}
