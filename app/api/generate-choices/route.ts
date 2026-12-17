import { NextResponse } from "next/server";
import { rateLimit } from "@/lib/rateLimit";
import { validateUserKey, recordUserTurn } from "@/lib/userAccess";
import { getChoicesStyleDirective, getNarrationProseDirective } from "@/lib/narrationStyles";
import { sanitizeVisualNovelProse, ensureChoiceIntentTag, sanitizeAndFilterChoices } from "@/lib/proseSanitizer";
import {
  buildDynamicChoiceDirective,
  buildPersonalityFallbackChoices,
  extractPlayerVoiceStyleFromHistory,
  getPersonaVoiceProfile,
  buildProtagonistOriginAndIdentityDirective,
} from "@/lib/personalityArchitect";
import { buildAntiRepetitionDirective } from "@/lib/repetitionGuard";
import { parseModelJsonLenient } from "@/lib/jsonSalvage";
import {
  isIntimateSceneContext,
  resolveChoiceModelChain,
} from "@/lib/oocNarrativeEngine";

export const runtime = "nodejs";
export const maxDuration = 60;

const FALLBACK_MODELS = [
  "google/gemini-3.5-flash-lite",
  "deepseek/deepseek-v3.2",
  "thedrummer/cydonia-24b-v4.1",
  "sao10k/l3-lunaris-8b",
];

function shouldUseJsonObjectFormat(model: string): boolean {
  const m = (model || "").toLowerCase();
  return m.startsWith("google/") || m.includes("gemini") || m.startsWith("openai/");
}

