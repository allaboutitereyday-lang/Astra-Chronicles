/**
 * Streaming helpers for OpenAI-compatible chat completion endpoints (OpenRouter, Ollama).
 *
 * `streamChatCompletion` reads a server-sent-events completion and reports the
 * accumulated text as it arrives, with separate time limits for the first token,
 * for gaps between chunks, and for the whole response. That lets a slow-but-working
 * model keep going while a stalled one is abandoned quickly.
 */

export interface StreamTimeouts {
  /** Max wait for the response headers and first content chunk. */
  firstTokenMs: number;
  /** Max silence between chunks once text is flowing. */
  idleMs: number;
  /** Hard cap for the whole request. */
  totalMs: number;
}

export type StreamChatResult =
  | {
      ok: true;
      text: string;
      finishReason: string;
      usage: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } | null;
    }
  | { ok: false; status: number; errorBody: string };

export class StreamTimeoutError extends Error {
  readonly kind: "first-token" | "idle" | "total";
  constructor(kind: "first-token" | "idle" | "total", ms: number) {
    super(`Model stream ${kind} timeout after ${ms} ms`);
    this.name = "StreamTimeoutError";
    this.kind = kind;
  }
}

/**
 * POSTs `body` with `stream: true` and returns the full text once the stream ends.
 * `onText` receives the accumulated raw text (not just the new chunk) after each chunk.
 */
export async function streamChatCompletion(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  timeouts: StreamTimeouts,
  onText?: (accumulated: string) => void
): Promise<StreamChatResult> {
  const controller = new AbortController();
  let timeoutKind: StreamTimeoutError | null = null;
  const abortWith = (kind: StreamTimeoutError["kind"], ms: number) => {
    timeoutKind = new StreamTimeoutError(kind, ms);
    controller.abort();
  };

  const totalTimer = setTimeout(() => abortWith("total", timeouts.totalMs), timeouts.totalMs);
  let idleTimer = setTimeout(() => abortWith("first-token", timeouts.firstTokenMs), timeouts.firstTokenMs);
  const resetIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => abortWith("idle", timeouts.idleMs), timeouts.idleMs);
  };

  try {
    const res = await fetch(url, {
      method: "POST",
      headers,
      signal: controller.signal,
      body: JSON.stringify({ ...body, stream: true, usage: { include: true } }),
    });

    if (!res.ok || !res.body) {
      return { ok: false, status: res.status, errorBody: await res.text().catch(() => "") };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let text = "";
    let finishReason = "";
    let usage: any = null;
    let sawContent = false;

    const handleLine = (line: string) => {
      const trimmed = line.trim();
      // SSE comments (": OPENROUTER PROCESSING") and blank keep-alives carry no data.
      if (!trimmed.startsWith("data:")) return;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === "[DONE]") return;

      let chunk: any;
      try {
        chunk = JSON.parse(payload);
      } catch {
        return;
      }
      if (chunk?.error) {
        throw new Error(
          `Stream error from provider: ${chunk.error.message || JSON.stringify(chunk.error).slice(0, 160)}`
        );
      }
      const choice = chunk?.choices?.[0];
      const delta = choice?.delta?.content ?? choice?.message?.content ?? "";
      if (typeof delta === "string" && delta.length > 0) {
        text += delta;
        if (!sawContent) sawContent = true;
        onText?.(text);
      }
      if (choice?.finish_reason) finishReason = String(choice.finish_reason);
      if (chunk?.usage) usage = chunk.usage;
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      // Only real content counts as progress; keep-alive comments must not
      // satisfy the first-token deadline.
      const before = text.length;
      buffer += decoder.decode(value, { stream: true });
      let newlineIdx: number;
      while ((newlineIdx = buffer.indexOf("\n")) >= 0) {
        handleLine(buffer.slice(0, newlineIdx));
        buffer = buffer.slice(newlineIdx + 1);
      }
      if (text.length > before) resetIdle();
    }
    if (buffer.trim()) handleLine(buffer);

    return { ok: true, text, finishReason: finishReason.toLowerCase(), usage };
  } catch (err) {
    if (timeoutKind) throw timeoutKind;
    throw err;
  } finally {
    clearTimeout(totalTimer);
    clearTimeout(idleTimer);
  }
}

/**
 * Returns a function that calls `fn` at most once per `intervalMs`, always
 * delivering the latest value, plus a `flush` to deliver any pending value now.
 */
export function throttleLatest<T>(fn: (value: T) => void, intervalMs: number) {
  let last = 0;
  let pending: { value: T } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const fire = () => {
    timer = null;
    if (!pending) return;
    const { value } = pending;
    pending = null;
    last = Date.now();
    fn(value);
  };

  const call = (value: T) => {
    pending = { value };
    const wait = intervalMs - (Date.now() - last);
    if (wait <= 0) fire();
    else if (!timer) timer = setTimeout(fire, wait);
  };

  const flush = () => {
    if (timer) clearTimeout(timer);
    fire();
  };

  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    pending = null;
  };

  return { call, flush, cancel };
}

/**
 * Turns raw Pass-1 output into readable in-progress prose: section markers such as
 * `=== SCENE RESPONSE ===` become paragraph breaks, and a trailing line that might
 * be a marker still being written is held back.
 */
export function cleanStreamingProse(raw: string): string {
  let out = raw.replace(/^\s*===\s*[A-Z][A-Z ]*===\s*$/gm, "\n");
  const lastNewline = out.lastIndexOf("\n");
  const tail = out.slice(lastNewline + 1);
  if (/^\s*=/.test(tail)) out = out.slice(0, lastNewline + 1);
  return out.replace(/\n{3,}/g, "\n\n").trim();
}
