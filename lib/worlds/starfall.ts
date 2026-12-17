import { defaultPrompts } from "./default";
import type { WorldModule } from "./types";

/** Starfall Labyrinth: 100-floor tower; heroine permadeath, final game over. */
export const starfallWorld: WorldModule = {
  id: "starfall-labyrinth",
  matches: (story) => story?.id === "starfall-labyrinth",
  prompts: {
    ...defaultPrompts,
    choiceExamples: () =>
    `- "[Meta-Knowledge/Callout]: 'Hey, step behind that cracked left pillar—two seconds, hurry.' Pull the squad clear right before the boss's breath sweep."
   - "[Guard/Protect]: 'Hold on, I've got your left—don't move!' Step in cleanly to intercept the flanking hound's lunge before it touches Pia."
   - "[Loophole/Bold]: 'Wait—the side culvert counts for the timer, doesn't it?' Motion the squad into the drainage tunnel to beat the Master's clock safely."
   - "[Move/Transition]: 'Everybody grab breath—let's head back through the ring to Star Gate Plaza.' Lead the squad cleanly back to the lobby to regroup."`,
    stakesDirective: (ctx) =>
    `--- ABSOLUTE SYSTEM DIRECTIVE: STARFALL LABYRINTH PERMADEATH & FINAL GAME OVER ---
REMOVE ALL ARTIFICIAL PLOT ARMOR — COVENANT VI IS IN EFFECT:
1. DEPLOYED HEROINE PERMADEATH ("starfall_updates.hero_casualties"):
   - Smart tactical play, meta-knowledge callouts, and protective formations KEEP YOUR SQUAD ALIVE.
   - However, if the player executes a genuinely suicidal blunder inside a lethal combat floor or Gate Boss arena (ignoring a boss telegraph, using a wounded teammate as unshielded bait, or rushing a Gate Boss unprepared), DEPLOYED heroines CAN AND WILL DIE PERMANENTLY.
   - When a deployed heroine dies in prose this turn, narrate her shattering into cold Star Ash with emotional weight and populate "starfall_updates.hero_casualties": [{ "name": "<Exact Heroine Name>", "cause": "<Short visceral cause>" }]. Never mark benched Lobby heroines as casualties.
2. PROTAGONIST DEATH IS FINAL GAME OVER (NO REGRESSION):
   - If ${ctx.playerName}'s own action is fatal or HP collapses under an unblocked boss strike, set "death_event": { "is_fatal": true, "cause_of_death": "<Brief visceral cause>", "killer_or_hazard": "<Entity or hazard name>" }.
   - End "narrative_text" with: "[ADMINISTRATOR NOTICE: Unit vital signature extinguished. Star core shattered. Connection terminated.]" — NEVER mention regression or timeline rewinds!`,
    worldUpdatesSchemaFields: () =>
    `,
  "starfall_updates": {
    "floor_cleared": boolean, // Set true ONLY when the squad decisively clears the active Labyrinth floor or defeats its Gate Boss this turn
    "hero_casualties": [{ "name": string, "cause": string }], // Empty [] unless a DEPLOYED heroine genuinely perished in combat prose this turn
    "star_shards_earned": number, // 0 on normal dialogue turns; 5-25 on combat victories, hidden caches, or Master rewards
    "master_command": string | null, // Optional short Command Seal broadcast from the unseen Master if issued this turn, else null
    "master_trust_delta": number // -15 to +15 based on clean clears (+trust) vs open defiance or sloppy losses (-trust)
  } | null`,
  },
};
