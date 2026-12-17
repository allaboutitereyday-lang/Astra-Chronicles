import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cleanStreamingProse,
  streamChatCompletion,
  StreamTimeoutError,
  throttleLatest,
} from "@/lib/llmStream";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sse = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;

let base = "";
const server = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const parsed = JSON.parse(body || "{}");
  if (!parsed.stream || !parsed.usage?.include) {
    res.writeHead(400);
    res.end("stream flag missing");
    return;
  }
  if (req.url === "/err") {
    res.writeHead(429, { "content-type": "application/json" });
    res.end('{"error":{"message":"rate limited"}}');
    return;
  }
  res.writeHead(200, { "content-type": "text/event-stream" });
  if (req.url === "/never-starts") {
    // Keep-alive comments only: must not count as the first token.
    res.write(": OPENROUTER PROCESSING\n\n");
    await sleep(150);
    res.write(": OPENROUTER PROCESSING\n\n");
    await sleep(1500);
    res.end();
    return;
  }
  if (req.url === "/stalls") {
    res.write(sse({ choices: [{ delta: { content: "Hello" } }] }));
    await sleep(1500);
    res.end();
    return;
  }
  if (req.url === "/provider-error") {
    res.write(sse({ choices: [{ delta: { content: "Hi" } }] }));
    res.write(sse({ error: { message: "provider died" } }));
    res.end();
    return;
  }
  // Normal stream; chunks are split mid-line and a marker is split across chunks.
  res.write(": OPENROUTER PROCESSING\n\n");
  const parts = [
    "=== PROTAGONIST BEAT ===\nYou step",
    " forward.\n=== SCE",
    "NE RESPONSE ===\nShe ",
    'smiles. "Welcome," she says.\n',
  ];
  for (const p of parts) {
    const s = sse({ choices: [{ delta: { content: p } }] });
    res.write(s.slice(0, 10));
    await sleep(15);
    res.write(s.slice(10));
    await sleep(15);
  }
  res.write(
    sse({
      choices: [{ delta: {}, finish_reason: "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
    })
  );
  res.write("data: [DONE]\n\n");
  res.end();
});

beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
});

const T = { firstTokenMs: 800, idleMs: 400, totalMs: 5000 };

describe("streamChatCompletion", () => {
  it("assembles a split stream and reports progress", async () => {
    const snapshots: string[] = [];
    const r = await streamChatCompletion(`${base}/ok`, {}, { model: "m" }, T, (t) =>
      snapshots.push(cleanStreamingProse(t))
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.text).toBe(
      '=== PROTAGONIST BEAT ===\nYou step forward.\n=== SCENE RESPONSE ===\nShe smiles. "Welcome," she says.\n'
    );
    expect(r.finishReason).toBe("stop");
    expect(r.usage?.total_tokens).toBe(30);
    // Section markers never reach the player, even half-written.
    expect(snapshots.every((s) => !s.includes("=") )).toBe(true);
    expect(snapshots.at(-1)).toBe('You step forward.\n\nShe smiles. "Welcome," she says.');
  });

  it("returns HTTP errors instead of throwing", async () => {
    const r = await streamChatCompletion(`${base}/err`, {}, { model: "m" }, T);
    expect(r).toMatchObject({ ok: false, status: 429 });
    if (!r.ok) expect(r.errorBody).toContain("rate limited");
  });

  it("gives up when the first token never arrives", async () => {
    await expect(streamChatCompletion(`${base}/never-starts`, {}, { model: "m" }, T)).rejects.toMatchObject({
      name: "StreamTimeoutError",
      kind: "first-token",
    });
  });

  it("gives up when a stream stalls mid-way", async () => {
    const err = await streamChatCompletion(`${base}/stalls`, {}, { model: "m" }, T).catch((e) => e);
    expect(err).toBeInstanceOf(StreamTimeoutError);
    expect(err.kind).toBe("idle");
  });

  it("throws on an error event inside the stream", async () => {
    await expect(streamChatCompletion(`${base}/provider-error`, {}, { model: "m" }, T)).rejects.toThrow(
      /provider died/
    );
  });
});

describe("throttleLatest", () => {
  it("delivers the latest value with fewer calls", async () => {
    const got: number[] = [];
    const t = throttleLatest((v: number) => got.push(v), 50);
    for (let i = 1; i <= 20; i++) {
      t.call(i);
      await sleep(5);
    }
    t.flush();
    expect(got.at(-1)).toBe(20);
    expect(got.length).toBeLessThan(10);
  });

  it("cancel drops a pending value", async () => {
    const got: number[] = [];
    const t = throttleLatest((v: number) => got.push(v), 50);
    t.call(1);
    t.call(2);
    t.cancel();
    await sleep(80);
    expect(got).toEqual([1]);
  });
});

describe("cleanStreamingProse", () => {
  it("turns markers into paragraph breaks and hides a half-written marker", () => {
    expect(cleanStreamingProse("=== PROTAGONIST BEAT ===\nA.\n=== SCENE RESPONSE ===\nB.")).toBe("A.\n\nB.");
    expect(cleanStreamingProse("A.\n=== SCE")).toBe("A.");
  });
});
