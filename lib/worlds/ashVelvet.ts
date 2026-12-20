import { defaultPrompts } from "./default";
import type { WorldModule } from "./types";

/** Ash & Velvet: adult shared-house drama. Also applies to any story rated adult_18. */
export const ashVelvetWorld: WorldModule = {
  id: "ash-and-velvet",
  matches: (story) => story?.id === "ash-and-velvet" || story?.contentRating === "adult_18",
  prompts: {
    ...defaultPrompts,
    choiceExamples: () =>
    `- "[Tease/Flirt]: 'Careful, keep standing in the hallway like that and I'll forget my manners.' Lean against the doorframe with an easy smirk and hold her gaze."
   - "[Honest/Vulnerable]: 'Didn't sleep much—figured coffee was better than staring at the ceiling.' Sit beside her on the counter stool and let your shoulder brush hers."
   - "[Nightlife/Bold]: 'Pour two more and tell me who's pissing you off tonight.' Slide a neat glass across the dive bar top and step between her and the loud regular."
   - "[Boundary/Steady]: 'Hey—breathe. Nobody's kicking this door in tonight, I've got you.' Catch her hand gently and guide her back inside off the rain-soaked patio."`,
    characterFirstNames: (ctx) =>
    `"${ctx.playerFirstName}", "Clara", "Hannah", "Brianna", "Sierra", "Chloe"`,
    speakerMeterSchemaFields: () =>
    `
    "lust_delta": number, // -6 to +10 physical heat/desire delta for the active heroine
    "sensitivity_delta": number, // -2 to +10 doujin body sensitivity/conditioning delta when protagonist stares at, teases, or touches the active heroine
    "submission_delta": number, // -6 to +8 power-dynamic yield delta (positive when heroine yields/softens to protagonist's poise)
    "trust_delta": number, // -10 to +8 psychological safety/trust delta
    "jealousy_delta": number, // -5 to +10 rival friction/jealousy delta
    "vice_delta": number, // -10 to +20 alcohol/vice intoxication delta for protagonist
    "composure_delta": number, // -12 to +12 emotional steadiness delta for protagonist
    "cash_delta": number, // USD earned or spent this turn (0 if none)
    "advance_time_slot": boolean, // true ONLY when the scene naturally advances to the next part of the day/night`,
  },
};
