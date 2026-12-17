/** Sprite, background and lore tables for the play page, and asset preloading (moved out of page.tsx). */

// ------------------------------------------------------------------
// SPRITE MAPPINGS
// ------------------------------------------------------------------
export const ARIA_EXPRESSIONS: Record<string, string> = {
  neutral: "/characters/aria/aria_neutral.png",
  intrigued: "/characters/aria/aria_intrigued.png",
  flustered: "/characters/aria/aria_flustered.png",
  smug: "/characters/aria/aria_smug.png",
  surprised: "/characters/aria/aria_shocked.png",
  combat_ready: "/characters/aria/aria_combat.png",
  dangerous: "/characters/aria/aria_combat.png",
  hurt: "/characters/aria/aria_hurt.png",
};

export const EVELYN_EXPRESSIONS: Record<string, string> = {
  neutral: "/characters/evelyn/evelyn_neutral.png",
  intrigued: "/characters/evelyn/evelyn_intrigued.png",
  flustered: "/characters/evelyn/evelyn_flustered.png",
  smug: "/characters/evelyn/evelyn_smug.png",
  surprised: "/characters/evelyn/evelyn_shocked.png",
  combat_ready: "/characters/evelyn/evelyn_combat.png",
  dangerous: "/characters/evelyn/evelyn_combat.png",
  hurt: "/characters/evelyn/evelyn_hurt.png",
};

export const SERENA_EXPRESSIONS: Record<string, string> = {
  neutral: "/characters/serena/serena_neutral.png",
  intrigued: "/characters/serena/serena_intrigued.png",
  flustered: "/characters/serena/serena_flustered.png",
  smug: "/characters/serena/serena_smug.png",
  surprised: "/characters/serena/serena_shocked.png",
  combat_ready: "/characters/serena/serena_combat.png",
  dangerous: "/characters/serena/serena_combat.png",
  hurt: "/characters/serena/serena_hurt.png",
};

export const MORGANA_EXPRESSIONS: Record<string, string> = {
  neutral: "/characters/morgana/morgana_neutral.png",
  intrigued: "/characters/morgana/morgana_intrigued.png",
  flustered: "/characters/morgana/morgana_flustered.png",
  smug: "/characters/morgana/morgana_smug.png",
  surprised: "/characters/morgana/morgana_intrigued.png",
  combat_ready: "/characters/morgana/morgana_combat.png",
  dangerous: "/characters/morgana/morgana_combat.png",
  hurt: "/characters/morgana/morgana_hurt.png",
  beckon: "/characters/morgana/morgana_beckon.png",
};

export const PERCI_EXPRESSIONS: Record<string, string> = {
  neutral: "/characters/perci/perci_neutral.png",
  intrigued: "/characters/perci/perci_intrigued.png",
  flustered: "/characters/perci/perci_flustered.png",
  smug: "/characters/perci/perci_smug.png",
  surprised: "/characters/perci/perci_shocked.png",
  combat_ready: "/characters/perci/perci_combat.png",
  dangerous: "/characters/perci/perci_combat.png",
  hurt: "/characters/perci/perci_hurt.png",
};

export const DEFAULT_FALLBACK_SPRITE = "https://images.unsplash.com/photo-1534447677768-be436bb09401?auto=format&fit=crop&w=600&q=80";

