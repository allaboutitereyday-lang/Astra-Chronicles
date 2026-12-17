/**
 * Deterministic rules for loot and equipment.
 *
 * The model narrates what the player finds; these rules decide what actually enters
 * the inventory and what gets equipped. Before this, the client equipped any name the
 * model put in "gear_granted" (creating the item if the player didn't own it), and the
 * route auto-equipped any dropped weapon/armor/relic over the player's existing gear,
 * which is how a dinner plate ended up equipped as armor.
 */

export type GearSlot = "weapon" | "armor" | "relic";
export const GEAR_SLOTS: readonly GearSlot[] = ["weapon", "armor", "relic"];

/** More than this per turn reads as a loot fountain, not a find. */
export const MAX_DROPS_PER_TURN = 3;

export interface LootItem {
  name?: string | null;
  type?: string | null;
  [key: string]: unknown;
}

export interface LootDecision {
  itemsDropped: LootItem[] | null;
  gearGranted: Partial<Record<GearSlot, string>> | null;
  /** What the rules changed, for the server log. */
  notes: string[];
}

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase();

// The player asked to put something on or take it up.
const EQUIP_VERBS =
  /\b(equip|wield|draw|don|wear|put\s+on|strap\s+on|buckle\s+on|slip\s+on|arm\s+(?:my|him|her|them)sel(?:f|ves)|take\s+up|swap\s+(?:to|in))\b/i;

/** Placeholder gear that any real item may replace (matches the play page's list). */
export const PLACEHOLDER_GEAR = new Set([
  "",
  "none",
  "empty",
  "fists",
  "bare hands",
  "unarmed",
  "unarmored",
  "portrait attire (unarmored)",
  "rags",
  "[system pending]",
]);

function isEmptySlot(value: unknown): boolean {
  return PLACEHOLDER_GEAR.has(norm(value));
}

/** True when the action names the item: all of its words of 4+ letters, or its full name. */
function actionNamesItem(action: string, itemName: string): boolean {
  const a = norm(action);
  const name = norm(itemName);
  if (!name) return false;
  if (a.includes(name)) return true;
  const words = name.split(/[^a-z0-9']+/).filter((w) => w.length >= 4);
  return words.length > 0 && words.every((w) => a.includes(w));
}

export function resolveTurnLoot(params: {
  itemsDropped: unknown;
  gearGranted: unknown;
  /** The player's equipped gear before this turn. */
  currentGear?: Partial<Record<GearSlot, string | null>> | null;
  /** The player's inventory before this turn. */
  inventory?: Array<{ name?: string | null }> | null;
  /** The player's action text this turn. */
  action: string;
  /** An item the deterministic pickup detector found in the action or prose. */
  contextualEquip?: { name: string; slot: GearSlot } | null;
}): LootDecision {
  const notes: string[] = [];

  // 1. Drops: real named items, no repeats, capped.
  let itemsDropped: LootItem[] | null = null;
  if (Array.isArray(params.itemsDropped)) {
    const seen = new Set<string>();
    itemsDropped = [];
    for (const item of params.itemsDropped as LootItem[]) {
      const key = norm(item?.name);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      itemsDropped.push(item);
    }
    if (itemsDropped.length > MAX_DROPS_PER_TURN) {
      notes.push(
        `kept ${MAX_DROPS_PER_TURN} of ${itemsDropped.length} drops (dropped ${itemsDropped
          .slice(MAX_DROPS_PER_TURN)
          .map((i) => i.name)
          .join(", ")})`
      );
      itemsDropped = itemsDropped.slice(0, MAX_DROPS_PER_TURN);
    }
  }

  const ownedNames = new Set((params.inventory || []).map((i) => norm(i?.name)).filter(Boolean));
  const dropForSlot = (slot: GearSlot, name: string) =>
    (itemsDropped || []).find((d) => norm(d.name) === norm(name) && norm(d.type) === slot);

  // 2. Equipment the model asked for: only items that exist this turn.
  const granted: Partial<Record<GearSlot, string>> = {};
  const rawGrant =
    params.gearGranted && typeof params.gearGranted === "object" && !Array.isArray(params.gearGranted)
      ? (params.gearGranted as Record<string, unknown>)
      : {};
  for (const slot of GEAR_SLOTS) {
    const name = typeof rawGrant[slot] === "string" ? (rawGrant[slot] as string).trim() : "";
    if (!name) continue;
    const exists =
      Boolean(dropForSlot(slot, name)) ||
      ownedNames.has(norm(name)) ||
      (params.contextualEquip?.slot === slot && norm(params.contextualEquip.name) === norm(name));
    if (exists) granted[slot] = name;
    else notes.push(`ignored ${slot} "${name}": not dropped this turn and not owned`);
  }

  // 3. The pickup detector's find is equipped when the model named nothing for that slot.
  if (params.contextualEquip && !granted[params.contextualEquip.slot]) {
    granted[params.contextualEquip.slot] = params.contextualEquip.name;
  }

  // 4. Equipment drops the model didn't equip: equip only into an empty or placeholder slot,
  //    or when the player's action asked to equip that item.
  for (const drop of itemsDropped || []) {
    const slot = norm(drop.type) as GearSlot;
    if (!GEAR_SLOTS.includes(slot) || granted[slot] || !drop.name) continue;
    const askedFor = EQUIP_VERBS.test(params.action) && actionNamesItem(params.action, drop.name);
    if (isEmptySlot(params.currentGear?.[slot]) || askedFor) {
      granted[slot] = drop.name;
    } else {
      notes.push(`kept ${slot} "${drop.name}" in the bag instead of replacing "${params.currentGear?.[slot]}"`);
    }
  }

  return {
    itemsDropped,
    gearGranted: Object.keys(granted).length > 0 ? granted : null,
    notes,
  };
}
