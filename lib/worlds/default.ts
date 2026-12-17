import type { WorldModule, WorldPromptPack } from "./types";

/** Prompt pieces for every world without its own module (Astra Chronicles, Sovereign Spire, Neon Eclipse, custom stories). */
export const defaultPrompts: WorldPromptPack = {
  choiceExamples: () =>
    `- "[Combat/Aggressive]: 'Alright, let's end this before they regroup!' Step forward and drive your blade toward the beast's exposed flank."
   - "[Arcana/Analytical]: 'Hold on—look at how that rune flickers.' Channel ether into your palm to trace the flaw in the containment ward."
   - "[Subterfuge/Cunning]: 'Keep 'em talking for ten seconds—I've got the lock.' Slip into the perimeter shadows toward the cargo vault."
   - "[Inquire/Direct]: 'Okay, skip the act—what does your house actually want here?' Lower your weapon an inch and meet her gaze straight on."`,
  characterFirstNames: (ctx) =>
    `"${ctx.playerFirstName}", "Cassia", "Beatrix", "Ysolde", "Kestrel"`,
  itemLabelExamples: () =>
    `"Notched Chancellery Longsword", "Shadow-Weave Syndicate Jacket"`,
  mapHeaderExample: () =>
    `"Stratum I: The Sunken Cloisters"`,
  encounterDirective: () =>
    `Hostile Encounter Escalation & Combat Detection Directive ("story_clash"):
   - PROXIMITY, OBSERVATION, STEALTH & STANDOFFS MUST NEVER TRIGGER COMBAT:
     Merely observing an adversary, spotting guards on patrol, tailing a creature, hiding from an abomination, speaking during a tense armed standoff, sizing up an enemy, or sneaking past sentinels MUST NEVER set "state_updates.story_clash.isActive": true.
     In these turns, keep "story_clash": null so the player retains narrative agency (to stealth past, negotiate, investigate, retreat, or cast prep buffs).
   - WHEN COMBAT HAS ACTIVELY STARTED ("story_clash.isActive": true):
     ONLY set "story_clash.isActive": true when:
     1. The player explicitly initiates an attack or offensive action (e.g. "[Combat/Aggressive]", swinging a weapon, casting offensive magic, shooting), OR
     2. An enemy explicitly executes an unavoidable lethal ambush, lunge, or physical melee charge where physical blows are actively struck and exchanged this turn.`,
  stakesDirective: () =>
    `--- ABSOLUTE SYSTEM DIRECTIVE: NO PLAYER SAFEGUARDING & REAL MORTAL CONSEQUENCES ---
DO NOT SAFEGUARD THE PROTAGONIST. Remove all artificial plot armor:
1. ALLOW REAL MISTAKES & SEVERE BLUNDERS:
   - If the player makes a foolish, reckless, or arrogant choice, DO NOT invent convenient coincidences, miraculous parries, or unearned rescues to save them.
   - Apply the full, brutal weight of the world's consequences. Enemies retaliate with lethal intent. Traps snap shut. Ancient curses bite deep.
2. QUEST FAILURES ARE CANON:
   - If an active quest objective is missed, timed out, or ruined by the player's blunders, you MUST mark the quest as "failed" in "system_updates.quest_updates" (status: "failed").
   - Describe the narrative fallout of the failed quest (e.g. an informant is executed, an archive burns, an enemy escapes with the relic).
3. PROTAGONIST DEATH & FATAL COLLAPSE:
   - If the player's action is suicidal, or if they face an overwhelming entity without proper preparation or tactical advantage, ALLOW THEM TO DIE.
   - Narrate their physical death or bodily collapse with visceral, cinematic finality in "narrative_text".
   - When death occurs:
     * In "death_event", output: { "is_fatal": true, "cause_of_death": "<Brief visceral cause>", "killer_or_hazard": "<Entity or hazard name>" }.
     * In "narrative_text", conclude the scene with the cold, omniscient LitRPG SYSTEM intervention:
       "[SYSTEM ALERT: Vital core depleted. Calamity regression initiated... Causal anchor synchronizing...]"
     * The game client will intercept this death event, award the regression timeline echo, and rewind reality to an anchor point with retained memories and power.`,
  speakerMeterSchemaFields: () =>
    "",
  worldUpdatesSchemaFields: () =>
    "",
};

export const defaultWorld: WorldModule = {
  id: "default",
  matches: () => true,
  prompts: defaultPrompts,
};
