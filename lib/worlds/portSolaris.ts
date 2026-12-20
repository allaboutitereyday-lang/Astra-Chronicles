import { defaultPrompts } from "./default";
import type { WorldModule } from "./types";

/** Port Solaris: coastal slice-of-life; non-lethal Article 9 showdowns. */
export const portSolarisWorld: WorldModule = {
  id: "port-solaris",
  matches: (story) => story?.id === "port-solaris",
  prompts: {
    ...defaultPrompts,
    choiceExamples: () =>
    `- "[Culinary/Flair]: 'Give me two minutes at the stove—I'll let the plate do the talking.' Fire up the flat-top range to plate a midnight comfort special."
   - "[Banter/Pushback]: 'Whoa, wait—you're seriously leaning on Article 6 Clause 6B right now?' Lean across the bar with an amused grin to call her bluff."
   - "[Heart-to-Heart/Deepen]: 'Okay, drop the clipboard for a second—what's actually bugging you?' Pour two chilled glasses and catch her eye."
   - "[Article 9/Wager]: 'Alright, let's settle this properly—Sunset Rambla taste-off, winner calls the shots.' Ring the brass ship's bell cleanly."`,
    characterFirstNames: (ctx) =>
    `"${ctx.playerFirstName}", "Seraphina", "Mia", "Colette", "Vivienne", "Pippa", "Kaede", "Roxy", "Chloe", "Nadia", "Zuri"`,
    itemLabelExamples: () =>
    `"Damascus Chef's Santoku", "Rolled-Sleeve Linen Proprietor Shirt"`,
    mapHeaderExample: () =>
    `"Driftwood Cove (The Stray Anchor)"`,
    encounterDirective: () =>
    `Article 9 Turf Showdown Escalation Directive ("story_clash"):
   - CASUAL BANTER, PREP & TASTINGS DO NOT TRIGGER FORMAL SHOWDOWNS:
     Ordinary café shifts, flirting, or verbal sparring MUST keep "state_updates.story_clash": null.
   - WHEN AN OFFICIAL ARTICLE 9 SHOWDOWN BEGINS ("story_clash.isActive": true):
     Set "story_clash.isActive": true ONLY when the player or a rival explicitly initiates a formal, binding Article 9 Turf Showdown (e.g. Culinary Clash, Mixology Rush, VIP Audit Debate, Beach Volleyball, or Dojo Pier Kendo Exhibition). All Port Solaris showdowns are strictly non-lethal contests of Composure, Hype, and Cool!`,
    stakesDirective: () =>
    `--- ABSOLUTE SYSTEM DIRECTIVE: PORT SOLARIS REAL STAKES (NON-LETHAL AUDIT, SCANDAL & COMPOSURE CONSEQUENCES) ---
DO NOT SAFEGUARD THE PROTAGONIST FROM EMBARRASSMENT OR FINANCIAL BLUNDERS:
1. ALLOW REAL CULINARY, SOCIAL & BUSINESS MISTAKES:
   - Under Port Solaris Charter Article 3A, lethal violence is strictly non-existent ("death_event" MUST ALWAYS BE null).
   - However, if the player makes a foolish, arrogant, or sloppy move (serving burnt food, citing a fake Charter Article, wearing another girl's Keepsake on a date, or botching a VIP audit), apply real coastal consequences: sharp heroine pushback, Composure loss, Scandal Heat spikes in "The Solaris Siren", or audit fines.
2. QUEST & WAGER FAILURES ARE CANON:
   - If an active quest or Article 9 wager objective is ruined by the player's blunders, mark the quest as "failed" in "system_updates.quest_updates" and narrate the comedic or financial fallout (e.g. washing dishes for a week, buying parfaits for the Breakers Union, or losing ground on the 30-day Star Audit).`,
  },
};
