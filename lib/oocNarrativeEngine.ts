/**
 * OOC.ai-Grade Two-Pass Narrative & Autonomous Character Performance Engine
 *
 * Solves the root causes of robotic / padded RPG LLM writing:
 * 1. Decouples Creative Prose Generation (Pass 1 — Pure Unescaped Plain Text on Claude Sonnet 4.6 / DeepSeek V3.2 / Euryale)
 *    from Structured LitRPG State & Choice Extraction (Pass 2 — Fast JSON-mode Gemini 2.5 Flash).
 * 2. Eliminates `[COMPLETED PRIOR TURN...]` log pollution and mid-sentence slicing, feeding up to 16 clean,
 *    unmutilated `user` / `assistant` turns so prose rhythm compounds naturally.
 * 3. Prunes off-screen companions and irrelevant world rules (~60% smaller creative system prompt).
 * 4. Injects live Autonomous NPC Subtext Agendas (physical business, unspoken wants, independent friction)
 *    so characters act like living people rather than sycophantic Q&A bots.
 * 5. Supports inline `(OOC: ...)` / `[OOC: ...]` stage directions + persistent Director Notes.
 */

import {
  getNarrationProseDirective,
  NarrativeDepthMode,
  UNIVERSAL_IMMERSION_AND_GRAMMAR_DIRECTIVE,
} from "@/lib/narrationStyles";
import { cleanStreamingProse, streamChatCompletion, throttleLatest } from "@/lib/llmStream";
import { buildCacheableSystemMessage, cachedPromptTokens } from "@/lib/promptCache";
import { replaceRetiredModel } from "@/lib/modelCatalog";
import { storySummaryPromptBlock } from "@/lib/storySummary";
import {
  buildActiveSpeakerPersonaLock,
  getCompanionPersonaFingerprint,
} from "@/lib/characterPersonas";
import {
  detectPresentCompanionsFromProse,
  matchCanonicalCompanionName,
} from "@/lib/scenePresence";
import {
  extractPlayerVoiceStyleFromHistory,
  getDominantTendencyLabel,
  getPersonaVoiceProfile,
} from "@/lib/personalityArchitect";
import { parseModelJsonLenient } from "@/lib/jsonSalvage";
import { LabyrinthState } from "@/types/starfall_labyrinth";
import { isWorld } from "@/lib/worlds";

export interface ParsedOocInput {
  inCharacterAction: string;
  inlineOocDirective: string | null;
  combinedDirectorNotes: string | null;
  isPureOocNote: boolean;
}

/**
 * Extracts inline `(OOC: ...)` or `[OOC: ...]` stage directions from player input
 * and merges them with any persistent Director Notes from the UI drawer.
 */
export function parseOocInput(
  rawAction: string,
  persistentDirectorNotes?: string | null
): ParsedOocInput {
  const raw = String(rawAction || "").trim();
  const extractedNotes: string[] = [];

  if (persistentDirectorNotes && persistentDirectorNotes.trim()) {
    extractedNotes.push(persistentDirectorNotes.trim());
  }

  // Match `(OOC: ...)` or `[OOC: ...]` or `// OOC: ...`
  let stripped = raw
    .replace(/\(\s*OOC\s*:\s*([^)]+)\)/gi, (_m, inner) => {
      if (inner && inner.trim()) extractedNotes.push(inner.trim());
      return "";
    })
    .replace(/\[\s*OOC\s*:\s*([^\]]+)\]/gi, (_m, inner) => {
      if (inner && inner.trim()) extractedNotes.push(inner.trim());
      return "";
    })
    .trim();

  // Also support messages starting with `OOC:` directly
  if (/^OOC\s*:/i.test(stripped)) {
    const body = stripped.replace(/^OOC\s*:\s*/i, "").trim();
    if (body) extractedNotes.push(body);
    stripped = "";
  }

  const inlineOnly = extractedNotes
    .filter((n) => n !== persistentDirectorNotes?.trim())
    .join(" | ");

  const isPureOocNote = stripped.length === 0 && extractedNotes.length > 0;
  const inCharacterAction = isPureOocNote
    ? "[Continue the current scene following the OOC Director Note]"
    : stripped || raw;

  return {
    inCharacterAction,
    inlineOocDirective: inlineOnly || null,
    combinedDirectorNotes:
      extractedNotes.length > 0 ? extractedNotes.join("\n- ") : null,
    isPureOocNote,
  };
}

/**
 * Builds clean, unmutilated `user` / `assistant` turn history (up to 16 turns)
 * WITHOUT meta-log headers (`[COMPLETED PRIOR TURN...]`) or mid-sentence `...` truncation.
 */
export function buildCleanConversationHistory(
  recentHistory: { speaker: string; text: string }[] | undefined | null,
  playerName: string,
  maxTurns: number = 16
): { role: "user" | "assistant"; content: string }[] {
  if (!Array.isArray(recentHistory) || recentHistory.length === 0) {
    return [];
  }

  const cleanPlayer = (playerName || "Wanderer").trim().toLowerCase();
  const sliced = recentHistory.slice(-maxTurns);
  const out: { role: "user" | "assistant"; content: string }[] = [];

  for (const item of sliced) {
    const rawText = String(item?.text || "").trim();
    if (!rawText) continue;
    // Strip any legacy meta wrappers if present in old saves
    const cleaned = rawText
      .replace(/^\[COMPLETED PRIOR TURN[^\]]*\]:?\s*/i, "")
      .trim();
    if (!cleaned) continue;

    const speakerLower = String(item?.speaker || "").trim().toLowerCase();
    const role: "user" | "assistant" =
      speakerLower === cleanPlayer || speakerLower === "player" || speakerLower === "you"
        ? "user"
        : "assistant";

    // Merge consecutive messages of the same role so strict alternating APIs (Anthropic/DeepSeek) never complain
    if (out.length > 0 && out[out.length - 1].role === role) {
      out[out.length - 1].content += `\n\n${cleaned}`;
    } else {
      out.push({ role, content: cleaned });
    }
  }

  // Ensure history starts with `user` or if it starts with `assistant` (e.g. prologue), keep it valid
  return out;
}

/**
 * Generates live, autonomous NPC subtext agendas for ONLY the characters physically in the room.
 * Prevents companions from acting like passive interview bots waiting to praise the player.
 */