export async function POST(req: Request) {
  const limited = rateLimit(req, "helper", req.headers.get("x-user-key"));
  if (limited) return limited;
  try {
    const headerKey = req.headers.get("x-user-key");
    const body = await req.json();

    const {
      storyContext,
      gameState: rawGameState,
      playerProfile,
      partyMembers = [],
      memories = [],
      recentHistory = [],
      systemState,
      userAccessKey,
      narrationStyle,
      modelId,
      rerollFocus,
      storyTitle: topLevelStoryTitle,
      location: topLevelLocation,
      mood: topLevelMood,
      speaker: topLevelSpeaker,
      dialogue: topLevelDialogue,
    } = body;

    const gameState = rawGameState || {
      location: topLevelLocation || "Starting Point",
      mood: topLevelMood || "Charged",
      speaker: topLevelSpeaker || "Narrator",
      dialogue: topLevelDialogue || "",
    };

    const accessKey = headerKey || userAccessKey;
    const authCheck = validateUserKey(accessKey);
    if (!authCheck.valid) {
      return NextResponse.json(
        {
          error: authCheck.error || "Access denied. Valid access key required.",
          userStats: authCheck.user
        },
        { status: authCheck.user?.remainingTurns === 0 ? 403 : 401 }
      );
    }
    const activeUser = authCheck.user!;

    // Track physical presence of companions in the active scene
    const physicallyPresentCompanions = (partyMembers || []).filter((c: any) => Boolean(c.isPresent));
    const hasTopLevelSpeaker = Boolean(gameState?.speaker && gameState.speaker !== "Narrator");
    const isProtagonistAlone = physicallyPresentCompanions.length === 0 && !hasTopLevelSpeaker;
    const presentHeroineNames =
      physicallyPresentCompanions.length > 0
        ? physicallyPresentCompanions.map((c: any) => c.name)
        : hasTopLevelSpeaker
          ? [gameState.speaker]
          : [];

    let sanitizedSpeaker = gameState?.speaker || "Narrator";
    if (playerProfile?.name && sanitizedSpeaker.trim().toLowerCase() === playerProfile.name.trim().toLowerCase()) {
      sanitizedSpeaker = isProtagonistAlone ? "Narrator" : (presentHeroineNames[0] || "Narrator");
    }

    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
      // Graceful personality-aware fallback if API key is unconfigured
      return NextResponse.json({
        choices: buildPersonalityFallbackChoices({
          personality: playerProfile?.personality,
          personalityTraits: playerProfile?.personalityTraits,
          playerRole: playerProfile?.role,
          playerRace: playerProfile?.race,
          activeSpeaker: sanitizedSpeaker,
          location: gameState?.location || "this area",
          isProtagonistAlone,
          storyId: storyContext?.id,
          genre: storyContext?.genre,
          narrativeText: gameState?.dialogue,
        }),
      });
    }

    const storyTitle = storyContext?.title || topLevelStoryTitle || "Astra Chronicles";
    const settingName = storyContext?.worldContext?.settingName || "the world";
    const effectiveTone = narrationStyle || playerProfile?.narrationStyle || storyContext?.narrationStyle || "Grimdark & Atmospheric";

    const presentCompanions = physicallyPresentCompanions.length > 0
      ? physicallyPresentCompanions
        .map((c: any) => `${c.name} (${c.title || c.role || "Companion"}, Favor: ${c.affection}%)`)
        .join(", ")
      : hasTopLevelSpeaker
        ? sanitizedSpeaker
        : "None present (Protagonist is PHYSICALLY ALONE)";

    const activeQuests = systemState?.activeQuests && systemState.activeQuests.length > 0
      ? systemState.activeQuests.map((q: any) => `- [${q.difficulty}-Rank] "${q.title}": ${q.description}`).join("\n")
      : "- No active scenario directives.";

    const canonicalMemories = Array.isArray(memories) && memories.length > 0
      ? memories.slice(-10).map((m: string) => `- ${m}`).join("\n")
      : "- Journey commenced.";

    const recentExchanges = Array.isArray(recentHistory) && recentHistory.length > 0
      ? recentHistory.slice(-6).map((h: any) => `${h.speaker}: "${h.text}"`).join("\n")
      : `Scene: ${sanitizedSpeaker}: "${gameState?.dialogue || "..."}"`;

    const pendingObjectives: string[] = [];
    if (Array.isArray(systemState?.activeQuests)) {
      for (const q of systemState.activeQuests) {
        for (const obj of q.objectives || []) {
          if (!obj.completed && obj.text) {
            pendingObjectives.push(obj.text);
          }
        }
      }
    }

    const otherHeroineNames: string[] = (partyMembers || [])
      .filter((c: any) => c.name && !presentHeroineNames.includes(c.name))
      .map((c: any) => c.name);

    const candidateNextLocations: string[] = [];
    const currentLocLower = (gameState?.location || "").toLowerCase();
    for (const node of storyContext?.startingNodes || []) {
      if (node?.location && node.location.toLowerCase() !== currentLocLower && !candidateNextLocations.includes(node.location)) {
        candidateNextLocations.push(node.location);
      }
    }

    const choiceDirective = buildDynamicChoiceDirective({
      playerName: playerProfile?.name || "Protagonist",
      playerRole: playerProfile?.role || "Adventurer",
      playerGender: playerProfile?.gender,
      playerAge: playerProfile?.age,
      playerHeight: playerProfile?.height,
      worldOrigin: playerProfile?.worldOrigin,
      worldOriginDetails: playerProfile?.worldOriginDetails,
      playerRace: playerProfile?.race,
      racialTraits: playerProfile?.racialTraits,
      personality: playerProfile?.personality,
      personalityTraits: playerProfile?.personalityTraits,
      behavioralTendencies: playerProfile?.behavioralTendencies,
      activeStance: playerProfile?.activeStance,
      abilities: playerProfile?.abilities,
      location: gameState?.location || "Uncharted Sector",
      activeSpeaker: sanitizedSpeaker,
      latestDialogue: gameState?.dialogue,
      mood: gameState?.mood,
      isProtagonistAlone,
      presentHeroineNames,
      pendingObjectives,
      candidateNextLocations: candidateNextLocations.slice(0, 3),
      otherHeroineNames,
      storyId: storyContext?.id,
      recentHistory: Array.isArray(recentHistory) ? recentHistory : [],
    });

    const voiceFingerprint = extractPlayerVoiceStyleFromHistory(
      Array.isArray(recentHistory) ? recentHistory : [],
      playerProfile?.name
    );

    const normalizedFocus = typeof rerollFocus === "string" ? rerollFocus.trim().toLowerCase() : "";
    const directedFocusInstruction = normalizedFocus
      ? `\n\n[DIRECTED REROLL FOCUS — HIGH PRIORITY]:\nThe player specifically requested choices focused on: "${rerollFocus}". Tilt ALL 4 options cleanly toward "${
          normalizedFocus === "romantic"
            ? "romantic tension, intimacy, playful flirting, personal vulnerability, and heartfelt banter"
            : normalizedFocus === "objective"
            ? "pushing the active quest objective, deal, or scene plot decisively forward"
            : normalizedFocus === "bold"
            ? "high-stakes physical action, gutsy gambits, confrontation, or signature skill plays"
            : rerollFocus
        }" while preserving ${playerProfile?.name || "the protagonist"}'s voice and conversational cadence.`
      : "";

    const isIntimateScene = isIntimateSceneContext({
      latestDialogue: gameState?.dialogue,
      recentHistory: Array.isArray(recentHistory) ? recentHistory : [],
      presentCompanions: physicallyPresentCompanions,
      rerollFocus,
      storyId: storyContext?.id,
      location: gameState?.location,
    });

    const intimateRerollDirective = isIntimateScene
      ? `\n\n[UNCENSORED INTIMATE SCENE CHOICE MANDATE — HIGH PRIORITY]:
This scene is currently in a heated, sensual, or intimate adult encounter. Generate 4 uncensored, physically immediate, and sensually/emotionally charged choices that directly engage with the physical closeness, teasing, kinks, or power dynamic in the scene:
- Option 1 ("[Flame]: ..."): Escalate the physical intimacy, touch, kissing, undressing, or sensual teasing.
- Option 2 ("[Dom]: ..."): Take firm, commanding control of the physical dynamic (e.g., pinning her, gripping her chin/waist/ankle, giving a bold order, or leaning into her kinks).
- Option 3 ("[Heart]: ..."): Combine close physical contact with warm, intimate praise, eye contact, or passion.
- Option 4 ("[Bold]: ..." or "[Tease]: ..."): A provocative tease, position shift, or natural pacing option.
NEVER censor, fade to black, lecture, or sanitize the choices into bland small talk!`
      : "";

    const originAndIdentityDirective = buildProtagonistOriginAndIdentityDirective(playerProfile);

    const systemPrompt = `You are the Interactive Decision Architect and Game Master for "${storyTitle}", set in ${settingName}.
Atmospheric Tone: ${effectiveTone}.
Style Directive: ${getChoicesStyleDirective(effectiveTone)}

The player is loading into a saved game state. Your sole task is to dynamically author exactly 4 distinct, immersive, and situationally tailored dialogue and action choices for the protagonist (${playerProfile?.name || "Protagonist"}).

--- CURRENT SCENE SNAPSHOT ---
- Location: ${gameState?.location || "Starting Point"}
- Active Speaker: ${sanitizedSpeaker}
- Latest Spoken Dialogue / Narrative Event:
"${gameState?.dialogue || "..."}"
- Mood / Atmosphere: ${gameState?.mood || "Tense"}
- Companions Present: ${presentCompanions}
- Protagonist: ${playerProfile?.name} (Lv.${playerProfile?.level || 1} ${playerProfile?.role || "Adventurer"})
- Active Quests & Directives:
${activeQuests}

--- RECENT CONTEXT & MEMORIES ---
Recent Exchanges:
${recentExchanges}

Chronological Memories & Past Interactions:
${canonicalMemories}

${buildAntiRepetitionDirective(recentHistory, playerProfile?.name || "Protagonist", gameState?.location || "Current Sector")}

${originAndIdentityDirective}

${choiceDirective}${directedFocusInstruction}${intimateRerollDirective}

Format Requirement:
- Every choice MUST strictly follow the format: [Tone/Action]: 'Natural conversational spoken line' + physical action (e.g. "[Banter/Pushback]: 'Whoa, hold on—you seriously expect me to buy that?' Lean against the railing with a raised eyebrow.", "[Combat/Aggressive]: 'Alright, let's finish this before they regroup!' Step in and drive your blade toward the exposed flank.", "[Inquire/Direct]: 'Okay, skip the act—what's your real angle here?' Meet her eyes straight on.", "[Move/Transition]: 'Come on, let's head out before this place wakes up.' Motion toward the exit.").
- SPOKEN VOICE ADAPTATION (CRITICAL): Tune the spoken line inside '...' to match ${playerProfile?.name || "the protagonist"}'s live speaking style from recent exchanges (${voiceFingerprint.cadenceSummary}). Always sound like a real human talking casually out loud—use contractions ('I'm', 'don't', 'you're', 'let's'), relaxed rhythm, and everyday diction. NEVER make choices stiff, archaic, or overly proper.
- Never output bare single brackets like [Combat] or [Inquire]. Always use the [Tone/Action]: format.
- Each choice must be 1 crisp, natural line that ACTIVELY MOVES THE STORY FORWARD.
- Return strictly JSON matching:
{
  "choices": [string, string, string, string]
}`;

    const personaVoice = getPersonaVoiceProfile(
      playerProfile?.personality,
      playerProfile?.personalityTraits
    );

    const focusSuffix = normalizedFocus ? ` Prioritize a "${rerollFocus}" angle across all 4 options.` : "";
    const messages = [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: (isProtagonistAlone
          ? `Generate 4 dynamic, story-advancing choices for ${playerProfile?.name} exploring ${gameState?.location} alone, voiced naturally in their "${personaVoice.personaTitle}" (${personaVoice.traitsList.join(", ")}) personality and matching their conversational style (${voiceFingerprint.register}).`
          : `Generate 4 distinct, story-advancing choices for ${playerProfile?.name} reacting to ${sanitizedSpeaker}'s dialogue in ${gameState?.location}, voiced naturally in their "${personaVoice.personaTitle}" (${personaVoice.traitsList.join(", ")}) personality and mirrored to their conversational cadence (${voiceFingerprint.register}—use contractions and everyday speech, never stiff formality).`) + focusSuffix
      }
    ];

    let dynamicChoices = null;
    const modelsToTry = resolveChoiceModelChain(modelId, isIntimateScene);

    for (let modelIdx = 0; modelIdx < modelsToTry.length; modelIdx++) {
      const model = modelsToTry[modelIdx];
      try {
        const isAnthropicModel = model.toLowerCase().includes("claude") || model.toLowerCase().startsWith("anthropic/");
        const useJsonFormat = shouldUseJsonObjectFormat(model);
        const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "HTTP-Referer": "https://astra-chronicles.local",
            "X-Title": "Astra Chronicles",
          },
          signal: AbortSignal.timeout(modelIdx === 0 ? 18000 : 12000),
          body: JSON.stringify({
            model,
            messages,
            user: activeUser.key,
            temperature: 0.85,
            max_tokens: 512,
            ...(isAnthropicModel ? {} : { repetition_penalty: 1.15 }),
            ...(useJsonFormat ? { response_format: { type: "json_object" } } : {}),
            provider: { allow_fallbacks: true, sort: "throughput" },
          }),
        });

        if (!response.ok) {
          continue;
        }

        const data = await response.json();
        const content = data.choices?.[0]?.message?.content || "";
        const parsed = parseModelJsonLenient(content, sanitizedSpeaker);
        if (parsed && Array.isArray(parsed.choices) && parsed.choices.length > 0) {
          const filtered = sanitizeAndFilterChoices(parsed.choices);
          if (filtered.length >= 2) {
            dynamicChoices = filtered;
            recordUserTurn(activeUser.key, data.usage, model);
            break;
          }
        }
      } catch (err: any) {
        console.warn(`Choice generation fallback on model ${model}:`, err.message);
      }
    }

    if (!dynamicChoices) {
      dynamicChoices = buildPersonalityFallbackChoices({
        personality: playerProfile?.personality,
        personalityTraits: playerProfile?.personalityTraits,
        playerRole: playerProfile?.role,
        playerRace: playerProfile?.race,
        activeSpeaker: sanitizedSpeaker || "Companion",
        location: gameState?.location || "the area",
        isProtagonistAlone,
        storyId: storyContext?.id,
        genre: storyContext?.genre,
        narrativeText: gameState?.dialogue,
      });
    }

    // Guarantee all choices conform strictly to <= 4 valid [Tone/Action]: vectors and clean prose
    let sanitizedChoices = sanitizeAndFilterChoices(dynamicChoices);
    if (sanitizedChoices.length < 2) {
      sanitizedChoices = sanitizeAndFilterChoices(
        buildPersonalityFallbackChoices({
          personality: playerProfile?.personality,
          personalityTraits: playerProfile?.personalityTraits,
          playerRole: playerProfile?.role,
          playerRace: playerProfile?.race,
          activeSpeaker: sanitizedSpeaker || "Companion",
          location: gameState?.location || "the area",
          isProtagonistAlone,
          storyId: storyContext?.id,
          genre: storyContext?.genre,
          narrativeText: gameState?.dialogue,
        })
      );
    }

    return NextResponse.json({
      success: true,
      choices: sanitizedChoices,
    });
  } catch (error: any) {
    console.error("API /api/generate-choices Error:", error);
    return NextResponse.json(
      {
        choices: [
          `[Inquire/Direct]: 'Alright, skip the spin—what's actually going on here?' Look the speaker straight in the eye.`,
          `[Pragmatism/Tactical]: 'Tell you what—let's work together on this, my terms included.' Offer a clear, practical deal.`,
          `[Combat/Defiant]: 'Stay back—we're about to have company.' Shift your weight and get ready for trouble.`,
          `[Observe/Calm]: 'Hold on a second—let's check the room first.' Keep your distance and read the situation.`,
        ]
      },
      { status: 200 }
    );
  }
}

