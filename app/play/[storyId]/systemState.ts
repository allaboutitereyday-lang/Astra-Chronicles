/** System-state normalization for loaded and live games (moved out of page.tsx). */
import { SystemState, SystemQuest } from "@/types/system";
import { calibrateQuestRankAndRewards } from "@/lib/progressionMechanics";

/**
 * Normalizes system state, heals improperly completed quests, and deduplicates quests & directives.
 */
export function normalizeSystemState(raw?: SystemState | null, playerLevel: number = 1): SystemState {
  if (!raw) {
    return {
      plausibility: 80,
      plausibilityTier: "Stable",
      activeQuests: [],
      completedQuests: [],
      systemDirectives: ["Administrator protocol engaged. Causal anchor established at 80%."],
    };
  }

  const activeQuests = Array.isArray(raw.activeQuests) ? [...raw.activeQuests] : [];
  const completedQuests = Array.isArray(raw.completedQuests) ? [...raw.completedQuests] : [];

  // Self-heal: If any quest in completedQuests was not claimed and has incomplete objectives, restore it to active
  const restoredQuests: SystemQuest[] = [];
  const validCompleted: SystemQuest[] = [];

  for (const q of completedQuests) {
    if (!q || !q.title) continue;
    const calibratedQ = calibrateQuestRankAndRewards(q, { playerLevel });
    const objs = Array.isArray(calibratedQ.objectives) ? calibratedQ.objectives : [];
    const allDone = objs.length === 0 || objs.every((o) => o && o.completed);
    if (!calibratedQ.isClaimed && !allDone && objs.length > 1) {
      // It was prematurely completed while having pending objectives
      restoredQuests.push({ ...calibratedQ, status: "active" });
    } else {
      const normalizedItem: SystemQuest = {
        ...calibratedQ,
        status: "completed",
        objectives: objs.map((o) => ({ ...o, completed: true })),
      };
      const qIdKey = (calibratedQ.id || "").toLowerCase().trim();
      const qTitleKey = (calibratedQ.title || "").toLowerCase().trim();
      const existingIdx = validCompleted.findIndex(
        (existing) =>
          (qIdKey && (existing.id || "").toLowerCase().trim() === qIdKey) ||
          (qTitleKey && (existing.title || "").toLowerCase().trim() === qTitleKey)
      );
      if (existingIdx !== -1) {
        // Merge duplicate completed quest (preserve claimed status if either copy was claimed)
        validCompleted[existingIdx] = {
          ...validCompleted[existingIdx],
          isClaimed: Boolean(validCompleted[existingIdx].isClaimed || normalizedItem.isClaimed),
        };
      } else {
        validCompleted.push(normalizedItem);
      }
    }
  }

  // Deduplicate activeQuests and exclude any quest already present in validCompleted
  const dedupedActive: SystemQuest[] = [];
  for (const q of [...activeQuests, ...restoredQuests]) {
    if (!q || !q.title) continue;
    const calibratedQ = calibrateQuestRankAndRewards(q, { playerLevel });
    const qIdKey = (calibratedQ.id || "").toLowerCase().trim();
    const qTitleKey = (calibratedQ.title || "").toLowerCase().trim();

    const alreadyCompleted = validCompleted.some(
      (c) =>
        (qIdKey && (c.id || "").toLowerCase().trim() === qIdKey) ||
        (qTitleKey && (c.title || "").toLowerCase().trim() === qTitleKey)
    );
    if (alreadyCompleted) continue;

    const alreadyActive = dedupedActive.some(
      (a) =>
        (qIdKey && (a.id || "").toLowerCase().trim() === qIdKey) ||
        (qTitleKey && (a.title || "").toLowerCase().trim() === qTitleKey)
    );
    if (alreadyActive) continue;

    const objs = Array.isArray(calibratedQ.objectives) ? calibratedQ.objectives : [];
    const allDone = objs.length > 0 && objs.every((o) => o && o.completed);
    dedupedActive.push({
      ...calibratedQ,
      status: allDone ? ("completed" as const) : ("active" as const),
    });
  }

  // Deduplicate directives across the log
  const rawDirs = Array.isArray(raw.systemDirectives) ? raw.systemDirectives : [];
  const dedupedDirs: string[] = [];
  const seenDirs = new Set<string>();
  for (const dir of rawDirs) {
    if (!dir || typeof dir !== "string") continue;
    const trimmed = dir.trim();
    const key = trimmed.toLowerCase();
    if (!seenDirs.has(key)) {
      seenDirs.add(key);
      dedupedDirs.push(trimmed);
    }
  }

  return {
    ...raw,
    activeQuests: dedupedActive,
    completedQuests: validCompleted,
    systemDirectives: dedupedDirs.slice(0, 40),
  };
}
