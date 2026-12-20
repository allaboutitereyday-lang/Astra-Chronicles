/**
 * A world module holds everything that is specific to one preset story ("world"),
 * so engine code asks the world instead of branching on story ids.
 *
 * To add a world: create lib/worlds/<name>.ts exporting a WorldModule, override only
 * the prompt pieces that differ from defaultPrompts, and register it in lib/worlds/index.ts.
 */

export type WorldId = "ash-and-velvet" | "starfall-labyrinth" | "port-solaris" | "default";

/** Story fields used to decide which world a story belongs to. */
export interface WorldStoryRef {
  id?: string | null;
  contentRating?: string | null;
}

export interface WorldPromptContext {
  playerName: string;
  playerFirstName: string;
}

type PromptPiece = (ctx: WorldPromptContext) => string;

/** Pieces of the single-pass Game Master prompt that differ per world. */
export interface WorldPromptPack {
  /** Four sample choices in the required "[Tone]: 'line' + action" format. */
  choiceExamples: PromptPiece;
  /** Quoted first names the narrator should use instead of full names. */
  characterFirstNames: PromptPiece;
  /** Item labels the narrator must not paste into prose. */
  itemLabelExamples: PromptPiece;
  /** A map header the narrator must not paste into prose. */
  mapHeaderExample: PromptPiece;
  /** Rule 8: when "story_clash" may start. */
  encounterDirective: PromptPiece;
  /** Consequence rules: failure, death and what the client does with it. */
  stakesDirective: PromptPiece;
  /** Extra per-turn meter fields in the response schema ("" for none). */
  speakerMeterSchemaFields: PromptPiece;
  /** Extra world update object in the response schema ("" for none). */
  worldUpdatesSchemaFields: PromptPiece;
}

export interface WorldModule {
  id: WorldId;
  /** True when this world's rules apply to the story. */
  matches(story: WorldStoryRef | null | undefined): boolean;
  prompts: WorldPromptPack;
}
