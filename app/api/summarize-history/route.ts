import { NextResponse } from "next/server";
import { rateLimit } from "@/lib/rateLimit";
import { validateUserKey } from "@/lib/userAccess";
import { buildSummaryRequest, cleanSummaryText, SUMMARY_BATCH_MAX } from "@/lib/storySummary";

export const runtime = "nodejs";
export const maxDuration = 60;

// Summaries are bookkeeping, not prose: use the fast, cheap models.
const CLOUD_MODELS = ["google/gemini-3.5-flash-lite", "deepseek/deepseek-v3.2"];
const LOCAL_FALLBACK_MODEL = "hermes3:8b";
const TIMEOUT_MS = 25_000;

/**
 * POST { previousSummary, messages: [{speaker, text}], playerName, storyTitle, targetEnvironment?, modelId? }
 *  -> { summary }
 * Called by the play page in the background; see lib/storySummary.ts.
 */
export async function POST(req: Request) {
  const limited = rateLimit(req, "helper", req.headers.get("x-user-key"));
  if (limited) return limited;
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const isLocal = body?.targetEnvironment === "local" && !String(body?.modelId || "").includes("/");
  if (!isLocal) {
    const authCheck = validateUserKey(req.headers.get("x-user-key") || body?.userAccessKey);
    if (!authCheck.valid) {
      return NextResponse.json({ error: authCheck.error || "Valid access key required." }, { status: 401 });
    }
  }

  const messages = Array.isArray(body?.messages)
    ? body.messages
        .slice(0, SUMMARY_BATCH_MAX)
        .map((m: any) => ({ speaker: String(m?.speaker || "Narrator").slice(0, 80), text: String(m?.text || "").slice(0, 1200) }))
        .filter((m: { text: string }) => m.text.trim())
    : [];
  if (messages.length === 0) {
    return NextResponse.json({ error: "No messages to summarize." }, { status: 400 });
  }

  const prompt = buildSummaryRequest({
    previousSummary: typeof body?.previousSummary === "string" ? body.previousSummary.slice(0, 4000) : "",
    messages,
    playerName: String(body?.playerName || "the protagonist").slice(0, 80),
    storyTitle: String(body?.storyTitle || "Untitled").slice(0, 120),
  });

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!isLocal && !apiKey) {
    return NextResponse.json({ error: "Server has no OpenRouter key configured." }, { status: 503 });
  }

  const models = isLocal ? [String(body?.modelId || LOCAL_FALLBACK_MODEL)] : CLOUD_MODELS;
  for (const model of models) {
    try {
      const res = await fetch(
        isLocal ? "http://127.0.0.1:11434/v1/chat/completions" : "https://openrouter.ai/api/v1/chat/completions",
        {
          method: "POST",
          headers: isLocal
            ? { "Content-Type": "application/json" }
            : {
                "Content-Type": "application/json",
                Authorization: `Bearer ${apiKey}`,
                "HTTP-Referer": "https://astra-chronicles.local",
                "X-Title": "Astra Chronicles",
              },
          body: JSON.stringify({ model, messages: prompt, temperature: 0.2, max_tokens: 900 }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        }
      );
      if (!res.ok) {
        console.warn(`[summary] ${model} returned HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`);
        continue;
      }
      const json = await res.json();
      const summary = cleanSummaryText(String(json?.choices?.[0]?.message?.content || ""));
      if (summary.length < 40) {
        console.warn(`[summary] ${model} returned an empty summary`);
        continue;
      }
      console.info(`[summary] ${model}: ${messages.length} messages -> ${summary.length} chars`);
      return NextResponse.json({ summary, model });
    } catch (err: any) {
      console.warn(`[summary] ${model} failed: ${err?.message}`);
    }
  }
  return NextResponse.json({ error: "Could not summarize right now." }, { status: 502 });
}
