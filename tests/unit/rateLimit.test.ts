import { beforeEach, describe, expect, it } from "vitest";
import { checkRateLimit, clientIp, rateLimit, resetRateLimits, RATE_LIMITS } from "@/lib/rateLimit";

const req = (headers: Record<string, string> = {}) => new Request("http://localhost/api/x", { method: "POST", headers });

describe("rate limits", () => {
  beforeEach(() => resetRateLimits());

  it("allows up to the limit, then refuses until the window resets", () => {
    const rule = { limit: 3, windowMs: 1000 };
    const t = 1_000_000;
    expect([1, 2, 3].map(() => checkRateLimit("g", "a", rule, t).allowed)).toEqual([true, true, true]);
    const refused = checkRateLimit("g", "a", rule, t + 400);
    expect(refused).toMatchObject({ allowed: false, remaining: 0, retryAfterSeconds: 1 });
    expect(checkRateLimit("g", "a", rule, t + 1000).allowed).toBe(true);
  });

  it("counts clients and groups separately", () => {
    const rule = { limit: 1, windowMs: 1000 };
    expect(checkRateLimit("g", "a", rule, 0).allowed).toBe(true);
    expect(checkRateLimit("g", "b", rule, 0).allowed).toBe(true);
    expect(checkRateLimit("h", "a", rule, 0).allowed).toBe(true);
    expect(checkRateLimit("g", "a", rule, 0).allowed).toBe(false);
  });

  it("takes the client IP from the first forwarded address", () => {
    expect(clientIp(req({ "x-forwarded-for": "203.0.113.5, 10.0.0.1" }))).toBe("203.0.113.5");
    expect(clientIp(req({ "x-real-ip": "198.51.100.7" }))).toBe("198.51.100.7");
    expect(clientIp(req())).toBe("local");
  });

  it("returns a 429 with Retry-After once a key is over its limit", async () => {
    const { limit } = RATE_LIMITS.auth;
    for (let i = 0; i < limit; i++) expect(rateLimit(req({ "x-forwarded-for": "203.0.113.9" }), "auth")).toBeNull();
    const res = rateLimit(req({ "x-forwarded-for": "203.0.113.9" }), "auth");
    expect(res?.status).toBe(429);
    expect(Number(res?.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect((await res!.json()).error).toMatch(/Too many requests/);
    // Another address is unaffected.
    expect(rateLimit(req({ "x-forwarded-for": "203.0.113.10" }), "auth")).toBeNull();
  });

  it("limits players by access key, not shared address", () => {
    const { limit } = RATE_LIMITS.turn;
    const shared = { "x-forwarded-for": "203.0.113.20" };
    for (let i = 0; i < limit; i++) rateLimit(req(shared), "turn", "KEY-ONE");
    expect(rateLimit(req(shared), "turn", "KEY-ONE")?.status).toBe(429);
    expect(rateLimit(req(shared), "turn", "KEY-TWO")).toBeNull();
  });
});
