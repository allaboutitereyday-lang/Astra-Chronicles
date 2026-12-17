/**
 * Record / replay for model calls, so engine tests run offline and identically every time.
 *
 * - record: requests go to the real provider; every reply is saved to the fixture file.
 * - replay: replies come from the fixture. A request for a different model, a streamed
 *   vs non-streamed mismatch, or a different prompt fails the test, because those mean
 *   the engine's behaviour changed.
 *
 * Prompt changes that are intended can be accepted without paying for new model calls:
 * run with UPDATE_PROMPT_HASHES=1 to rewrite only the stored prompt hashes.
 */
import fs from "node:fs";
import crypto from "node:crypto";

export interface RecordedCall {
  url: string;
  model: string | null;
  stream: boolean;
  /** sha256 of the request's `messages`; detects prompt changes. */
  promptHash: string;
  status: number;
  contentType: string;
  body: string;
}

const MODEL_HOSTS = /openrouter\.ai\/api|127\.0\.0\.1:11434/;

function hashMessages(messages: unknown): string {
  return crypto.createHash("sha256").update(JSON.stringify(messages ?? null)).digest("hex").slice(0, 16);
}

export function installModelFetch(fixtureFile: string, mode: "record" | "replay") {
  const realFetch = globalThis.fetch;
  const updateHashes = process.env.UPDATE_PROMPT_HASHES === "1";
  const calls: RecordedCall[] =
    mode === "replay" ? (JSON.parse(fs.readFileSync(fixtureFile, "utf8")) as RecordedCall[]) : [];
  let index = 0;
  let hashesChanged = false;

  const fakeFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!MODEL_HOSTS.test(url)) {
      if (mode === "replay") throw new Error(`Replay test made an unexpected network request: ${url}`);
      return realFetch(input, init);
    }

    const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    const model = typeof body.model === "string" ? body.model : null;
    const stream = body.stream === true;
    const promptHash = hashMessages(body.messages);

    if (mode === "record") {
      const res = await realFetch(input, init);
      const text = await res.text();
      const contentType = res.headers.get("content-type") || "";
      calls.push({ url, model, stream, promptHash, status: res.status, contentType, body: text });
      return new Response(text, { status: res.status, headers: { "content-type": contentType } });
    }

    const call = calls[index++];
    if (!call) {
      throw new Error(`Replay: unexpected extra model call #${index} (${model}, stream=${stream})`);
    }
    if (call.model !== model || call.stream !== stream) {
      throw new Error(
        `Replay: call #${index} expected ${call.model} (stream=${call.stream}) but the engine asked for ${model} (stream=${stream})`
      );
    }
    if (call.promptHash !== promptHash) {
      if (updateHashes) {
        call.promptHash = promptHash;
        hashesChanged = true;
      } else {
        throw new Error(
          `Replay: the prompt sent to ${model} (call #${index}) changed. If that is intended, re-run with UPDATE_PROMPT_HASHES=1.`
        );
      }
    }
    return new Response(call.body, { status: call.status, headers: { "content-type": call.contentType } });
  };

  globalThis.fetch = fakeFetch as typeof fetch;

  return {
    restore() {
      globalThis.fetch = realFetch;
    },
    /** Writes the fixture after recording, or updated prompt hashes after a replay. */
    persist() {
      if (mode === "record" || hashesChanged) {
        fs.writeFileSync(fixtureFile, JSON.stringify(calls, null, 1) + "\n");
      }
    },
    unusedCalls() {
      return mode === "replay" ? calls.length - index : 0;
    },
  };
}

/** Deterministic Math.random replacement (mulberry32). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