// ------------------------------------------------------------------
// BACKGROUND LOOKUPS
// ------------------------------------------------------------------
export const LOCATION_BACKGROUNDS: Record<string, string> = {
  "Imperial Capital Imperium": "/backgrounds/imperial_capital_imperium.jpg",
  "Bloodrose Duchy": "/backgrounds/bloodrose_duchy.jpg",
  "Gray Zone": "/backgrounds/gray_zone.jpg",
  "Mage Tower": "/backgrounds/mage_tower.jpg",
  "Port City Fortus": "/backgrounds/port_city.jpg",
  "Archon Spire Vault": "/backgrounds/mage_tower.jpg",
  "Silvanes": "/backgrounds/imperial_capital_imperium.jpg",
  "Astra Leyline Rift": "/backgrounds/gray_zone.jpg",
  "Ashen Cathedral": "/backgrounds/bloodrose_duchy.jpg",
  "Demon Realm Border": "/backgrounds/gray_zone.jpg",
  "The Seal-Gate & Boarding Quays": "/backgrounds/sovereign-spire/seal_gate.jpg",
  "The Crucible": "/backgrounds/sovereign-spire/the_crucible.jpg",
  "The Glass Conservatory": "/backgrounds/sovereign-spire/glass_conservatory.jpg",
  "The Gilded Exchange": "/backgrounds/sovereign-spire/gilded_exchange.jpg",
  "The Velvet Spill & The Tribunal Pit": "/backgrounds/sovereign-spire/velvet_spill.jpg",
  "The Sky-Crown & Sovereign Terraces": "/backgrounds/sovereign-spire/sky_crown.jpg",
  "Stratum I: The Sunken Cloisters": "/backgrounds/sovereign-spire/seal_gate.jpg",
  "Stratum II: The Weeping Ossuary": "/backgrounds/sovereign-spire/velvet_spill.jpg",
  "Stratum III: The Chronos Scars": "/backgrounds/sovereign-spire/glass_conservatory.jpg",
  "Stratum IV: The Pulse": "/backgrounds/sovereign-spire/sky_crown.jpg",
  "Driftwood Cove (The Stray Anchor)": "/backgrounds/port-solaris/stray_anchor.jpg",
  "The Breakers Boardwalk & South Beach": "/backgrounds/port-solaris/breakers_boardwalk.jpg",
  "The Sunset Rambla": "/backgrounds/port-solaris/sunset_rambla.jpg",
  "The Campus Terrace (Solaris University)": "/backgrounds/port-solaris/campus_terrace.jpg",
  "The Platinum Cliffs": "/backgrounds/port-solaris/platinum_cliffs.jpg",
  "The Stray Anchor: Upstairs Boarding House & Rooftop Terrace": "/backgrounds/port-solaris/stray_anchor.jpg",
  "The Old Pier Arcade & Night Market": "/backgrounds/port-solaris/breakers_boardwalk.jpg",
  // Starfall Labyrinth — Floating Lobby Island & 100-Floor Tower Strata
  "Star Gate Plaza (Main Lobby)": "/backgrounds/starfall-labyrinth/star_gate_plaza.jpg",
  "The Iron Barracks (Lobby Quarters)": "/backgrounds/starfall-labyrinth/roster_barracks.jpg",
  "The Memorial Wall (Lobby Ossuary)": "/backgrounds/starfall-labyrinth/memorial_sanctum.jpg",
  "The Master's Conduit Chamber": "/backgrounds/starfall-labyrinth/masters_console.jpg",
  "Floor 1: The Verdant Antechamber": "/backgrounds/starfall-labyrinth/verdant_antechamber.jpg",
  "Floor 5: Safe Zone Lantern Bazaar": "/backgrounds/starfall-labyrinth/safe_zone_bazaar.jpg",
  "Floor 10: Gate of the Hollow King": "/backgrounds/starfall-labyrinth/hollow_king_gate.jpg",
  "Stratum I: The Sunken Reliquary (Floors 1–25)": "/backgrounds/starfall-labyrinth/sunken_reliquary.jpg",
  "Floor 25: Chronos Clocktower Ruins": "/backgrounds/starfall-labyrinth/clocktower_ruins.jpg",
  "Stratum II: The Chronos Foundry (Floors 26–50)": "/backgrounds/starfall-labyrinth/chronos_foundry.jpg",
  "Floor 40: Cinder Horizon & Unwound Sun Gate": "/backgrounds/starfall-labyrinth/cinder_horizon_gate.jpg",
  "Upper Safe Zone: Lantern Broker Sky-Sanctum": "/backgrounds/starfall-labyrinth/lantern_sky_oasis.jpg",
  "Stratum III: The Eclipse Sanctum (Floors 51–75)": "/backgrounds/starfall-labyrinth/eclipse_sanctum.jpg",
  "Floor 70: Blood-Moon Viaduct & Crimson Trial Court": "/backgrounds/starfall-labyrinth/crimson_trial_court.jpg",
  "Stratum IV: The Astral Singularity (Floors 76–99)": "/backgrounds/starfall-labyrinth/astral_singularity.jpg",
  "Floor 100: Throne of the Administrator": "/backgrounds/starfall-labyrinth/administrators_crown.jpg",
};

export const DEFAULT_BG = "/backgrounds/imperial_capital_imperium.jpg";

