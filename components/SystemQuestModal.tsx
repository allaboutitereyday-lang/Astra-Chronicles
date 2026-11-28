"use client";

import React, { useState, useEffect } from "react";
import { 
  X, 
  Terminal, 
  CheckCircle2, 
  Circle, 
  Award, 
  Coins, 
  Package, 
  Zap, 
  Activity, 
  Info,
  Sparkles,
  ArrowLeft,
  BookOpen
} from "lucide-react";
import { SystemState, SystemQuest, QuestDifficulty, PlausibilityTier } from "@/types/system";

interface SystemQuestModalProps {
  isOpen: boolean;
  onClose: () => void;
  systemState: SystemState;
  onCompleteQuest?: (questId: string) => void;
  onToggleQuestObjective?: (questId: string, objectiveIdx: number) => void;
  onManualCompleteQuest?: (questId: string) => void;
  currencyLabel?: string;
  storyId?: string;
}

const DIFFICULTY_STYLES: Record<QuestDifficulty, { label: string; badge: string }> = {
  E: {
    label: "E-RANK",
    badge: "text-emerald-300 border-emerald-500/50 bg-emerald-950/60",
  },
  D: {
    label: "D-RANK",
    badge: "text-green-300 border-green-500/50 bg-green-950/60",
  },
  C: {
    label: "C-RANK",
    badge: "text-sky-300 border-sky-500/50 bg-sky-950/60",
  },
  B: {
    label: "B-RANK",
    badge: "text-purple-300 border-purple-500/50 bg-purple-950/60",
  },
  A: {
    label: "A-RANK",
    badge: "text-rose-300 border-rose-500/60 bg-rose-950/60 shadow-[0_0_12px_rgba(244,63,94,0.3)]",
  },
  S: {
    label: "S-RANK",
    badge: "text-amber-300 border-amber-500/60 bg-amber-950/70 shadow-[0_0_16px_rgba(245,158,11,0.4)]",
  },
  Calamity: {
    label: "CALAMITY",
    badge: "text-rose-400 border-rose-500/80 bg-rose-950/80 shadow-[0_0_24px_rgba(244,63,94,0.6)] animate-pulse",
  },
};

const ASH_VELVET_STAKES_STYLES: Record<QuestDifficulty, { label: string; badge: string }> = {
  E: {
    label: "HOUSEHOLD",
    badge: "text-amber-200 border-amber-400/60 bg-amber-950/60",
  },
  D: {
    label: "PERSONAL",
    badge: "text-emerald-200 border-emerald-400/60 bg-emerald-950/60",
  },
  C: {
    label: "NIGHTLIFE",
    badge: "text-fuchsia-200 border-fuchsia-400/60 bg-fuchsia-950/60",
  },
  B: {
    label: "INTIMATE",
    badge: "text-pink-200 border-pink-400/70 bg-pink-950/70",
  },
  A: {
    label: "TURNING POINT",
    badge: "text-rose-200 border-rose-400/70 bg-rose-950/70",
  },
  S: {
    label: "MILESTONE",
    badge: "text-amber-100 border-amber-300/80 bg-amber-900/70",
  },
  Calamity: {
    label: "HIGH TENSION",
    badge: "text-red-200 border-red-500/80 bg-red-950/80",
  },
};

const TIER_COLORS: Record<PlausibilityTier, { badge: string; text: string; bg: string }> = {
  Stable: {
    badge: "border-rose-500/40 bg-rose-950/40 text-rose-300",
    text: "text-rose-300",
    bg: "from-rose-500 via-pink-500 to-amber-500",
  },
  Strained: {
    badge: "border-amber-400/50 bg-amber-950/50 text-amber-300",
    text: "text-amber-300",
    bg: "from-amber-500 to-yellow-500",
  },
  Volatile: {
    badge: "border-orange-500/60 bg-orange-950/60 text-orange-300 animate-pulse",
    text: "text-orange-300",
    bg: "from-orange-600 to-rose-500",
  },
  Critical: {
    badge: "border-rose-500/80 bg-rose-950/80 text-rose-300 animate-pulse shadow-[0_0_15px_rgba(244,63,94,0.5)]",
    text: "text-rose-400",
    bg: "from-rose-600 to-red-600",
  },
};