export function buildAutonomousSceneSubtext(params: {
  presentCompanions: any[];
  activeSpeakerName: string;
  location: string;
  labyrinthState?: LabyrinthState | null;
  turnNumber?: number;
  speakerKnowsPlayerName?: boolean;
  speakerKnownFacts?: string[];
}): string {
  const {
    presentCompanions,
    activeSpeakerName,
    location,
    labyrinthState,
    turnNumber = 1,
    speakerKnowsPlayerName = true,
    speakerKnownFacts = [],
  } = params;
  if (!presentCompanions || presentCompanions.length === 0) {
    return `--- SOLITUDE SCENE LOCK ---
No companions are physically present in ${location}. Focus strictly on tactile atmosphere, environmental tension, and the protagonist's immediate physical reality.`;
  }

  const lines = presentCompanions.map((comp, idx) => {
    const fp = getCompanionPersonaFingerprint(comp);
    const affection = typeof comp?.affection === "number" ? comp.affection : 15;
    const rosterEntry = labyrinthState?.roster?.find(
      (r) => r.heroineName.toLowerCase() === String(comp?.name || "").toLowerCase()
    );
    const isWounded = rosterEntry?.status === "WOUNDED";
    const negSwitch = Boolean(rosterEntry?.negativeSwitchActive);

    // Rotate subtle physical business seeds by turn number so props never repeat back-to-back!
    const physicalSeeds = [
      "checking sightlines, adjusting a strap or cuff, or interacting with something concrete in the room",
      "shifting weight off a sore step, rationing gear, or studying the protagonist's posture before answering",
      "doing something practical with her hands while speaking rather than standing like a statue",
    ];
    const physicalHabit = physicalSeeds[(turnNumber + idx) % physicalSeeds.length];

    let immediateAgenda =
      affection < 25
        ? "Guarded and testing whether the protagonist's competence is real or luck; gives nothing away for free."
        : affection < 55
          ? "Invested in keeping the unit alive and quietly curious about what drives the protagonist, though quick to push back on reckless calls."
          : "Deeply loyal and attuned to the protagonist's smallest tells, balancing sharp banter with unspoken protective closeness.";

    if (isWounded) {
      immediateAgenda =
        "Hiding pain from a critical dungeon wound (-30% vitality) so she won't be benched, breathing shallower while stubbornly holding her post.";
    } else if (negSwitch) {
      immediateAgenda =
        "Currently locked in Negative Switch overdrive—eerily calm, surgical, speaking in spare razor-sharp phrases while fighting to stay tethered to the protagonist's voice.";
    }

    const isPrimary =
      fp.name.toLowerCase() === String(activeSpeakerName || "").toLowerCase();

    const firstMeetingInquiryClause =
      isPrimary && !speakerKnowsPlayerName
        ? `\n   - FIRST-MEETING INTRODUCTION & NAME CURIOSITY (MANDATORY): She still doesn't know the protagonist's name (or full story) and naturally prompts him for his name and an introduction in her own signature attitude during her dialogue.`
        : isPrimary && speakerKnownFacts.length === 0 && turnNumber <= 3
          ? `\n   - EARLY ACQUAINTANCE CURIOSITY: She knows his name, but still knows almost nothing about his background or what brought him here—she naturally asks a sharp, in-character question about his story.`
          : "";

    return `${idx + 1}. ${fp.name} (${fp.archetype})${isPrimary ? " [PRIMARY SCENE FOCUS]" : " [IN ROOM]"} — Affection: ${affection}%
   - Autonomous Subtext & Agenda: ${immediateAgenda}
   - Live Physicality: Ground her speech in ${physicalHabit}. Never reuse the exact same prop gesture from the last message.${firstMeetingInquiryClause}`;
  });

  return `--- AUTONOMOUS CHARACTER SUBTEXT & LIVE SCENE BLOCKING (PRESENT CAST ONLY) ---
Off-screen characters are strictly absent and CANNOT speak or appear unless newly entering.
${lines.join("\n")}`;
}

export const UNCENSORED_RP_MODELS = [
  "deepseek/deepseek-v3.2",
  "thedrummer/skyfall-36b-v2",
  "thedrummer/unslopnemo-12b",
  "thedrummer/cydonia-24b-v4.1",
  "nousresearch/hermes-4-405b",
  "sao10k/l3-lunaris-8b",
] as const;

export function isExplicitUncensoredModel(modelId?: string | null): boolean {
  if (!modelId) return false;
  const m = modelId.toLowerCase().trim();
  return (
    m.includes("deepseek") ||
    m.includes("euryale") ||
    m.includes("magnum") ||
    m.includes("skyfall") ||
    m.includes("unslopnemo") ||
    m.includes("cydonia") ||
    m.includes("hermes") ||
    m.includes("lunaris") ||
    m.includes("mythomax")
  );
}

/**
 * Detects whether the current turn or scene is entering or actively in an intimate,
 * sensual, romantic, or 18+ encounter so choice and prose generation automatically
 * route through uncensored LLMs without safety refusals or sanitized choices.
 */