export const RACE_PRESETS = [
  {
    id: "human",
    name: "Human",
    shortLabel: "Human",
    icon: "🛡️",
    defaultTraits: ["Adaptable physiology", "Expressive gaze"],
    description: "Resolute mortal lineage with high versatility.",
  },
  {
    id: "lycan",
    name: "Lycan / Beastkin",
    shortLabel: "Lycan",
    icon: "🐺",
    defaultTraits: ["Canine ears & fangs", "Dense lupine fur", "Heightened olfactory tracking", "Predatory posture"],
    description: "Lupine shapeshifter with razor fangs, thick pelt, and predatory senses.",
  },
  {
    id: "elf",
    name: "High Elf",
    shortLabel: "High Elf",
    icon: "🧝",
    defaultTraits: ["Elongated pointed ears", "Ethereal luminescence", "Refined noble cheekbones"],
    description: "Ancient graceful kin attuned to ambient ether and astral leylines.",
  },
  {
    id: "demonkin",
    name: "Demonkin",
    shortLabel: "Demonkin",
    icon: "😈",
    defaultTraits: ["Curved obsidian horns", "Glowing slit pupils", "Pointed fangs", "Barbed tail"],
    description: "Abyssal heritage bearing demonic horns, fiery eyes, and infernal resilience.",
  },
  {
    id: "dragonborn",
    name: "Dragonborn",
    shortLabel: "Dragonkin",
    icon: "🐉",
    defaultTraits: ["Fine draconic scales", "Reptilian slit irises", "Horns and crest", "Radiant body heat"],
    description: "Primordial drake lineage boasting armored scales and draconic majesty.",
  },
  {
    id: "vampire",
    name: "Vampire",
    shortLabel: "Vampire",
    icon: "🧛",
    defaultTraits: ["Elongated predatory fangs", "Pallid moonlit skin", "Crimson irises", "Cold noble bearing"],
    description: "Nocturnal bloodborn predator possessing unearthly allure and predatory fangs.",
  },
  {
    id: "custom",
    name: "Custom Lineage",
    shortLabel: "Custom",
    icon: "✨",
    defaultTraits: [],
    description: "Define your own unique species and anatomical physiology.",
  },
];

/**
 * Silently pre-caches companion expression sprites and key location backgrounds
 * into the browser cache during idle time to prevent blank flashes or image pop-in during dialogue.
 */
export function preloadStoryAssets(): void {
  if (typeof window === "undefined") return;

  const runPreload = () => {
    const allUrls = [
      ...Object.values(ARIA_EXPRESSIONS),
      ...Object.values(EVELYN_EXPRESSIONS),
      ...Object.values(SERENA_EXPRESSIONS),
      ...Object.values(MORGANA_EXPRESSIONS),
      ...Object.values(PERCI_EXPRESSIONS),
      ...Object.values(LOCATION_BACKGROUNDS),
    ];

    const uniqueUrls = Array.from(new Set(allUrls.filter(Boolean)));
    uniqueUrls.forEach((src) => {
      const img = new Image();
      img.src = src;
    });
  };

  if ("requestIdleCallback" in window) {
    (window as any).requestIdleCallback(runPreload, { timeout: 2000 });
  } else {
    setTimeout(runPreload, 300);
  }
}

// ------------------------------------------------------------------
// CONTINENT REGIONS MAP
// ------------------------------------------------------------------
export const CONTINENT_REGIONS = [
  {
    name: "Imperial Capital Imperium",
    zone: "Baltia Empire",
    danger: "Low (Imperial Guard & Mage Tower)",
    description: "The fortified seat of the Baltia Empire, centered around the soaring Mage Tower overlooking the central plains.",
  },
  {
    name: "Bloodrose Duchy",
    zone: "Western Heartland",
    danger: "Moderate (Noble Conspiracies)",
    description: "Rolling estate plains carpeted in deep crimson flora and ancient aristocratic bloodline manors.",
  },
  {
    name: "Mage Tower",
    zone: "Imperial Sanctuaries",
    danger: "Guarded (Archon Wards)",
    description: "The colossal spire humming with concentrated celestial conduits, holding forbidden archives and teleportation circles.",
  },
  {
    name: "Port City Fortus",
    zone: "Southern Maritime",
    danger: "Moderate (Smugglers & Corsairs)",
    description: "A bustling stone dock city situated along the southern coast, where maritime trade meets underworld aether contraband.",
  },
  {
    name: "Silvanes",
    zone: "The Great Canopy",
    danger: "High (Primeval Beasts)",
    description: "An ancient, colossal canopy forest separating the Baltia Empire from the northern frontiers.",
  },
  {
    name: "Gray Zone",
    zone: "Eastern Borderlands",
    danger: "Deadly (Desolation & Corruption)",
    description: "A cracked, desiccated badlands forming the barren buffer right outside the volcanic Demon Realm.",
  },
];
