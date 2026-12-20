"use client";

import { Sparkles } from "lucide-react";
import type { TurnPhase } from "@/lib/turnStreamClient";

export interface TurnProgressProps {
  /** Narration streamed so far (empty until the first words arrive). */
  liveProse: string;
  /** Which part of the turn the server is on; null before the first update. */
  livePhase: TurnPhase | null;
  /** Rotating flavour line shown while the prose is being written (0–3). */
  loadingPhaseIdx: number;
  speaker?: string | null;
  location?: string | null;
  playerName: string;
  playerRace?: string | null;
  pinnedMemoryCount: number;
  /** Ash & Velvet uses grounded wording instead of RPG wording. */
  isAshVelvet: boolean;
  narrativeDepth?: string | null;
}

/** Shown while a turn is in progress: the narration as it streams in, then a status banner. */
export default function TurnProgress({
  liveProse,
  livePhase,
  loadingPhaseIdx,
  speaker,
  location,
  playerName,
  playerRace,
  pinnedMemoryCount,
  isAshVelvet,
  narrativeDepth,
}: TurnProgressProps) {
  const writingProse = livePhase === null || livePhase === "prose";
  return (
    <>
      {/* LIVE PROSE: the scene as the model writes it (streamed from /api/turn) */}
      {liveProse && (
        <div
          className="w-full rounded-2xl border border-white/10 bg-zinc-950/80 px-4 py-3.5 shadow-lg"
          aria-live="polite"
          aria-busy="true"
        >
          <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-zinc-100">
            {liveProse}
            {livePhase === "prose" && (
              <span className="inline-block w-2 h-4 ml-0.5 align-text-bottom bg-rose-400/80 animate-pulse" />
            )}
          </p>
        </div>
      )}

      {/* DIEGETIC ROTATING LOADING STATUS BANNER */}
      <div className="w-full rounded-2xl border border-rose-500/30 bg-zinc-950/90 px-4 py-3 flex items-center justify-between gap-3 animate-pulse shadow-lg">
        <div className="flex items-center gap-2.5 min-w-0">
          <Sparkles className="w-4 h-4 text-rose-400 animate-spin shrink-0" />
          <span className="text-xs font-mono text-zinc-200 truncate">
            {livePhase === "state" && "Updating the world: choices, items & relationships..."}
            {livePhase === "finishing" && "Finishing the turn..."}
            {writingProse &&
              loadingPhaseIdx === 0 &&
              `Weaving ${speaker && speaker !== "Narrator" ? `${speaker}'s` : "world"} response in ${location}...`}
            {writingProse &&
              loadingPhaseIdx === 1 &&
              (isAshVelvet
                ? `Reading housemate chemistry, body language & unspoken tension...`
                : `Evaluating ${playerName}'s ${playerRace || "Human"} instincts & active stance...`)}
            {writingProse &&
              loadingPhaseIdx === 2 &&
              `Consulting ${pinnedMemoryCount > 0 ? `${pinnedMemoryCount} Pinned Core Memories & ` : ""}Chronicle Canon...`}
            {writingProse &&
              loadingPhaseIdx === 3 &&
              (isAshVelvet
                ? `Writing grounded graphic-novel dialogue & next moves...`
                : `Synthesizing multi-paragraph literary prose & tactical vectors...`)}
          </span>
        </div>
        <span className="text-[10px] font-mono text-rose-400/80 uppercase tracking-wider shrink-0">
          {narrativeDepth === "deep_novelistic"
            ? "5-7+ Paragraphs"
            : narrativeDepth === "expansive"
              ? "3-5 Paragraphs"
              : "2-3 Paragraphs"}
        </span>
      </div>
    </>
  );
}