export function isIntimateSceneContext(params: {
  actionText?: string | null;
  narrativeText?: string | null;
  latestDialogue?: string | null;
  recentHistory?: Array<{ speaker?: string; text?: string }> | null;
  presentCompanions?: any[] | null;
  rerollFocus?: string | null;
  storyId?: string | null;
  location?: string | null;
}): boolean {
  const focusLower = String(params.rerollFocus || "").toLowerCase();
  if (
    focusLower === "romantic" ||
    focusLower.includes("intimate") ||
    focusLower.includes("flirt") ||
    focusLower.includes("lust") ||
    focusLower.includes("nsfw")
  ) {
    return true;
  }

  const comps = Array.isArray(params.presentCompanions) ? params.presentCompanions : [];
  for (const c of comps) {
    if (!c) continue;
    const w = String(c.activeWardrobe || "").toLowerCase();
    if (w.startsWith("nsfw_") || w === "lingerie" || w === "nightwear" || w === "swim") {
      return true;
    }
    const lust = typeof c.lust === "number" ? c.lust : 0;
    const sens = typeof c.sensitivity === "number" ? c.sensitivity : 0;
    const aff = typeof c.affection === "number" ? c.affection : 0;
    if (lust >= 28 || sens >= 28 || aff >= 50) {
      return true;
    }
  }

  const recentSnippet = Array.isArray(params.recentHistory)
    ? params.recentHistory
        .slice(-4)
        .map((h) => h?.text || "")
        .join(" ")
    : "";
  // The broad word list is for what the player writes. Text the model wrote (narration,
  // dialogue, earlier turns) is full of words like "lips" or "bed", so it goes through the
  // stricter proseShowsIntimateScene test instead.
  const playerCorpus = String(params.actionText || "");
  const modelCorpus = `${params.narrativeText || ""} ${params.latestDialogue || ""} ${recentSnippet}`;

  if (/^\[(flame|lust|dom|seduce|intimate|romance|kiss|tease)\b/i.test(String(params.actionText || "").trim())) {
    return true;
  }

  const intimatePattern =
    /\b(kiss|kissing|kisses|lips|tongue|undress|unbutton|unbuttons|unbuttoned|unzip|strip|naked|nude|bare\s+(?:skin|thighs|legs|chest|shoulders|breasts)|breasts|cleavage|nipples|thighs|panties|underwear|bra|lingerie|stockings|towel|skirt\s+flipped|skirt\s+up|lap|straddle|straddling|grind|grinding|moan|moans|moaning|gasp|gasps|shiver|shivers|caress|stroke|grope|spank|choke|pin\s+her|pinned|bed|mattress|sheets|aroused|arousal|lust|climax|orgasm|lick|suck|bite|collarbone|inner\s+thigh|footplay|barefoot|toes|sole|arch|ankle|kneel|knees|obey|submit|submission|dominate|intimate|make\s+out)\b/i;

  return intimatePattern.test(playerCorpus) || proseShowsIntimateScene(modelCorpus);
}

// Words that on their own signal a sexual or undressing scene.
const EXPLICIT_PROSE_PATTERN =
  /\b(undress(?:es|ed|ing)?|unbutton(?:s|ed|ing)?\s+(?:her|his|my|your)\s+(?:shirt|blouse|dress|jeans|pants)|naked|nude|breasts?|nipples?|cleavage|panties|lingerie|bra\b|underwear|straddl(?:e|es|ed|ing)|grind(?:s|ing)?\s+(?:against|on|into)|moan(?:s|ed|ing)?|aroused|arousal|climax(?:ed|es|ing)?|orgasm\w*|grop(?:e|es|ed|ing)|make\s+out|making\s+out|made\s+out|inner\s+thighs?|footplay)\b/gi;

// Words that can be romantic but also appear in ordinary prose ("licked his
// lips", "fell into bed"); only several different ones together suggest intimacy.
// Plain body and movement words (knees, ankle, toes, shiver, gasp, kneel,
// barefoot, bite) are left out entirely: they are too common in action writing.
const SUGGESTIVE_PROSE_PATTERN =
  /\b(kiss(?:es|ed|ing)?|lips|tongue|thighs?|lap|caress(?:es|ed|ing)?|strok(?:e|es|ed|ing)|bed|mattress|sheets|towel|stockings|collarbone|lust|pinned|spank\w*|lick(?:s|ed)?|suck(?:s|ed)?|obey|submit|submission|dominate|intimate)\b/gi;

/**
 * Stricter intimacy test for text the model itself wrote. Literary prose is
 * full of words like "lips", "bed" or "shiver", so one of those alone no longer
 * flags a scene: it takes an explicit term, or at least three different
 * suggestive ones. Used only to pick the Pass 2 (state & choices) model chain.
 */
export function proseShowsIntimateScene(prose?: string | null): boolean {
  const text = String(prose || "");
  if (!text) return false;
  EXPLICIT_PROSE_PATTERN.lastIndex = 0;
  if (EXPLICIT_PROSE_PATTERN.test(text)) return true;
  // Rough stemming so "kiss" and "kissed" count once.
  const distinct = new Set(
    (text.match(SUGGESTIVE_PROSE_PATTERN) || []).map((w) =>
      w.toLowerCase().replace(/(ing|ed|es|s)$/, "")
    )
  );
  return distinct.size >= 3;
}

/**
 * Resolves the model chain for generating player choices (Pass 2, /api/generate-choices, /api/expand-action).
 * When `isIntimate` is true, strictly prioritizes uncensored LLMs so choices are never sanitized or refused.
 */
export function resolveChoiceModelChain(
  requestedModel?: string | null,
  isIntimate: boolean = false
): string[] {
  const m = replaceRetiredModel(String(requestedModel || "").trim());
  const specificUncensored =
    m.includes("/") && isExplicitUncensoredModel(m) ? m : null;

  if (isIntimate || m === "ooc-two-pass-deepseek" || m === "orchestrated-hybrid-deepseek") {
    const baseUncensored = [...UNCENSORED_RP_MODELS];
    if (specificUncensored) {
      return [
        specificUncensored,
        ...baseUncensored.filter((candidate) => candidate !== specificUncensored),
      ];
    }
    return baseUncensored;
  }

  if (specificUncensored) {
    return [
      specificUncensored,
      "deepseek/deepseek-v3.2",
      "google/gemini-3.5-flash-lite",
      "thedrummer/cydonia-24b-v4.1",
      "sao10k/l3-lunaris-8b",
    ].filter((candidate, idx, arr) => arr.indexOf(candidate) === idx);
  }

  return [
    "google/gemini-3.5-flash-lite",
    "deepseek/deepseek-v3.2",
    "thedrummer/cydonia-24b-v4.1",
    "thedrummer/skyfall-36b-v2",
    "sao10k/l3-lunaris-8b",
  ];
}

/**
 * Resolves the Pass 1 creative model priority list for OpenRouter.
 */
export function resolveCreativeModelChain(
  requestedModel?: string,
  isIntimate: boolean = false
): string[] {
  const m = replaceRetiredModel(String(requestedModel || "").trim());
  if (isIntimate) {
    const specificUncensored =
      m.includes("/") && isExplicitUncensoredModel(m) ? m : null;
    const uncensoredChain = [
      "deepseek/deepseek-v3.2",
      "thedrummer/skyfall-36b-v2",
      "thedrummer/unslopnemo-12b",
      "thedrummer/cydonia-24b-v4.1",
      "nousresearch/hermes-4-405b",
      "sao10k/l3-lunaris-8b",
    ];
    return specificUncensored
      ? [specificUncensored, ...uncensoredChain.filter((d) => d !== specificUncensored)]
      : uncensoredChain;
  }

  const defaults = [
    "anthropic/claude-sonnet-4.6",
    "deepseek/deepseek-v3.2",
    "thedrummer/skyfall-36b-v2",
    "google/gemini-3.5-flash-lite",
  ];

  if (
    !m ||
    m === "orchestrated-hybrid" ||
    m === "ooc-two-pass-sonnet" ||
    m === "anthropic/claude-sonnet-4.6"
  ) {
    return defaults;
  }

  if (
    m === "orchestrated-hybrid-deepseek" ||
    m === "ooc-two-pass-deepseek" ||
    m === "deepseek/deepseek-v3.2"
  ) {
    return [
      "deepseek/deepseek-v3.2",
      "thedrummer/skyfall-36b-v2",
      "thedrummer/unslopnemo-12b",
      "anthropic/claude-sonnet-4.6",
      "google/gemini-3.5-flash-lite",
    ];
  }

  return [m, ...defaults.filter((d) => d !== m)];
}

/**
 * Checks whether the current request should execute the OOC.ai Two-Pass Creative + State Engine.
 * Enabled for all Cloud turns whenever OpenRouter API key is present!
 */
export function shouldUseOocTwoPassEngine(params: {
  isLocal: boolean;
  apiKey?: string;
  modelId?: string;
}): boolean {
  if (params.isLocal || !params.apiKey) return false;
  // Allow explicit single-pass override only if user specifically selects legacy flash-only fast mode
  if (params.modelId === "single-pass-flash") return false;
  return true;
}

export function extractOpenRouterErrorInfo(
  status: number,
  rawBody: string
): { detail: string; isAccountAuthError: boolean } {
  let detail = rawBody.slice(0, 160);
  try {
    const parsedErr = JSON.parse(rawBody);
    detail = parsedErr?.error?.message || parsedErr?.message || detail;
  } catch { }
  const isAccountAuthError =
    status === 401 ||
    status === 402 ||
    (status === 403 &&
      /key|credit|limit|quota|insufficient|unauthorized|forbidden/i.test(detail));
  return { detail, isAccountAuthError };
}

/**
 * Executes Pass 1 (Pure Unescaped Creative Prose) + Pass 2 (Fast Gemini 2.5 Flash Structured JSON Extractor).
 */
export async function executeOocTwoPassTurn(params: {
  apiKey: string;
  userKey: string;
  requestedModelId?: string;
  temperature: number;
  maxTokens: number;
  repetitionPenalty: number;
  narrativeDepth: NarrativeDepthMode;
  narrationTone: string;
  storyId?: string;
  storyTitle: string;
  settingName: string;
  location: string;
  timeOfDay?: string;
  playerProfile: any;
  presentCompanions: any[];
  allCastNames?: string[];
  scheduledInRoomNames?: string[];
  activeSpeakerName: string;
  speakerAffection: number;
  speakerKnowsPlayerName: boolean;
  recentHistory: { speaker: string; text: string }[];
  rawAction: string;
  isCustomAction: boolean;
  persistentDirectorNotes?: string | null;
  pendingObjectives: string[];
  activeQuests?: any[];
  completedQuests?: any[];
  worldSpecificDirective?: string;
  combatTelemetryDirective?: string;
  specialEventDirective?: string;
  knowledgeGateDirective?: string;
  earnedRomanceDirective?: string;
  plotMemories?: string[];
  /** Condensed events older than the recent-history window (lib/storySummary). */
  storySummary?: string;
  pinnedMemories?: string[];
  speakerKnownFacts?: string[];
  turnNumber: number;
  continueFromMessageText?: string | null;
  /**
   * Live progress hooks. When `onProse` is given, Pass 1 streams and `onProse`
   * receives the readable prose written so far (throttled). `onProseReset` fires
   * when a model fails mid-stream and the next model starts over.
   */
  onProse?: (proseSoFar: string) => void;
  onProseReset?: () => void;
  onPhase?: (phase: "prose" | "state") => void;
}): Promise<{
  responseData: any;
  creativeModelUsed: string;
  usage: any;
  parsedOoc: ParsedOocInput;
}> {
  const parsedOoc = parseOocInput(
    params.rawAction,
    params.persistentDirectorNotes
  );

  const playerName = (params.playerProfile?.name || "Wanderer").trim();
  const playerFirstName = playerName.split(/\s+/)[0] || playerName;

  const personaVoice = getPersonaVoiceProfile(
    params.playerProfile?.personality,
    params.playerProfile?.personalityTraits
  );
  const dominantTendencyLabel = getDominantTendencyLabel(
    params.playerProfile?.behavioralTendencies
  );
  const voiceFingerprint = extractPlayerVoiceStyleFromHistory(
    params.recentHistory,
    playerName,
    parsedOoc.inCharacterAction,
    params.isCustomAction
  );

  const proseStyleDirective = getNarrationProseDirective(
    params.narrationTone,
    params.narrativeDepth
  );

  const subtextBlock = buildAutonomousSceneSubtext({
    presentCompanions: params.presentCompanions,
    activeSpeakerName: params.activeSpeakerName,
    location: params.location,
    labyrinthState: params.playerProfile?.labyrinthState || null,
    turnNumber: params.turnNumber,
    speakerKnowsPlayerName: params.speakerKnowsPlayerName,
    speakerKnownFacts: params.speakerKnownFacts || [],
  });

  const speakerLock = buildActiveSpeakerPersonaLock(
    params.activeSpeakerName,
    params.speakerAffection,
    params.speakerKnowsPlayerName,
    playerName,
    params.playerProfile?.gender || "Male"
  );

  const directorBlock = parsedOoc.combinedDirectorNotes
    ? `\n================================================================================
[HIGH-PRIORITY OOC DIRECTOR STAGE NOTES — OBEY SEAMLESSLY WITHOUT BREAKING FOURTH WALL]
- ${parsedOoc.combinedDirectorNotes}
(Never mention "OOC" or "Director Notes" in the story prose—simply steer the scene, tone, and character choices to fulfill this direction naturally.)
================================================================================`
    : "";

  const pinnedMemList: string[] = Array.isArray(params.pinnedMemories)
    ? params.pinnedMemories.filter((m): m is string => typeof m === "string" && m.trim().length > 0)
    : Array.isArray(params.playerProfile?.pinnedMemories)
      ? params.playerProfile.pinnedMemories.filter((m: any): m is string => typeof m === "string" && m.trim().length > 0)
      : [];
  const plotMemList: string[] = Array.isArray(params.plotMemories)
    ? params.plotMemories.filter((m): m is string => typeof m === "string" && m.trim().length > 0).slice(-18)
    : [];

  const companionRelationshipLedgerLines = (params.presentCompanions || []).map((c: any) => {
    const cName = c?.name || "Companion";
    const cSentiment = c?.currentSentiment || c?.lastSentiment || null;
    const dynMems = Array.isArray(c?.dynamicCoreMemories)
      ? c.dynamicCoreMemories
          .slice(-4)
          .map((m: any) => (typeof m === "string" ? m : m?.title ? `${m.title}: ${m.summary || ""}` : ""))
          .filter(Boolean)
      : [];
    const parts = [
      `  * ${cName} (Favor: ${c?.affection ?? 15}%${c?.guardTier ? ` | Guard: ${c.guardTier}` : ""})`,
    ];
    if (cSentiment) {
      parts.push(`    - Latest Internal Sentiment Toward ${playerFirstName}: "${cSentiment}"`);
    }
    if (dynMems.length > 0) {
      parts.push(`    - Shared Core Memories with ${playerFirstName}: ${dynMems.join(" | ")}`);
    }
    return parts.join("\n");
  });

  const longTermMemoryLedgerBlock = `--- 4-TIER LONG-TERM CHRONICLE MEMORY, CALLBACK PROPS & RELATIONSHIP CONTINUITY ---
${
  pinnedMemList.length > 0
    ? `[TIER 1 — PINNED CORE CANON FACTS (PERMANENT & NON-NEGOTIABLE)]:\n${pinnedMemList
        .map((pm, idx) => `  ★ [Pinned Canon #${idx + 1}]: ${pm}`)
        .join("\n")}\n\n`
    : ""
}${
  companionRelationshipLedgerLines.length > 0
    ? `[TIER 2 — PRESENT HEROINE EMOTIONAL STATE & SHARED CORE MEMORIES]:\n${companionRelationshipLedgerLines.join("\n")}\n\n`
    : ""
}${storySummaryPromptBlock(params.storySummary)}[TIER 3 — EPISODIC STORY ARCHIVE & RUNNING CALLBACK LEDGER (PROPS, GAGS, NICKNAMES & PROMISES)]:
${
  plotMemList.length > 0
    ? plotMemList.map((m, idx) => `  [Chronicle Beat #${idx + 1}]: ${m}`).join("\n")
    : "  * Opening chapter — first mutual encounter in progress."
}
- CALLBACK & PROP CONTINUITY MANDATE: Characters and the narrator MUST remember earlier interactions, broken props, inside jokes, nicknames used, favors owed, and scheduled appointments from the ledger above (e.g., casually noting "glass number two" if an earlier glass was broken, or recalling a nickname ${playerFirstName} used). Never treat a turn as a blank slate!`;

  const conditionalWorldBlocks = [
    params.worldSpecificDirective,
    params.combatTelemetryDirective,
    params.specialEventDirective,
    params.knowledgeGateDirective,
    params.earnedRomanceDirective,
    longTermMemoryLedgerBlock,
  ]
    .filter((b) => Boolean(b && b.trim()))
    .join("\n\n");

  // =========================================================================
  // PASS 1 SYSTEM PROMPT: LEAN, PURE NOVELIST & CHARACTER ACTOR (ZERO JSON!)
  // =========================================================================
  // The prompt is split so that everything that stays the same from turn to turn
  // (story identity, prose style, grammar rules, output format) comes first.
  // Providers cache an identical prompt prefix, so this part is billed and
  // processed at a discount on later turns. Per-turn details follow it.
  const pass1StaticPrompt = `You are an elite interactive novelist and character actor running "${params.storyTitle}" (${params.settingName}).
Write with the effortless human immediacy, multi-stage dialogue cadence, "Armor vs. Undercurrent" psychological contrast, wry narrator wit, and grounded physical presence of top-tier OOC.ai roleplay fiction—NEVER like a stiff AI game-master summarizing a checklist.

${proseStyleDirective}

${UNIVERSAL_IMMERSION_AND_GRAMMAR_DIRECTIVE}

--- CRITICAL OUTPUT FORMAT (CLEAN NOVEL PROSE — DO NOT OUTPUT JSON OR SCRIPT SYMBOLS!) ---
- Output ONLY pure story prose and spoken dialogue in standard double quotes ("...").
- NEVER output JSON braces, markdown code fences, asterisks (*), chat icons (💬), pipe prefixes (Name｜), or corner brackets (「...」).
- Interleave 2 to 4 distinct spoken dialogue segments ("...") with somatic micro-reactions, physical business, and punchy staccato beats separated by clean double line breaks (\\n\\n).
- NEVER write spoken lines or unprompted decisions for ${playerFirstName} inside the world/NPC scene response!`;

  const pass1DynamicPrompt = `--- ACTIVE SCENE GROUNDING ---
- Location: ${params.location}${params.timeOfDay ? ` (${params.timeOfDay})` : ""}
- Protagonist: ${playerName} (${params.playerProfile?.gender || "Male"}, Age: ${params.playerProfile?.age || "22"}, Height: ${params.playerProfile?.height || "5'11\""}, ${params.playerProfile?.role || (params.storyId === "ash-and-velvet" ? "Attic Room Tenant" : "Tactician")}${params.storyId === "ash-and-velvet" ? "" : `, Lv.${params.playerProfile?.level || 1}`}, Personality: "${personaVoice.personaTitle}" — ${personaVoice.speechCadence}, Worldview: ${personaVoice.attitudeAndWorldview}, Emergent Playstyle: ${dominantTendencyLabel}${params.playerProfile?.personalityTraits?.length
      ? `, Vibe: ${params.playerProfile.personalityTraits.join(", ")}`
      : ""
    })
${params.pendingObjectives.length > 0
      ? `- Active Thread: ${params.pendingObjectives.slice(0, 2).join(" | ")}`
      : ""
    }

${voiceFingerprint.promptDirectiveBlock}

${subtextBlock}

${conditionalWorldBlocks}

${speakerLock}
${directorBlock}

(Reminder: follow the CRITICAL OUTPUT FORMAT above — plain prose and quoted dialogue only, nothing spoken or decided for ${playerFirstName}.)`;

  const cleanHistory = buildCleanConversationHistory(
    params.recentHistory,
    playerName,
    24
  );

  const continueSeed =
    typeof params.continueFromMessageText === "string" && params.continueFromMessageText.trim().length > 0
      ? params.continueFromMessageText.trim()
      : null;

  const pass1UserPrompt = continueSeed
    ? `CONTINUE THIS UNFINISHED SCENE PASSAGE SEAMLESSLY FROM ITS EXACT STOPPING POINT.

PASSAGE WRITTEN SO FAR (ending where generation stopped):
"""
${continueSeed.slice(-2200)}
"""

CONTINUATION MANDATE:
- Pick up IMMEDIATELY at the next beat, breath, or character reaction right after the final line above.
- Do NOT repeat, paraphrase, or re-describe anything already written above.
- If other present characters have not yet reacted or spoken, bring them into the moment now with their authentic voices, physical beats, and subtext.
- Keep ${playerFirstName} free of protagonist puppeteering (do not write spoken dialogue for ${playerFirstName}).
- Output ONLY pure continuation prose (no headers like "=== SCENE RESPONSE ===", no JSON, no meta commentary).`
    : params.isCustomAction
    ? `${playerFirstName}'s action / dialogue:\n${parsedOoc.inCharacterAction}\n\nWrite the immediate, lived-in scene consequence and character reaction directly in plain prose (no headers, no JSON, no protagonist puppeteering).`
    : `${playerFirstName} commits to this choice vector: "${parsedOoc.inCharacterAction}"

Output your plain-text response in EXACTLY two sections separated by "=== SCENE RESPONSE ===":
=== PROTAGONIST BEAT ===
(1 to 2 crisp paragraphs in past tense depicting ${playerFirstName} physically executing that move and speaking a natural, conversational in-character line in double quotes—match ${playerFirstName}'s live speaking style with normal contractions and casual human rhythm, NEVER stiff or overly proper phrasing, and strip any bracket tags.)

=== SCENE RESPONSE ===
(The vivid world & character reaction to ${playerFirstName}'s move—elastic pacing, real subtext, natural human dialogue in double quotes, zero JSON or choice lists.)`;

  // The system message is built per model inside the loop below (see buildCacheableSystemMessage).
  const pass1ConversationMessages: { role: "system" | "user" | "assistant"; content: string }[] = [
    ...cleanHistory,
    { role: "user", content: pass1UserPrompt },
  ];

  const isIntimateTurnPrePass1 = isIntimateSceneContext({
    actionText: parsedOoc.inCharacterAction,
    recentHistory: params.recentHistory,
    presentCompanions: params.presentCompanions,
    storyId: params.storyId,
    location: params.location,
  });

  const creativeChain = resolveCreativeModelChain(
    params.requestedModelId,
    isIntimateTurnPrePass1
  );
  const headers: Record<string, string> = {
    Authorization: `Bearer ${params.apiKey}`,
    "Content-Type": "application/json",
    "HTTP-Referer": "https://astra-chronicles.local",
    "X-Title": "Astra Chronicles",
  };

  let rawCreativeText = "";
  let creativeModelUsed = creativeChain[0];
  let combinedUsage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
  let lastPass1Err: Error | null = null;

  const streaming = typeof params.onProse === "function";
  params.onPhase?.("prose");

  for (let i = 0; i < creativeChain.length; i++) {
    const candidateModel = creativeChain[i];
    const isAnthropic =
      candidateModel.startsWith("anthropic/") || candidateModel.includes("claude");
    const requestBody = {
      model: candidateModel,
      messages: [
        buildCacheableSystemMessage(candidateModel, pass1StaticPrompt, pass1DynamicPrompt),
        ...pass1ConversationMessages,
      ],
      user: params.userKey,
      temperature: Math.max(0.55, Math.min(1.05, params.temperature)),
      max_tokens: Math.max(512, Math.min(6144, params.maxTokens)),
      ...(isAnthropic ? {} : { repetition_penalty: params.repetitionPenalty }),
      provider: { allow_fallbacks: true, sort: "throughput" },
    };
    // Throttled so a long turn sends ~10 updates a second, not one per token.
    const proseThrottle = streaming
      ? throttleLatest((raw: string) => params.onProse!(cleanStreamingProse(raw)), 100)
      : null;
    let emittedProse = false;
    const resetIfEmitted = () => {
      proseThrottle?.cancel();
      if (emittedProse) params.onProseReset?.();
      emittedProse = false;
    };

    try {
      let text: string;
      let finishReason: string;
      let usage: any;

      if (streaming) {
        // Streaming: generous total time (the player is watching text appear),
        // but a model that never starts or stalls is dropped quickly.
        const result = await streamChatCompletion(
          "https://openrouter.ai/api/v1/chat/completions",
          headers,
          requestBody,
          i === 0
            ? { firstTokenMs: 25000, idleMs: 15000, totalMs: 60000 }
            : { firstTokenMs: 15000, idleMs: 12000, totalMs: 35000 },
          (raw) => {
            emittedProse = true;
            proseThrottle!.call(raw);
          }
        );
        if (!result.ok) {
          const { detail, isAccountAuthError } = extractOpenRouterErrorInfo(
            result.status,
            result.errorBody
          );
          if (isAccountAuthError) {
            lastPass1Err = new Error(`OpenRouter API (${result.status}): ${detail}`);
            break;
          }
          lastPass1Err = new Error(`Pass 1 (${candidateModel}) HTTP ${result.status}: ${detail}`);
          continue;
        }
        proseThrottle!.flush();
        text = result.text.trim();
        finishReason = result.finishReason;
        usage = result.usage;
      } else {
        const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers,
          signal: AbortSignal.timeout(i === 0 ? 42000 : 25000),
          body: JSON.stringify(requestBody),
        });

        if (!res.ok) {
          const errBody = await res.text();
          const { detail, isAccountAuthError } = extractOpenRouterErrorInfo(
            res.status,
            errBody
          );
          if (isAccountAuthError) {
            lastPass1Err = new Error(`OpenRouter API (${res.status}): ${detail}`);
            break;
          }
          lastPass1Err = new Error(
            `Pass 1 (${candidateModel}) HTTP ${res.status}: ${detail}`
          );
          continue;
        }

        const data = await res.json();
        text = String(data?.choices?.[0]?.message?.content || "").trim();
        finishReason = String(data?.choices?.[0]?.finish_reason || "").toLowerCase();
        usage = data?.usage;
      }

      if (text.length < 40) {
        resetIfEmitted();
        lastPass1Err = new Error(`Pass 1 (${candidateModel}) returned stub text (${text.length} chars)`);
        continue;
      }
      // If the model stopped mid-sentence due to length limit, trim cleanly to the last complete sentence/quote
      if (finishReason === "length" && !/[.!?…"”']$/.test(text)) {
        const lastSentenceEnd = Math.max(
          text.lastIndexOf('."'),
          text.lastIndexOf('!"'),
          text.lastIndexOf('?"'),
          text.lastIndexOf(". "),
          text.lastIndexOf("! "),
          text.lastIndexOf("? "),
          text.lastIndexOf(".\n"),
          text.lastIndexOf('"\n')
        );
        if (lastSentenceEnd > text.length * 0.6) {
          text = text.slice(0, lastSentenceEnd + (text[lastSentenceEnd + 1] === '"' ? 2 : 1)).trim();
        }
      }

      rawCreativeText = text;
      creativeModelUsed = candidateModel;
      if (usage) {
        combinedUsage.prompt_tokens += usage.prompt_tokens || 0;
        combinedUsage.completion_tokens += usage.completion_tokens || 0;
        combinedUsage.total_tokens += usage.total_tokens || 0;
        console.info(
          `[turn] pass1 ${candidateModel}: prompt ${usage.prompt_tokens ?? "?"} tokens, ${cachedPromptTokens(usage)} from cache`
        );
      }
      break;
    } catch (err: any) {
      resetIfEmitted();
      lastPass1Err = err;
    }
  }

  if (!rawCreativeText) {
    throw lastPass1Err || new Error("OOC Pass 1 creative prose models failed.");
  }

  // Split Pass 1 output into player_execution (if preset choice) and narrative_text
  let extractedPlayerExecution: string | null = null;
  let extractedNarrativeProse = rawCreativeText;

  if (continueSeed) {
    extractedPlayerExecution = null;
    extractedNarrativeProse = rawCreativeText
      .replace(/===\s*(?:PROTAGONIST BEAT|SCENE RESPONSE)\s*===/gi, "")
      .trim();
  } else if (rawCreativeText.includes("=== SCENE RESPONSE ===")) {
    const parts = rawCreativeText.split(/===\s*SCENE RESPONSE\s*===/i);
    const beatPart = (parts[0] || "")
      .replace(/===\s*PROTAGONIST BEAT\s*===/gi, "")
      .trim();
    const scenePart = (parts[1] || "").trim();
    if (beatPart.length >= 20) {
      extractedPlayerExecution = beatPart;
    }
    if (scenePart.length >= 25) {
      extractedNarrativeProse = scenePart;
    }
  } else {
    extractedNarrativeProse = rawCreativeText
      .replace(/===\s*PROTAGONIST BEAT\s*===/gi, "")
      .trim();
  }

  const combinedProseForPass2 = continueSeed
    ? `${continueSeed}\n\n${extractedNarrativeProse}`
    : extractedNarrativeProse;

  // =========================================================================
  // PASS 2: DETERMINISTIC STATE & CHOICE EXTRACTOR (AUTO-UNCENSORED IN INTIMATE SCENES)
  // =========================================================================
  const isStarfall = isWorld({ id: params.storyId }, "starfall-labyrinth");
  const isAshVelvet = isWorld({ id: params.storyId }, "ash-and-velvet");
  const isIntimateTurnPass2 =
    isIntimateTurnPrePass1 ||
    // The action, history and companion signals were already checked before Pass 1;
    // here only the newly written prose is added, with the stricter prose test.
    proseShowsIntimateScene(extractedNarrativeProse);
  const presentNamesList = params.presentCompanions.map((c) => c.name);
  const fullCastNamesList =
    Array.isArray(params.allCastNames) && params.allCastNames.length > 0
      ? params.allCastNames
      : presentNamesList;
  const allKnownCompanionNames =
    fullCastNamesList.length > 0 ? fullCastNamesList.join(", ") : "None (Solo)";
  const starfallPass2Telemetry =
    isStarfall && params.combatTelemetryDirective
      ? `\nLIVE STARFALL COMBAT / WAVE STATE (ALIGN CHOICES & LOCATION TO THIS):\n${params.combatTelemetryDirective.slice(0, 1200)}`
      : "";

  const [tag1, tag2, tag3] =
    isAshVelvet || isIntimateTurnPass2
      ? ["Flame", "Dom", "Heart"]
      : personaVoice.preferredTagPrefixes;
  const recentPlayerHistorySnippet = `\n\n${voiceFingerprint.promptDirectiveBlock}`;
  const intimateChoicesMandate = isIntimateTurnPass2
    ? `\n   - UNCENSORED INTIMATE SCENE CHOICE MANDATE (CRITICAL): The scene is currently in a heated, sensual, or intimate encounter. You MUST author 4 uncensored, physically immediate, and emotionally/sensually charged choices that match the exact level of intimacy in SCENE PROSE:
     * Choice 1 ("[Flame]: ..."): Escalate the physical intimacy, touch, kissing, undressing, or sensual teasing directly in the moment.
     * Choice 2 ("[Dom]: ..."): Take firm, commanding control of the physical dynamic (e.g., pinning her, gripping her chin/waist/ankle, giving a bold order, or leaning into her kinks).
     * Choice 3 ("[Heart]: ..."): Combine close physical contact with warm, intimate praise, eye contact, or emotional intensity.
     * Choice 4 ("[Bold]: ..." or "[Tease]: ..."): A provocative tease, position shift, or de-escalation/transition option if the player wants to pace the encounter.
     NEVER censor, fade to black, lecture, or sanitize the choices into bland small talk during an intimate scene!`
    : "";

  const activeQuestsList = Array.isArray(params.activeQuests) ? params.activeQuests : [];
  const completedQuestsList = Array.isArray(params.completedQuests) ? params.completedQuests : [];
  const activeQuestsPass2Block =
    activeQuestsList.length > 0
      ? activeQuestsList
          .map(
            (q: any) =>
              `  * Quest ID: "${q.id}" | [${q.difficulty || "E"}-Rank ${q.type || "scenario"}] "${q.title}"\n    Objectives:\n${(q.objectives || [])
                .map(
                  (o: any, idx: number) =>
                    `      - [Index ${idx}]: "${o?.text || ""}" -> STATUS: ${o?.completed ? "COMPLETED" : "PENDING"}`
                )
                .join("\n")}`
          )
          .join("\n\n")
      : "  * NONE CURRENTLY ACTIVE — If appropriate for this scene, assign a grounded new scenario in system_updates.new_quest (2–3 clear objectives).";
  const completedQuestsPass2Block =
    completedQuestsList.length > 0
      ? completedQuestsList
          .slice(0, 6)
          .map((q: any) => `  * "${q.title}"`)
          .join("\n")
      : "  * None completed yet.";

  const pass2SystemPrompt = `You are a deterministic ${
    isAshVelvet ? "Adult Visual Novel Drama State & Choice Extractor" : "RPG State & Choice Extractor"
  }. Read the newly authored scene turn and output ONLY a valid JSON object tracking speaker, expressions, relationship shifts, ${
    isAshVelvet ? "house/wardrobe updates, goal progress" : "quest objective progress"
  }, location, and 4 sharp, natural in-character next choices for ${playerFirstName}.

PROTAGONIST VOICE & CONVERSATIONAL CHOICE MANDATE:
- Persona & Traits: "${personaVoice.personaTitle}" [${personaVoice.traitsList.join(", ")}]
- Vocal Cadence: ${personaVoice.speechCadence}
- Decision Worldview & Attitude: ${personaVoice.attitudeAndWorldview}
- Emergent Playstyle Tendencies (from prior choices): ${dominantTendencyLabel}
- Physical Stature: Gender ${params.playerProfile?.gender || "Male"}, Age ${params.playerProfile?.age || "22"}, Height ${params.playerProfile?.height || "5'11\""}
- Conversational Style Examples: ${personaVoice.exampleSpokenLines.join(" | ")}
- The player's recent voice and the active/completed scenario lists for THIS turn are given in the user message.

RULES:
1. "speaker": Must be the primary companion speaking in SCENE PROSE (exact canonical full name from FULL CAST ROSTER: [${allKnownCompanionNames}]), or "Narrator" if nobody else spoke. NEVER set "speaker" to "${playerName}".
1b. "state_updates.present_companions": CRITICAL — Output the exact canonical full names (from [${allKnownCompanionNames}]) of EVERY cast member who is PHYSICALLY PRESENT in the same room/scene at the END of SCENE PROSE!
    - INCLUDE cast members who were already present AND any cast members who walked in or were already in the room ${playerFirstName} just entered (e.g., multiple heroines in the kitchen/living room).
    - REMOVE any cast member who physically walked out or left the room during SCENE PROSE.
    - Do NOT include cast members who are merely mentioned in conversation or in another room.
    - Output [] ONLY if ${playerFirstName} is genuinely physically alone in the room at the end of SCENE PROSE.
2. "expression_key": One of "neutral" | "intrigued" | "flustered" | "smug" | "combat_ready" | "hurt" matching the speaker's closing mood.
3. "affection_delta": Integer from ${
    isAshVelvet
      ? "-4 to +3 (0 for routine small talk, +1 to +2 when earned by genuine warmth/chemistry, +3 only on major emotional breakthroughs, negative on boundary oversteps or cold friction). Also populate lust_delta (-2..+3), sensitivity_delta (0..+3), submission_delta (-2..+3), trust_delta (-4..+3), jealousy_delta (-1..+3), vice_delta (-5..+10), composure_delta (-8..+8), cash_delta (integer USD earned/spent, 0 if none), and wardrobe_key (ONLY if the speaker visibly changed clothes/undressed in SCENE PROSE, else null)."
      : "-5 to +4 (0 for routine tactical chat, +1 to +3 only when genuinely earned by cleverness, protection, or emotional resonance, negative if reckless/cold)."
  }
4. "suggested_choices": Array of EXACTLY 4 distinct choices formatted strictly as: "[Tag]: 'Natural conversational spoken line' + physical action" (14–28 words total):
   - Choice 1: "[${tag1}]: ..." (push the immediate objective, fight, or deal forward)
   - Choice 2: "[${tag2}]: ..." or "[Banter/Deepen]: ..." (linger to probe subtext, tease, or share a real human moment with the speaker)
   - Choice 3: "[${tag3}]: ..." (bold physical, environmental, wager, or signature skill play)
   - Choice 4: "[Move/Transition]: ..." (lead toward a new room, floor, or area when ready)
   - PERSONALITY & PLAYSTYLE ALIGNMENT RULE: Shape BOTH the tactical/interpersonal decision AND the spoken quote ('...') of all 4 options around ${playerFirstName}'s chosen "${personaVoice.personaTitle}" worldview, custom traits ([${personaVoice.traitsList.join(", ")}]), and emergent playstyle (${dominantTendencyLabel}).${intimateChoicesMandate}${
     !params.speakerKnowsPlayerName && presentNamesList.length > 0
       ? `\n   - FIRST-MEETING SELF-INTRODUCTION RULE (CRITICAL): Because ${params.activeSpeakerName || presentNamesList[0]} does NOT yet know ${playerFirstName}'s name, Choice 1 and Choice 2 MUST include ${playerFirstName} naturally introducing himself by name ('I'm ${playerFirstName}...') and sharing a brief introductory detail as part of his spoken response!`
       : ""
   }
   - CONVERSATIONAL VOICE RULE (CRITICAL): Tune the vocabulary, contractions, casualness, slang, bluntness, or teasing of every single-quoted line ('...') to match how ${playerFirstName} actually talks in PLAYER ACTION / PROTAGONIST EXECUTION and the Live Player Speaking Style samples above! Use natural contractions ('I'm', 'don't', 'you're', 'let's') and everyday human rhythm. NEVER write stiff, overly proper, courtroom, or robotic RPG dialogue in choices (e.g., BANNED: 'State your terms plainly', 'I shall comply', 'Allow me to inquire', 'Let us proceed'). Do NOT escape apostrophes with \\' inside JSON strings.
5. "system_updates.quest_updates": Evaluate PLAYER ACTION, PROTAGONIST EXECUTION, and SCENE PROSE against EVERY PENDING objective in ACTIVE SCENARIOS above (including social/romance milestone objectives, wagers, investigations, location arrivals, or combat). Be generous when the player's action reasonably fulfills the spirit of an objective!
   - When one or more PENDING objectives are fulfilled on an active quest, push an object to "system_updates.quest_updates": { "quest_id": "<exact Quest ID>", "status": "active" | "completed" | "failed", "completed_objective_indices": [0], "progress_note": "Short 1-sentence system log" }.
   - Set "status": "completed" ONLY if ALL objectives on that quest (previously COMPLETED + newly completed) are now fulfilled; otherwise keep "status": "active".
6. "state_updates.knowledge_unlocked": Output { "knowsName": boolean, "knowsClass": boolean, "knowsOrigin": boolean, "learned_fact": string | null }:
   - Set "knowsName": true ONLY if ${playerFirstName} introduced or stated their name in dialogue/action this turn.
   - Set "knowsClass": true ONLY if ${playerFirstName} stated or visibly demonstrated their class/conduit ("${params.playerProfile?.role || "Adventurer"}") this turn.
   - Set "knowsOrigin": true ONLY if ${playerFirstName} disclosed their Regressor / System / Ex-Ranker origin this turn.
   - Set "learned_fact": a concise 1-sentence personal fact if ${params.activeSpeakerName || "the companion"} learned something genuinely new about ${playerFirstName} this turn (background, promise, taste, specialty, or goal), else null.
7. "state_updates.new_plot_memory": Populate with a concise 1-sentence canon summary or callback anchor whenever a notable character beat, prop incident (e.g., breaking a glass, spilling a drink), nickname/tease used, promise, wager, appointment time/place, or plot progression occurs this turn, else null.
${isStarfall
      ? `8. "starfall_updates": Include { "floor_cleared": boolean (true ONLY if all waves on the floor are cleared and the Transfer Ring is active—never true while Wave Y+1 remains), "hero_casualties": [], "star_shards_earned": 0, "master_trust_delta": number (-5..+5), "master_command": string | null }.
