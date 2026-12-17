/**
 * Client for the streamed `/api/turn` reply (see the comment on POST in
 * app/api/turn/route.ts for the event format).
 *
 * `fetchTurnStreaming` behaves like `fetch`: it resolves to an ordinary
 * `Response` holding the finished turn JSON and its real status, so existing
 * `res.ok` / `res.json()` handling keeps working. While the turn is being
 * written it reports progress through `hooks`.
 */

export type TurnPhase = "prose" | "state" | "finishing";

export interface TurnStreamHooks {
  /** Prose written so far; each call replaces the previous text. */
  onProse?: (proseSoFar: string) => void;
  /** A model failed mid-way and a new attempt starts; clear shown prose. */
  onReset?: () => void;
  onPhase?: (phase: TurnPhase) => void;
}

export async function fetchTurnStreaming(
  url: string,
  init: RequestInit,
  hooks: TurnStreamHooks = {}
): Promise<Response> {
  const res = await fetch(url, init);

  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("application/x-ndjson") || !res.body) {
    // Errors raised before streaming starts (e.g. a malformed body) come back as plain JSON.
    return res;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let final: { status: number; data: unknown } | null = null;

  const handleLine = (line: string) => {
    if (!line.trim()) return;
    let event: any;
    try {
      event = JSON.parse(line);
    } catch {
      return;
    }
    switch (event?.type) {
      case "prose":
        if (typeof event.text === "string") hooks.onProse?.(event.text);
        break;
      case "reset":
        hooks.onReset?.();
        break;
      case "phase":
        hooks.onPhase?.(event.phase);
        break;
      case "final":
        final = { status: Number(event.status) || 500, data: event.data ?? {} };
        break;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n")) >= 0) {
      handleLine(buffer.slice(0, idx));
      buffer = buffer.slice(idx + 1);
    }
  }
  buffer += decoder.decode();
  handleLine(buffer);

  if (!final) {
    throw new Error("The connection closed before the turn finished. Please try again.");
  }
  const { status, data } = final as { status: number; data: unknown };
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
