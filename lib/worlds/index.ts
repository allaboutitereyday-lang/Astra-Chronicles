import { ashVelvetWorld } from "./ashVelvet";
import { defaultWorld } from "./default";
import { portSolarisWorld } from "./portSolaris";
import { starfallWorld } from "./starfall";
import type { WorldId, WorldModule, WorldStoryRef } from "./types";

export type { WorldId, WorldModule, WorldPromptContext, WorldPromptPack, WorldStoryRef } from "./types";

/** Checked in order; the first match wins. defaultWorld is the fallback. */
const WORLDS: readonly WorldModule[] = [portSolarisWorld, starfallWorld, ashVelvetWorld];

export function resolveWorld(story: WorldStoryRef | null | undefined): WorldModule {
  return WORLDS.find((w) => w.matches(story)) ?? defaultWorld;
}

export function isWorld(story: WorldStoryRef | null | undefined, id: WorldId): boolean {
  return resolveWorld(story).id === id;
}
