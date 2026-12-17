import { describe, expect, it } from "vitest";
import { MAX_DROPS_PER_TURN, resolveTurnLoot } from "@/lib/lootRules";

const gear = { weapon: "Short Sword", armor: "Leather Jerkin", relic: "" };

describe("resolveTurnLoot", () => {
  it("does not swap real armor for a dropped plate the player didn't ask to wear", () => {
    const r = resolveTurnLoot({
      itemsDropped: [{ name: "Dinner Plate", type: "armor", rarity: "common" }],
      gearGranted: null,
      currentGear: gear,
      action: "I help clear the table after dinner.",
    });
    expect(r.itemsDropped).toEqual([{ name: "Dinner Plate", type: "armor", rarity: "common" }]);
    expect(r.gearGranted).toBeNull();
    expect(r.notes.join()).toContain("kept armor");
  });

  it("equips a drop into an empty or placeholder slot", () => {
    const r = resolveTurnLoot({
      itemsDropped: [{ name: "Ironbark Charm", type: "relic" }, { name: "Chain Shirt", type: "armor" }],
      gearGranted: null,
      currentGear: { ...gear, armor: "Unarmored" },
      action: "I search the chest.",
    });
    expect(r.gearGranted).toEqual({ relic: "Ironbark Charm", armor: "Chain Shirt" });
  });

  it("equips a drop over existing gear when the action asks for that item", () => {
    const r = resolveTurnLoot({
      itemsDropped: [{ name: "Moonsilver Rapier", type: "weapon" }],
      gearGranted: null,
      currentGear: gear,
      action: "I draw the moonsilver rapier and test its balance.",
    });
    expect(r.gearGranted).toEqual({ weapon: "Moonsilver Rapier" });
  });

  it("ignores gear the model grants out of nowhere", () => {
    const r = resolveTurnLoot({
      itemsDropped: [],
      gearGranted: { weapon: "Godslayer Greatsword", armor: "Leather Jerkin" },
      currentGear: gear,
      inventory: [{ name: "Leather Jerkin" }],
      action: "I look around.",
    });
    expect(r.gearGranted).toEqual({ armor: "Leather Jerkin" });
    expect(r.notes.join()).toContain('ignored weapon "Godslayer Greatsword"');
  });

  it("honours gear the model both dropped and granted", () => {
    const r = resolveTurnLoot({
      itemsDropped: [{ name: "Rusted Broadsword", type: "weapon" }],
      gearGranted: { weapon: "Rusted Broadsword" },
      currentGear: gear,
      action: "I pick up the sword from the rack.",
    });
    expect(r.gearGranted).toEqual({ weapon: "Rusted Broadsword" });
    expect(r.notes).toEqual([]);
  });

  it("requires a granted drop to fit the slot it is equipped in", () => {
    const r = resolveTurnLoot({
      itemsDropped: [{ name: "Healing Draught", type: "consumable" }],
      gearGranted: { relic: "Healing Draught" },
      currentGear: gear,
      action: "I grab the vial.",
    });
    expect(r.gearGranted).toBeNull();
  });

  it("uses the pickup detector's find when the model named nothing", () => {
    const r = resolveTurnLoot({
      itemsDropped: null,
      gearGranted: null,
      currentGear: gear,
      action: "I wrench the iron pike off the wall.",
      contextualEquip: { name: "Iron Pike", slot: "weapon" },
    });
    expect(r.gearGranted).toEqual({ weapon: "Iron Pike" });
  });

  it("removes repeats and caps drops per turn", () => {
    const drops = ["A", "B", "b", "C", "D", "E"].map((name) => ({ name, type: "material" }));
    const r = resolveTurnLoot({ itemsDropped: drops, gearGranted: null, currentGear: gear, action: "" });
    expect(r.itemsDropped?.map((i) => i.name)).toEqual(["A", "B", "C"].slice(0, MAX_DROPS_PER_TURN));
  });

  it("leaves absent loot absent", () => {
    const r = resolveTurnLoot({ itemsDropped: undefined, gearGranted: undefined, currentGear: gear, action: "" });
    expect(r).toEqual({ itemsDropped: null, gearGranted: null, notes: [] });
  });
});