export function SystemQuestModal({
  isOpen,
  onClose,
  systemState,
  onCompleteQuest,
  onToggleQuestObjective,
  onManualCompleteQuest,
  currencyLabel = "Gold",
  storyId,
}: SystemQuestModalProps) {
  const isAshVelvet = storyId === "ash-and-velvet";
  const [activeTab, setActiveTab] = useState<"active" | "completed" | "directives">("active");

  // Deduplicate completedQuests, activeQuests, and systemDirectives only while open
  const completedQuests: SystemQuest[] = [];
  const activeQuests: SystemQuest[] = [];
  let systemDirectives: string[] = [];

  if (isOpen) {
    const rawActiveQuests = Array.isArray(systemState?.activeQuests) ? systemState.activeQuests : [];
    const rawCompletedQuests = Array.isArray(systemState?.completedQuests) ? systemState.completedQuests : [];
    const rawSystemDirectives = Array.isArray(systemState?.systemDirectives) ? systemState.systemDirectives : [];

    // Deduplicate completedQuests by id and normalized title (merging isClaimed)
    const seenCompletedIds = new Set<string>();
    const seenCompletedTitles = new Set<string>();
    for (const q of rawCompletedQuests) {
      if (!q) continue;
      const qId = String(q.id || "").trim();
      const qTitle = String(q.title || "").trim().toLowerCase();
      if ((qId && seenCompletedIds.has(qId)) || (qTitle && seenCompletedTitles.has(qTitle))) {
        const existingIdx = completedQuests.findIndex(
          (cq) => (qId && cq.id === qId) || (qTitle && String(cq.title || "").trim().toLowerCase() === qTitle)
        );
        if (existingIdx !== -1 && q.isClaimed) {
          completedQuests[existingIdx] = { ...completedQuests[existingIdx], isClaimed: true };
        }
        continue;
      }
      if (qId) seenCompletedIds.add(qId);
      if (qTitle) seenCompletedTitles.add(qTitle);
      completedQuests.push(q);
    }

    // Deduplicate activeQuests and exclude any already in completedQuests
    const seenActiveIds = new Set<string>();
    const seenActiveTitles = new Set<string>();
    for (const q of rawActiveQuests) {
      if (!q) continue;
      const qId = String(q.id || "").trim();
      const qTitle = String(q.title || "").trim().toLowerCase();
      if (
        (qId && (seenActiveIds.has(qId) || seenCompletedIds.has(qId))) ||
        (qTitle && (seenActiveTitles.has(qTitle) || seenCompletedTitles.has(qTitle)))
      ) {
        continue;
      }
      if (qId) seenActiveIds.add(qId);
      if (qTitle) seenActiveTitles.add(qTitle);
      activeQuests.push(q);
    }

    systemDirectives = rawSystemDirectives.filter((dir, idx, arr) => {
      if (typeof dir !== "string" || !dir.trim()) return false;
      return arr.indexOf(dir) === idx;
    });
  }

  const [selectedQuestId, setSelectedQuestId] = useState<string | null>(
    activeQuests[0]?.id || completedQuests[0]?.id || null
  );
  const [mobileDetailView, setMobileDetailView] = useState(false);
  const [showPlausibilityInfo, setShowPlausibilityInfo] = useState(false);

  // Auto-focus on claim-ready quests whenever the modal opens
  useEffect(() => {
    if (!isOpen) return;

    const isClaimable = (q: any) => {
      if (!q || q.isClaimed) return false;
      const objs = q.objectives || [];
      return objs.length > 0 ? objs.every((o: any) => o?.completed) : q.status === "completed";
    };

    const activeClaimable = activeQuests.find(isClaimable);
    if (activeClaimable) {
      setActiveTab("active");
      setSelectedQuestId(activeClaimable.id);
      return;
    }
    const completedClaimable = completedQuests.find(isClaimable);
    if (completedClaimable) {
      setActiveTab("completed");
      setSelectedQuestId(completedClaimable.id);
      return;
    }
    if (activeQuests.length > 0) {
      setActiveTab("active");
      setSelectedQuestId(activeQuests[0].id);
    } else if (completedQuests.length > 0) {
      setActiveTab("completed");
      setSelectedQuestId(completedQuests[0].id);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const currentQuests = activeTab === "active" ? activeQuests : completedQuests;
  const selectedQuest =
    currentQuests.find((q) => q.id === selectedQuestId) ||
    currentQuests[0] ||
    null;

  const plausibility = typeof systemState?.plausibility === "number" ? systemState.plausibility : 80;
  const tier = systemState?.plausibilityTier || "Stable";
  const tierInfo = TIER_COLORS[tier] || TIER_COLORS.Stable;

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-5 select-none animate-in fade-in duration-200">
      <div 
        className={
          isAshVelvet
            ? "w-full max-w-4xl h-[92dvh] max-h-[760px] bg-[#14131C] border-2 border-[#07070A] shadow-[6px_6px_0px_#07070A] flex flex-col overflow-hidden relative"
            : "w-full max-w-4xl h-[92dvh] max-h-[760px] bg-zinc-950/95 border-2 border-rose-500/50 rounded-2xl sm:rounded-3xl shadow-[0_0_60px_rgba(244,63,94,0.25)] flex flex-col overflow-hidden relative"
        }
        style={
          isAshVelvet
            ? undefined
            : {
                boxShadow: "0 0 50px rgba(244,63,94,0.2), inset 0 0 30px rgba(244,63,94,0.05)",
              }
        }
      >
        {!isAshVelvet && (
          <>
            {/* Subtle Ambient Scanline Overlay */}
            <div 
              className="absolute inset-0 pointer-events-none opacity-10"
              style={{
                backgroundImage: "linear-gradient(rgba(244,63,94,0.2) 1px, transparent 1px)",
                backgroundSize: "100% 4px",
              }}
            />

            {/* Manhwa Stylized Corner Brackets */}
            <span className="absolute top-1.5 left-4 text-[10px] tracking-widest font-mono text-rose-400/50 pointer-events-none z-40">┌ SYSTEM ┐</span>
            <span className="absolute top-1.5 right-4 text-[10px] tracking-widest font-mono text-rose-400/50 pointer-events-none z-40">┌ PROTOCOL ┐</span>
            <span className="absolute bottom-1.5 left-4 text-[10px] tracking-widest font-mono text-rose-400/50 pointer-events-none z-40">└ V4.2 ┘</span>
            <span className="absolute bottom-1.5 right-4 text-[10px] tracking-widest font-mono text-rose-400/50 pointer-events-none z-40">└ ADMIN ┘</span>
          </>
        )}

        {/* HEADER BAR */}
        <div className={`pt-5 pb-3.5 px-4 sm:px-6 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3 relative z-30 ${
          isAshVelvet ? "border-white/10 bg-[#1B1926]" : "border-rose-500/20 bg-rose-950/25"
        }`}>
          <div className="flex items-center gap-3">
            <div className={
              isAshVelvet
                ? "w-10 h-10 bg-amber-500 text-[#09090D] border-2 border-[#07070A] shadow-[2px_2px_0_#07070A] flex items-center justify-center"
                : "w-10 h-10 rounded-xl bg-rose-950/60 border border-rose-500/50 flex items-center justify-center text-rose-300 shadow-[0_0_15px_rgba(244,63,94,0.35)]"
            }>
              {isAshVelvet ? (
                <BookOpen className="w-5 h-5" />
              ) : (
                <Terminal className="w-5 h-5 animate-pulse" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className={`text-[10px] font-mono tracking-widest uppercase font-bold ${
                  isAshVelvet ? "text-amber-400" : "text-rose-400"
                }`}>
                  {isAshVelvet ? "412 MAPLEWOOD AVE • REDBRIDGE" : "WORLD ADMINISTRATOR PROTOCOL"}
                </span>
                {!isAshVelvet && (
                  <span className="text-[9px] font-mono px-1.5 py-0.2 border border-rose-500/30 rounded text-rose-300/80 bg-rose-950/60">
                    ONLINE
                  </span>
                )}
              </div>
              <h2 className="text-lg font-bold text-white tracking-wide font-mono flex items-center gap-2">
                {isAshVelvet ? (
                  <>
                    PERSONAL JOURNAL <span className="text-amber-300/70 text-xs font-normal">// GOALS &amp; HOUSE NOTES</span>
                  </>
                ) : (
                  <>
                    SYSTEM INTERFACE <span className="text-rose-400/60 text-xs font-normal">// QUEST &amp; CAUSALITY</span>
                  </>
                )}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* PLAUSIBILITY GAUGE (Hidden in grounded Ash & Velvet) */}
            {!isAshVelvet && (
            <div 
              onClick={() => setShowPlausibilityInfo(!showPlausibilityInfo)}
              className="flex items-center gap-3 px-3.5 py-2 rounded-xl border border-rose-500/30 bg-rose-950/40 hover:border-rose-400/60 transition-all cursor-pointer relative group"
            >
              <Activity className={`w-4 h-4 ${tierInfo.text} animate-pulse`} />
              <div>
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                  <span className="text-zinc-400">PROBABILITY</span>
                  <span className={`font-bold ${tierInfo.text}`}>{plausibility}% [{tier.toUpperCase()}]</span>
                </div>
                <div className="w-28 sm:w-36 h-1.5 bg-black/60 rounded-full overflow-hidden border border-white/10 mt-1">
                  <div 
                    className={`h-full bg-gradient-to-r ${tierInfo.bg} transition-all duration-700`}
                    style={{ width: `${Math.min(100, Math.max(0, plausibility))}%` }}
                  />
                </div>
              </div>
              <Info className="w-3.5 h-3.5 text-rose-400/60 hover:text-rose-300 transition-colors" />

              {/* Tooltip info */}
              {showPlausibilityInfo && (
                <>
                  <div 
                    className="fixed inset-0 z-40 cursor-default" 
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowPlausibilityInfo(false);
                    }}
                  />
                  <div 
                    onClick={(e) => e.stopPropagation()}
                    className="absolute right-0 top-full mt-2 w-72 sm:w-80 p-3.5 bg-zinc-950/98 backdrop-blur-xl border border-rose-500/70 rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.9),_0_0_20px_rgba(244,63,94,0.2)] z-50 text-xs text-zinc-300 leading-relaxed font-sans"
                  >
                    <div className="flex items-center gap-1.5 text-rose-400 font-mono font-bold mb-1 text-[11px]">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>CAUSAL PLAUSIBILITY / PROBABILITY</span>
                    </div>
                    <p className="text-[11px] text-zinc-300">
                      Governs cosmic balance. Grounded actions maintain stability. Extreme, reality-defying, or suicidal bluffs drain probability, triggering high-rank enemy anomalies, severe difficulty escalation, and penalty quests.
                    </p>
                  </div>
                </>
              )}
            </div>
            )}

            <button
              onClick={onClose}
              className="w-9 h-9 rounded-xl border border-rose-500/30 bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* TABS HEADER */}
        <div className="px-4 sm:px-6 pt-3 border-b border-rose-500/20 flex gap-2 sm:gap-4 bg-rose-950/15 overflow-x-auto no-scrollbar whitespace-nowrap shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveTab("active");
              setMobileDetailView(false);
            }}
            className={`pb-2.5 px-3 font-mono text-xs font-semibold flex items-center gap-2 border-b-2 transition-all cursor-pointer shrink-0 ${
              activeTab === "active"
                ? "border-rose-500 text-rose-300 drop-shadow-[0_0_8px_rgba(244,63,94,0.7)]"
                : "border-transparent text-zinc-500 hover:text-zinc-300"
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>{isAshVelvet ? "ACTIVE GOALS" : "ACTIVE SCENARIOS"}</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-rose-950/60 text-rose-300 border border-rose-500/40">
              {activeQuests.length}
            </span>
            {activeQuests.some((q) => {
              const objs = q.objectives || [];
              const allDone = objs.length > 0 ? objs.every((o: any) => o?.completed) : q.status === "completed";
              return allDone && !q.isClaimed;
            }) && (
              <span className="text-[8px] font-mono px-1.5 py-0.2 rounded-full bg-emerald-500 text-black font-black animate-pulse">
                CLAIM READY
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("completed");
              setMobileDetailView(false);
            }}
            className={`pb-2.5 px-3 font-mono text-xs font-semibold flex items-center gap-2 border-b-2 transition-all cursor-pointer shrink-0 ${
              activeTab === "completed"
                ? "border-rose-500 text-rose-300 drop-shadow-[0_0_8px_rgba(244,63,94,0.7)]"
                : "border-transparent text-zinc-500 hover:text-zinc-300"
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>COMPLETED ARCHIVE</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-zinc-800 text-zinc-400">
              {completedQuests.length}
            </span>
            {completedQuests.some((q) => {
              const objs = q.objectives || [];
              const allDone = objs.length > 0 ? objs.every((o: any) => o?.completed) : q.status === "completed";
              return allDone && !q.isClaimed;
            }) && (
              <span className="text-[8px] font-mono px-1.5 py-0.2 rounded-full bg-emerald-500 text-black font-black animate-pulse">
                CLAIM READY
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("directives");
              setMobileDetailView(false);
            }}
            className={`pb-2.5 px-3 font-mono text-xs font-semibold flex items-center gap-2 border-b-2 transition-all cursor-pointer shrink-0 ${
              activeTab === "directives"
                ? "border-rose-500 text-rose-300 drop-shadow-[0_0_8px_rgba(244,63,94,0.7)]"
                : "border-transparent text-zinc-500 hover:text-zinc-300"
            }`}
          >
            {isAshVelvet ? <BookOpen className="w-3.5 h-3.5" /> : <Terminal className="w-3.5 h-3.5" />}
            <span>{isAshVelvet ? "HOUSE NOTES" : "ADMINISTRATIVE LOGS"}</span>
          </button>
        </div>

        {/* MODAL BODY */}
        <div key={activeTab} className="flex-1 overflow-hidden px-4 sm:px-6 pt-4 pb-7 flex flex-col md:flex-row gap-4 relative z-10">
          {activeTab === "directives" ? (
            /* ADMINISTRATIVE DIRECTIVES / HOUSE NOTES */
            <div className="w-full h-full overflow-y-auto space-y-3 font-mono text-xs pr-2">
              <div className={`p-3 border rounded-2xl text-[11px] mb-4 ${
                isAshVelvet
                  ? "bg-amber-950/25 border-amber-500/30 text-amber-200"
                  : "bg-rose-950/30 border-rose-500/30 text-rose-300"
              }`}>
                {isAshVelvet
                  ? "412 Maplewood Ave — Personal journal entries, favors owed & recent house developments."
                  : "> SYSTEM CORE STATUS: MONITORING ASTRA CONTINENT TEMPORAL STRAND..."}
              </div>
              {systemDirectives.length === 0 ? (
                <div className="text-zinc-500 italic p-6 text-center">
                  {isAshVelvet ? "No house notes recorded yet." : "No administrative logs recorded yet."}
                </div>
              ) : (
                systemDirectives.map((directive, idx) => {
                  const displayDirective = isAshVelvet
                    ? directive
                        .replace(/^\[SYSTEM:\s*/i, "")
                        .replace(/\]$/, "")
                        .replace(/\[COMPANION QUEST\]/gi, "[Housemate Milestone]")
                        .replace(/Heart Resonance/gi, "Relationship Bond")
                    : directive;
                  const isCleared = directive.includes("Cleared") || directive.includes("Verified") || directive.includes("OVERCOME");
                  const isProgress = directive.includes("Objective") || directive.includes("Progress") || directive.includes("Updated");
                  const isAssigned = directive.includes("New Scenario") || directive.includes("Assigned");
                  const isPenalty = directive.includes("Failed") || directive.includes("PENALTY") || directive.includes("Critical") || directive.includes("Calamity");

                  const borderClass = isCleared
                    ? "border-emerald-500/30 bg-emerald-950/20 text-emerald-200"
                    : isProgress
                    ? "border-cyan-500/30 bg-cyan-950/20 text-cyan-200"
                    : isAssigned
                    ? "border-amber-500/30 bg-amber-950/20 text-amber-200"
                    : isPenalty
                    ? "border-rose-500/40 bg-rose-950/30 text-rose-200"
                    : "border-white/10 bg-zinc-900/80 text-zinc-300";

                  const badgeColor = isCleared
                    ? "text-emerald-400"
                    : isProgress
                    ? "text-cyan-400"
                    : isAssigned
                    ? "text-amber-400"
                    : isPenalty
                    ? "text-rose-400"
                    : "text-zinc-400";

                  return (
                    <div
                      key={idx}
                      className={`p-3 rounded-xl border text-xs sm:text-sm font-mono leading-relaxed flex items-start gap-3 transition-all ${borderClass}`}
                    >
                      <span className={`font-bold shrink-0 text-xs ${badgeColor}`}>#{systemDirectives.length - idx}</span>
                      <span className="flex-1 break-words">{displayDirective}</span>
                    </div>
                  );
                })
              )}
            </div>
          ) : currentQuests.length === 0 ? (
            <div className="w-full flex flex-col items-center justify-center text-center p-8 sm:p-12 text-zinc-500">
              <div className="w-14 h-14 rounded-2xl bg-rose-950/30 border border-rose-500/20 flex items-center justify-center mb-4">
                {isAshVelvet ? (
                  <BookOpen className="w-7 h-7 text-amber-400/60" />
                ) : (
                  <Terminal className="w-7 h-7 text-rose-400/50" />
                )}
              </div>
              <p className="text-sm font-mono text-zinc-300 font-semibold">
                {activeTab === "active"
                  ? isAshVelvet
                    ? "No active house goals right now."
                    : "No active system scenarios assigned."
                  : isAshVelvet
                  ? "No completed goals archived yet."
                  : "No completed quests archived yet."}
              </p>
              <p className="text-xs text-zinc-500 mt-1.5 max-w-md leading-relaxed">
                {activeTab === "active"
                  ? isAshVelvet
                    ? "Spend time with your housemates around 412 Maplewood or Redbridge to spark new personal goals and favors."
                    : "All current directives have been resolved. Advance the narrative on your next turn for the World Administrator to issue a new scenario."
                  : isAshVelvet
                  ? "Completed favors, rent milestones, and housemate breakthroughs will be saved here."
                  : "Complete scenario objectives during your chronicle to archive cleared directives here."}
              </p>
              {activeTab === "active" && completedQuests.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("completed");
                    setSelectedQuestId(completedQuests[0]?.id || null);
                    setMobileDetailView(false);
                  }}
                  className="mt-4 px-4 py-2 rounded-xl border border-rose-500/40 bg-rose-950/40 hover:bg-rose-900/50 text-rose-200 font-mono text-xs flex items-center gap-2 transition-all cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Inspect Completed Archive ({completedQuests.length})</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {/* QUEST LIST DRAWER */}
              <div
                className={`w-full md:w-5/12 overflow-y-auto space-y-2.5 pr-1 sm:pr-2 flex-1 md:flex-initial ${
                  mobileDetailView ? "hidden md:block" : "block"
                }`}
              >
                {currentQuests.map((quest, idx) => {
                  const styleMap = isAshVelvet ? ASH_VELVET_STAKES_STYLES : DIFFICULTY_STYLES;
                  const diffStyle = styleMap[quest.difficulty] || styleMap.E;
                  const isSelected = selectedQuest?.id === quest.id;
                  const questObjs = Array.isArray(quest.objectives) ? quest.objectives : [];
                  const completedObjectives = questObjs.filter((o) => o && o.completed).length;

                  return (
                    <div
                      key={`${activeTab}_${quest.id}_${idx}`}
                      onClick={() => {
                        setSelectedQuestId(quest.id);
                        setMobileDetailView(true);
                      }}
                      className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col gap-2 relative ${
                        isSelected
                          ? "bg-rose-950/40 border-rose-500 text-white shadow-[0_0_20px_rgba(244,63,94,0.3)] ring-1 ring-rose-500/40"
                          : "bg-zinc-900/80 border-white/10 text-zinc-400 hover:border-rose-500/30 hover:bg-zinc-900"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-[9px] font-mono px-2 py-0.5 rounded-full border font-bold ${diffStyle.badge}`}
                          >
                            {diffStyle.label}
                          </span>
                          <span className="text-[10px] font-mono text-rose-400/80 uppercase">
                            {quest.type}
                          </span>
                        </div>
                        {((!quest.isClaimed && (questObjs.length > 0 ? completedObjectives === questObjs.length : quest.status === "completed"))) ? (
                          <span className="text-[9px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 animate-pulse font-bold">
                            CLAIM READY
                          </span>
                        ) : quest.isClaimed ? (
                          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-950/60 text-emerald-400/80 border border-emerald-500/20">
                            CLAIMED
                          </span>
                        ) : null}
                      </div>

                      <h4 className="font-bold text-sm text-zinc-100 line-clamp-1">{quest.title}</h4>

                      <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400 pt-1 border-t border-white/5">
                        <span>Progress</span>
                        <span className={completedObjectives === questObjs.length ? "text-emerald-400" : "text-rose-300"}>
                          {completedObjectives} / {questObjs.length} Objectives
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* QUEST DETAIL VIEW */}
              {selectedQuest && (
                <div
                  className={`w-full md:w-7/12 flex-1 bg-zinc-900/90 border border-rose-500/25 rounded-2xl p-4 sm:p-5 flex flex-col justify-between overflow-y-auto ${
                    mobileDetailView ? "flex" : "hidden md:flex"
                  }`}
                >
                  <div className="space-y-4">
                    {/* Mobile Back Button to Quest List */}
                    <button
                      type="button"
                      onClick={() => setMobileDetailView(false)}
                      className="md:hidden flex items-center gap-1.5 text-xs font-mono text-rose-300 hover:text-white mb-2 py-1.5 px-3 rounded-xl bg-white/5 border border-white/10 self-start cursor-pointer active:scale-95"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back to Scenarios List</span>
                    </button>

                    <div className="flex items-start justify-between gap-3 border-b border-rose-500/20 pb-3">
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <span
                            className={`text-[10px] font-mono px-2 py-0.5 rounded-full border font-bold ${
                              (isAshVelvet ? ASH_VELVET_STAKES_STYLES : DIFFICULTY_STYLES)[selectedQuest.difficulty]?.badge ||
                              (isAshVelvet ? ASH_VELVET_STAKES_STYLES.E.badge : DIFFICULTY_STYLES.E.badge)
                            }`}
                          >
                            {(isAshVelvet ? ASH_VELVET_STAKES_STYLES : DIFFICULTY_STYLES)[selectedQuest.difficulty]?.label ||
                              (isAshVelvet ? "HOUSEHOLD" : "E-RANK")}
                          </span>
                          <span className="text-[10px] font-mono text-rose-400 uppercase tracking-widest">
                            [{isAshVelvet && selectedQuest.type === "scenario" ? "GOAL" : selectedQuest.type.toUpperCase()}]
                          </span>
                        </div>
                        <h3 className="text-lg font-bold text-white tracking-wide font-mono">
                          {selectedQuest.title}
                        </h3>
                      </div>

                      <span
                        className={`text-[10px] font-mono px-2.5 py-1 rounded-full uppercase font-bold border ${
                          selectedQuest.status === "completed"
                            ? "bg-emerald-950/80 border-emerald-500 text-emerald-300"
                            : selectedQuest.status === "failed"
                            ? "bg-rose-950/80 border-rose-500 text-rose-300"
                            : "bg-rose-950/80 border-rose-500 text-rose-300 animate-pulse"
                        }`}
                      >
                        {selectedQuest.status}
                      </span>
                    </div>

                    {/* Quest Description */}
                    <div>
                      <p className="text-xs font-mono text-zinc-400 block mb-1">
                        {isAshVelvet ? "GOAL SUMMARY" : "SCENARIO DIRECTIVE"}
                      </p>
                      <p className="text-xs text-zinc-200 leading-relaxed bg-black/40 border border-white/10 p-3 rounded-xl font-sans">
                        {selectedQuest.description}
                      </p>
                    </div>

                    {/* Objectives */}
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <p className="text-xs font-mono text-zinc-400">OBJECTIVES</p>
                        {!selectedQuest.isClaimed && onToggleQuestObjective && (
                          <span className="text-[10px] font-mono text-zinc-500">
                            Click any objective to toggle
                          </span>
                        )}
                      </div>
                      <div className="space-y-2">
                        {(selectedQuest.objectives || []).map((obj, i) => {
                          const canToggle = Boolean(!selectedQuest.isClaimed && onToggleQuestObjective);
                          const isCompleted = Boolean(obj?.completed);

                          if (canToggle) {
                            return (
                              <button
                                key={i}
                                type="button"
                                onClick={() => onToggleQuestObjective?.(selectedQuest.id, i)}
                                title={isCompleted ? "Click to mark objective incomplete" : "Click to mark objective complete"}
                                className={`w-full text-left p-2.5 rounded-xl border flex items-center gap-3 text-xs transition-all cursor-pointer group ${
                                  isCompleted
                                    ? "bg-emerald-950/35 border-emerald-500/45 text-emerald-200 hover:bg-emerald-950/50"
                                    : "bg-black/50 border-rose-500/25 text-zinc-200 hover:border-emerald-500/50 hover:bg-emerald-950/20"
                                }`}
                              >
                                {isCompleted ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                                ) : (
                                  <Circle className="w-4 h-4 text-rose-400 group-hover:text-emerald-400 transition-colors shrink-0" />
                                )}
                                <span className={`flex-1 ${isCompleted ? "line-through opacity-80" : ""}`}>
                                  {obj?.text || "Investigate objective"}
                                </span>
                                <span
                                  className={`text-[10px] font-mono px-2 py-0.5 rounded-md border shrink-0 transition-colors ${
                                    isCompleted
                                      ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                                      : "bg-zinc-900/80 border-white/10 text-zinc-400 group-hover:border-emerald-500/40 group-hover:text-emerald-300"
                                  }`}
                                >
                                  {isCompleted ? "✓ Done" : "Mark Done"}
                                </span>
                              </button>
                            );
                          }

                          return (
                            <div
                              key={i}
                              className={`p-2.5 rounded-xl border flex items-center gap-3 text-xs ${
                                isCompleted
                                  ? "bg-emerald-950/30 border-emerald-500/40 text-emerald-200 line-through opacity-80"
                                  : "bg-black/50 border-rose-500/20 text-zinc-200"
                              }`}
                            >
                              {isCompleted ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                              ) : (
                                <Circle className="w-4 h-4 text-rose-400 shrink-0" />
                              )}
                              <span className="flex-1">{obj?.text || "Investigate objective"}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {selectedQuest.progressNote && (
                      <div className="text-[11px] font-mono text-rose-300/80 bg-rose-950/30 border border-rose-500/30 p-2.5 rounded-xl">
                        &gt; {selectedQuest.progressNote}
                      </div>
                    )}
                  </div>

                  {/* Rewards Preview */}
                  <div className="pt-4 mt-4 border-t border-rose-500/20">
                    <p className={`text-[11px] font-mono block mb-2 font-bold uppercase tracking-wider ${
                      isAshVelvet ? "text-amber-300" : "text-rose-300"
                    }`}>
                      {isAshVelvet ? "OUTCOME & PAYOUT" : "SYSTEM CLEAR REWARDS"}
                    </p>
                    <div className="flex flex-wrap gap-2 text-xs">
                      {!isAshVelvet && Boolean(selectedQuest.rewards?.exp && selectedQuest.rewards.exp > 0) && (
                        <span className="px-2.5 py-1 rounded-lg bg-rose-950/60 border border-rose-400/40 text-rose-300 font-mono flex items-center gap-1.5">
                          <Zap className="w-3.5 h-3.5" /> +{selectedQuest.rewards?.exp} EXP
                        </span>
                      )}
                      {Boolean(selectedQuest.rewards?.gold && selectedQuest.rewards.gold > 0) && (
                        <span className="px-2.5 py-1 rounded-lg bg-amber-950/60 border border-amber-400/40 text-amber-300 font-mono flex items-center gap-1.5">
                          <Coins className="w-3.5 h-3.5" />{" "}
                          {currencyLabel === "Cash"
                            ? `+$${selectedQuest.rewards?.gold} Cash`
                            : `+${selectedQuest.rewards?.gold} ${currencyLabel}`}
                        </span>
                      )}
                      {!isAshVelvet && Boolean(selectedQuest.rewards?.statPoints && selectedQuest.rewards.statPoints > 0) && (
                        <span className="px-2.5 py-1 rounded-lg bg-purple-950/60 border border-purple-400/40 text-purple-300 font-mono flex items-center gap-1.5">
                          <Award className="w-3.5 h-3.5" /> +{selectedQuest.rewards?.statPoints} Stat Points
                        </span>
                      )}
                      {Boolean(selectedQuest.rewards?.title) && (
                        <span className="px-2.5 py-1 rounded-lg bg-pink-950/60 border border-pink-400/40 text-pink-300 font-mono flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5" /> {isAshVelvet ? selectedQuest.rewards?.title : `Title: ${selectedQuest.rewards?.title}`}
                        </span>
                      )}
                      {Array.isArray(selectedQuest.rewards?.items) &&
                        selectedQuest.rewards.items.map((item, idx) => (
                          <span
                            key={idx}
                            className="px-2.5 py-1 rounded-lg bg-zinc-800 border border-white/20 text-zinc-200 font-mono flex items-center gap-1.5"
                          >
                            <Package className="w-3.5 h-3.5" /> {item}
                          </span>
                        ))}
                    </div>
                  </div>

                  {/* Interactive Claim Clearance Action */}
                  {(() => {
                    const objs = selectedQuest.objectives || [];
                    const allObjsDone = objs.length > 0 ? objs.every((o) => o?.completed) : selectedQuest.status === "completed";
                    const isEligible = allObjsDone;
                    const isClaimed = Boolean(selectedQuest.isClaimed);

                    if (isEligible && !isClaimed && onCompleteQuest) {
                      return (
                        <div className="pt-3 border-t border-rose-500/20">
                          <button
                            type="button"
                            onClick={() => onCompleteQuest(selectedQuest.id)}
                            className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-500 hover:from-emerald-500 hover:to-teal-400 text-white font-mono text-xs font-bold transition-all shadow-[0_0_25px_rgba(16,185,129,0.5)] flex items-center justify-center gap-2 cursor-pointer active:scale-98 animate-pulse hover:animate-none"
                          >
                            <CheckCircle2 className="w-4 h-4 text-white" />
                            <span>
                              {isAshVelvet ? "Complete Goal & Collect Payout" : "Claim Clearance & Unlock Resonance Rewards"}
                            </span>
                          </button>
                        </div>
                      );
                    }

                    if (isClaimed) {
                      return (
                        <div className="pt-3 border-t border-white/10 flex items-center justify-center gap-2 text-xs font-mono text-emerald-300 bg-emerald-950/30 py-2.5 rounded-xl border border-emerald-500/30">
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                          <span>
                            {isAshVelvet ? "Goal Completed" : "Clearance Claimed • System Rewards Synchronized"}
                          </span>
                        </div>
                      );
                    }

                    return (
                      <div className="pt-3 border-t border-white/10 space-y-2.5">
                        <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400 px-1">
                          <span className="flex items-center gap-1.5 text-zinc-400">
                            <Circle className="w-3.5 h-3.5 text-rose-400 animate-pulse" />
                            Objectives In Progress
                          </span>
                          <span className="text-zinc-500">Check off objectives or mark complete below</span>
                        </div>
                        {(onManualCompleteQuest || onCompleteQuest) && (
                          <button
                            type="button"
                            onClick={() => (onManualCompleteQuest || onCompleteQuest)?.(selectedQuest.id)}
                            className="w-full py-2.5 px-3 rounded-xl border border-emerald-500/45 bg-emerald-950/40 hover:bg-emerald-900/55 hover:border-emerald-400/70 text-emerald-200 font-mono text-xs font-semibold transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
                          >
                            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                            <span>{isAshVelvet ? "Mark Goal Complete" : "Mark Quest Complete & Claim Rewards"}</span>
                          </button>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default SystemQuestModal;