9. Align "suggested_choices" and "state_updates.current_location" strictly with the locked enemy pack, wave number, or Transfer Ring telemetry below—never invent off-list monster names!${starfallPass2Telemetry}`
      : ""
    }

JSON SCHEMA:
{
  "speaker": "string",
  "expression_key": "neutral",
  "suggested_choices": ["string", "string", "string", "string"],
  "state_updates": {
    "current_location": "${params.location}",
    "present_companions": ${JSON.stringify(presentNamesList)},
    "affected_companion": ${presentNamesList[0] ? `"${presentNamesList[0]}"` : "null"},
    "affection_delta": 0,
    "companion_sentiment": "short 1-sentence internal thought of the speaker",
    "new_plot_memory": null,
    "completed_objectives": [],
    "knowledge_unlocked": {
      "knowsName": false,
      "knowsClass": false,
      "knowsOrigin": false,
      "learned_fact": null
    }${isAshVelvet
      ? `,
    "wardrobe_key": null,
    "lust_delta": 0,
    "sensitivity_delta": 0,
    "submission_delta": 0,
    "trust_delta": 0,
    "jealousy_delta": 0,
    "vice_delta": 0,
    "composure_delta": 0,
    "cash_delta": 0`
      : ""
    }
  }${isAshVelvet
      ? `,
  "system_updates": {
    "system_announcement": null,
    "quest_updates": [],
    "new_quest": null
  }`
      : `,
  "player_progression": {
    "exp_gained": 0,
    "exp_reason": null,
    "hp_change": 0,
    "mp_change": 0,
    "vitals_reason": null,
    "items_dropped": null
  },
  "system_updates": {
    "plausibility_score": 92,
    "system_announcement": null,
    "quest_updates": [],
    "new_quest": null
  }`
    }${isStarfall
      ? `,
  "starfall_updates": {
    "floor_cleared": false,
    "hero_casualties": [],
    "star_shards_earned": 0,
    "master_trust_delta": 0,
    "master_command": null
  }`
      : ""
    }
}`;

  // Per-turn context lives here, not in the system prompt, so the system prompt
  // stays identical between turns and providers can reuse its cached prefix.
  const pass2UserContent = `PLAYER'S RECENT VOICE (match it in the 4 choices):${recentPlayerHistorySnippet}

ACTIVE SCENARIOS & OBJECTIVE INDICES:
${activeQuestsPass2Block}

ALREADY COMPLETED SCENARIOS (DO NOT RE-ASSIGN):
${completedQuestsPass2Block}

CURRENT LOCATION: ${params.location}
PLAYER ACTION: ${continueSeed ? "(Continue unfinished response)" : parsedOoc.inCharacterAction}
${extractedPlayerExecution ? `PROTAGONIST EXECUTION:\n${extractedPlayerExecution}\n\n` : ""}SCENE PROSE:\n${combinedProseForPass2}`;

  let extractedMeta: any = null;
  const pass2Chain = resolveChoiceModelChain(
    params.requestedModelId,
    isIntimateTurnPass2
  );
  let stateModelUsed = pass2Chain[0] || "deepseek/deepseek-v3.2";
  params.onPhase?.("state");

  for (let p2Idx = 0; p2Idx < pass2Chain.length; p2Idx++) {
    const candidateStateModel = pass2Chain[p2Idx];
    const useNativeJsonFormat =
      candidateStateModel.startsWith("google/") ||
      candidateStateModel.includes("gemini") ||
      candidateStateModel.startsWith("openai/");
    try {
      const pass2Res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers,
        signal: AbortSignal.timeout(p2Idx === 0 ? 18000 : 14000),
        body: JSON.stringify({
          model: candidateStateModel,
          messages: [
            { role: "system", content: pass2SystemPrompt },
            { role: "user", content: pass2UserContent },
          ],
          user: params.userKey,
          temperature: isIntimateTurnPass2 ? 0.55 : 0.25,
          max_tokens: 950,
          ...(useNativeJsonFormat ? { response_format: { type: "json_object" } } : {}),
          provider: { allow_fallbacks: true, sort: "throughput" },
          usage: { include: true },
        }),
      });

      if (!pass2Res.ok) {
        const errBody = await pass2Res.text().catch(() => "");
        console.warn(
          `OOC Pass 2 extractor on ${candidateStateModel} returned HTTP ${pass2Res.status}, trying next model: ${
            extractOpenRouterErrorInfo(pass2Res.status, errBody).detail
          }`
        );
        continue;
      }

      const p2Json = await pass2Res.json();
      if (p2Json?.usage) {
        combinedUsage.prompt_tokens += p2Json.usage.prompt_tokens || 0;
        combinedUsage.completion_tokens += p2Json.usage.completion_tokens || 0;
        combinedUsage.total_tokens += p2Json.usage.total_tokens || 0;
        console.info(
          `[turn] pass2 ${candidateStateModel}: prompt ${p2Json.usage.prompt_tokens ?? "?"} tokens, ${cachedPromptTokens(p2Json.usage)} from cache`
        );
      }
      const p2Content = String(p2Json?.choices?.[0]?.message?.content || "");
      const candidateMeta = parseModelJsonLenient(p2Content, params.activeSpeakerName);
      if (
        candidateMeta &&
        typeof candidateMeta === "object" &&
        Array.isArray(candidateMeta.suggested_choices) &&
        candidateMeta.suggested_choices.length >= 2
      ) {
        extractedMeta = candidateMeta;
        stateModelUsed = candidateStateModel;
        break;
      }
    } catch (p2Err: any) {
      console.warn(
        `OOC Pass 2 extractor on ${candidateStateModel} failed, trying next model:`,
        p2Err?.message
      );
    }
  }

  const safeMeta =
    extractedMeta && typeof extractedMeta === "object" && !Array.isArray(extractedMeta)
      ? extractedMeta
      : {};

  const rawCompletedObjectives = Array.isArray(safeMeta.state_updates?.completed_objectives)
    ? safeMeta.state_updates.completed_objectives
    : [];

  let resolvedQuestUpdates: any[] = Array.isArray(safeMeta.system_updates?.quest_updates)
    ? [...safeMeta.system_updates.quest_updates]
    : [];

  if (resolvedQuestUpdates.length === 0 && rawCompletedObjectives.length > 0 && activeQuestsList.length > 0) {
    for (const q of activeQuestsList) {
      const qObjs: any[] = Array.isArray(q?.objectives) ? q.objectives : [];
      const matchedIndices = new Set<number>();

      for (const rawItem of rawCompletedObjectives) {
        if (typeof rawItem === "number" || /^\d+$/.test(String(rawItem ?? "").trim())) {
          const idxNum = Number(rawItem);
          if (activeQuestsList.length === 1 && idxNum >= 0 && idxNum < qObjs.length && !qObjs[idxNum]?.completed) {
            matchedIndices.add(idxNum);
          }
          continue;
        }

        const needle = String(rawItem || "").toLowerCase().trim();
        if (needle.length < 4) continue;
        const needleWords = needle.split(/[^a-z0-9]+/).filter((w) => w.length >= 4);

        qObjs.forEach((obj: any, idx: number) => {
          if (obj?.completed) return;
          const haystack = String(obj?.text || "").toLowerCase().trim();
          if (!haystack) return;
          if (haystack.includes(needle) || needle.includes(haystack)) {
            matchedIndices.add(idx);
            return;
          }
          if (needleWords.length >= 2) {
            const hayWords = new Set(haystack.split(/[^a-z0-9]+/).filter((w) => w.length >= 4));
            const sharedCount = needleWords.filter((w) => hayWords.has(w)).length;
            if (sharedCount >= Math.min(2, needleWords.length)) {
              matchedIndices.add(idx);
            }
          }
        });
      }

      if (matchedIndices.size > 0) {
        const idxArr = Array.from(matchedIndices).sort((a, b) => a - b);
        const allDone =
          qObjs.length > 0 &&
          qObjs.every((o: any, idx: number) => Boolean(o?.completed) || matchedIndices.has(idx));
        resolvedQuestUpdates.push({
          quest_id: q.id,
          status: allDone ? "completed" : "active",
          completed_objective_indices: idxArr,
          progress_note: "Objective progress verified.",
        });
      }
    }
  }

  const resolvedAffectionDelta = Number(safeMeta.state_updates?.affection_delta || 0);
  const resolvedPlotMemory: string | null =
    typeof safeMeta.state_updates?.new_plot_memory === "string" &&
    safeMeta.state_updates.new_plot_memory.trim()
      ? safeMeta.state_updates.new_plot_memory.trim()
      : typeof safeMeta.new_memory_unlocked === "string" &&
        safeMeta.new_memory_unlocked.trim()
      ? safeMeta.new_memory_unlocked.trim()
      : null;

  const resolvedCoreMemory =
    safeMeta.state_updates?.core_memory_unlocked ||
    (resolvedPlotMemory && resolvedAffectionDelta >= 2
      ? {
          id: `mem_${Date.now()}`,
          title: "Shared Breakthrough",
          summary: resolvedPlotMemory,
        }
      : null);

  const reconciledPresentCompanions = detectPresentCompanionsFromProse({
    prose: combinedProseForPass2,
    speaker: safeMeta.speaker,
    rawPresentList: Array.isArray(safeMeta.state_updates?.present_companions)
      ? safeMeta.state_updates.present_companions
      : presentNamesList,
    previouslyPresentNames: presentNamesList,
    scheduledInRoomNames: params.scheduledInRoomNames || [],
    castNames: fullCastNamesList,
  });
  const canonicalSpeaker =
    matchCanonicalCompanionName(safeMeta.speaker, fullCastNamesList) ||
    (reconciledPresentCompanions.length > 0 &&
    (!safeMeta.speaker ||
      safeMeta.speaker.toLowerCase() === "narrator" ||
      safeMeta.speaker.toLowerCase() === playerName.toLowerCase())
      ? reconciledPresentCompanions[0]
      : safeMeta.speaker || params.activeSpeakerName || "Narrator");

  const mergedResponseData = {
    speaker: canonicalSpeaker,
    expression_key: safeMeta.expression_key || "neutral",
    player_execution: extractedPlayerExecution,
    narrative_text: extractedNarrativeProse,
    narrative: extractedNarrativeProse,
    new_memory_unlocked: resolvedPlotMemory,
    suggested_choices: Array.isArray(safeMeta.suggested_choices)
      ? safeMeta.suggested_choices
      : [],
    state_updates: {
      current_location:
        safeMeta.state_updates?.current_location || params.location,
      present_companions: reconciledPresentCompanions,
      affected_companion:
        matchCanonicalCompanionName(safeMeta.state_updates?.affected_companion, fullCastNamesList) ??
        (reconciledPresentCompanions[0] || null),
      affection_delta: resolvedAffectionDelta,
      companion_sentiment: safeMeta.state_updates?.companion_sentiment || null,
      new_plot_memory: resolvedPlotMemory,
      core_memory_unlocked: resolvedCoreMemory,
      completed_objectives: rawCompletedObjectives,
      knowledge_unlocked: safeMeta.state_updates?.knowledge_unlocked || null,
      ...(isAshVelvet
        ? {
            wardrobe_key: safeMeta.state_updates?.wardrobe_key || null,
            lust_delta: Number(safeMeta.state_updates?.lust_delta || 0),
            sensitivity_delta: Number(safeMeta.state_updates?.sensitivity_delta || 0),
            submission_delta: Number(safeMeta.state_updates?.submission_delta || 0),
            trust_delta: Number(safeMeta.state_updates?.trust_delta || 0),
            jealousy_delta: Number(safeMeta.state_updates?.jealousy_delta || 0),
            vice_delta: Number(safeMeta.state_updates?.vice_delta || 0),
            composure_delta: Number(safeMeta.state_updates?.composure_delta || 0),
            cash_delta: Number(safeMeta.state_updates?.cash_delta || 0),
          }
        : {}),
    },
    player_progression: isAshVelvet
      ? {
          exp_gained: 0,
          exp_reason: null,
          hp_change: 0,
          mp_change: 0,
          vitals_reason: null,
          items_dropped: null,
        }
      : safeMeta.player_progression || {
          exp_gained: 0,
          exp_reason: null,
          hp_change: 0,
          mp_change: 0,
          vitals_reason: null,
          items_dropped: null,
        },
    system_updates: {
      ...(safeMeta.system_updates || {
        plausibility_score: 92,
        system_announcement: null,
        new_quest: null,
      }),
      quest_updates: resolvedQuestUpdates,
    },
    ...(isStarfall && safeMeta.starfall_updates
      ? { starfall_updates: safeMeta.starfall_updates }
      : {}),
    _oocEngine: {
      twoPass: true,
      creativeModel: creativeModelUsed,
      stateModel: stateModelUsed,
      intimateUncensoredRouting: isIntimateTurnPass2,
      directorNotesApplied: Boolean(parsedOoc.combinedDirectorNotes),
    },
  };

  return {
    responseData: mergedResponseData,
    creativeModelUsed,
    usage: combinedUsage,
    parsedOoc,
  };
}
