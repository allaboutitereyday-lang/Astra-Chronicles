/**
 * Running "story so far" summary.
 *
 * Each turn's prompt carries only the last HISTORY_WINDOW chat messages, so anything
 * older used to fall out of the model's view (apart from short plot-memory lines).
 * The client now keeps a summary of everything older than that window: after a turn,
 * once SUMMARY_BATCH_MIN messages have left the window unsummarized, it asks
 * /api/summarize-history to fold them into the summary. This runs in the background,
 * so it never delays a turn.
 *
 * The summary records the id of the last message it covers. If that message is no
 * longer in the log (the player rewound past it), the summary is rebuilt from scratch,
 * so it never describes events that were undone.
 */

/** Messages the turn prompt carries verbatim (the play page sends chatLog.slice(-24)). */
export const HISTORY_WINDOW = 24;
/** Messages that must leave the window before a summary update is worth a call. */
export const SUMMARY_BATCH_MIN = 12;
/** At most this many messages per update; a long backlog is caught up over several turns. */
export const SUMMARY_BATCH_MAX = 40;
/** Hard cap on the summary's length (~600 tokens). */
export const SUMMARY_MAX_CHARS = 2400;
/** Per-message cap inside a summary request. */
const MESSAGE_MAX_CHARS = 1200;

export interface StorySummary {
  text: string;
  /** id of the last chat message the summary covers. */
  throughMessageId: string;
  updatedAt: string;
}

export interface SummaryLogMessage {
  id: string;
  speakerName?: string;
  text?: string;
  isPending?: boolean;
}

export interface SummaryUpdatePlan {
  previousSummary: string;
  messages: Array<{ speaker: string; text: string }>;
  throughMessageId: string;
}

/**
 * Decides whether the summary needs updating after a turn, and with which messages.
 * Returns null when no update is due.
 */
export function planSummaryUpdate(
  chatLog: SummaryLogMessage[],
  current: StorySummary | null | undefined
): SummaryUpdatePlan | null {
  const settled = chatLog.filter((m) => !m.isPending && m.id);
  const older = settled.slice(0, Math.max(0, settled.length - HISTORY_WINDOW));
  if (older.length === 0) return null;

  let startIdx = 0;
  let previousSummary = "";
  if (current?.text && current.throughMessageId) {
    const coveredIdx = older.findIndex((m) => m.id === current.throughMessageId);
    const stillInLog = coveredIdx >= 0 || settled.some((m) => m.id === current.throughMessageId);
    if (coveredIdx >= 0) {
      startIdx = coveredIdx + 1;
      previousSummary = current.text;
    } else if (stillInLog) {
      // Covered message is back inside the window (log shrank): nothing older to add.
      return null;
    }
    // Otherwise the player rewound past it: rebuild from the start.
  }

  const pending = older.slice(startIdx);
  if (pending.length < SUMMARY_BATCH_MIN && !(previousSummary === "" && current?.text)) return null;
  if (pending.length === 0) return null;

  const batch = pending.slice(0, SUMMARY_BATCH_MAX);
  return {
    previousSummary,
    messages: batch.map((m) => ({
      speaker: String(m.speakerName || "Narrator"),
      text: String(m.text || "").trim().slice(0, MESSAGE_MAX_CHARS),
    })),
    throughMessageId: batch[batch.length - 1].id,
  };
}

/** The chat messages for the summarizer model. */
export function buildSummaryRequest(params: {
  previousSummary: string;
  messages: Array<{ speaker: string; text: string }>;
  playerName: string;
  storyTitle: string;
}): Array<{ role: "system" | "user"; content: string }> {
  const transcript = params.messages
    .filter((m) => m.text)
    .map((m) => `${m.speaker}: ${m.text}`)
    .join("\n\n");
  return [
    {
      role: "system",
      content: `You keep the running "story so far" for an interactive novel, "${params.storyTitle}". The player character is ${params.playerName}.

Write a factual summary in past tense, third person, as short plain paragraphs (no headings, lists or markdown). Keep what later scenes may need:
- where ${params.playerName} has been and where things stand now
- what each named character did, promised, revealed or now feels toward ${params.playerName}
- items gained, lost or given; injuries; debts, deals and favours owed
- open threads, mysteries and goals, and anything resolved
- running jokes, nicknames and recurring props

Drop atmosphere, descriptions and dialogue wording unless a line matters later. Never invent events. Stay under ${Math.round(SUMMARY_MAX_CHARS / 6)} words. When an earlier summary is given, merge the new events into it and return the whole updated summary, compressing older events further where needed.`,
    },
    {
      role: "user",
      content: `${params.previousSummary ? `EARLIER SUMMARY:\n${params.previousSummary}\n\n` : ""}NEW EVENTS TO ADD:\n${transcript}\n\nReturn only the updated summary.`,
    },
  ];
}

/** Normalizes the model's summary: plain text, no headings or bullets, length-capped. */
export function cleanSummaryText(raw: string): string {
  let text = String(raw || "")
    .replace(/^[ \t]*(?:#+[ \t]*)?(?:story so far|updated summary|summary)[ \t]*:?[ \t]*$/gim, "")
    .replace(/^[ \t]*#+[ \t]*/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/^[ \t]*[-*•][ \t]+/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (text.length > SUMMARY_MAX_CHARS) {
    const cut = text.slice(0, SUMMARY_MAX_CHARS);
    const lastStop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"));
    text = (lastStop > SUMMARY_MAX_CHARS * 0.6 ? cut.slice(0, lastStop + 1) : cut).trim();
  }
  return text;
}

/** Prompt block for the turn engines; empty when there is no summary. */
export function storySummaryPromptBlock(summary: unknown): string {
  const text = typeof summary === "string" ? summary.trim().slice(0, SUMMARY_MAX_CHARS) : "";
  return text ? `[STORY SO FAR — CONDENSED EARLIER EVENTS (CANON)]:\n${text}\n\n` : "";
}

/** True when the summary covers a message that is no longer in the log (the player rewound past it). */
export function isSummaryStale(chatLog: SummaryLogMessage[], current: StorySummary | null | undefined): boolean {
  if (!current?.text || !current.throughMessageId) return false;
  return !chatLog.some((m) => m.id === current.throughMessageId);
}

/** The summary text to send with a turn: empty when there is none or it is stale. */
export function summaryForPrompt(chatLog: SummaryLogMessage[], current: StorySummary | null | undefined): string {
  return current?.text && !isSummaryStale(chatLog, current) ? current.text : "";
}
