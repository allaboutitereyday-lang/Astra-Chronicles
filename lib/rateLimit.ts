/**
 * Per-client request limits for the API routes.
 *
 * Fixed windows kept in this server process's memory. That is exact for one server
 * (`next start`, the desktop app). On serverless hosts each instance counts on its own,
 * so treat it as a brake rather than a guarantee there, and add the host's own limits
 * (see the deploy checklist in README.md).
 *
 * Clients are told apart by access key when the route uses one, otherwise by IP. The IP
 * comes from the first X-Forwarded-For entry, which only a trusted proxy (Vercel, a
 * reverse proxy) sets reliably.
 */
import { NextResponse } from "next/server";

export interface RateLimitRule {
  /** Requests allowed per window. */
  limit: number;
  windowMs: number;
}

/** Limits per route group. Sign-in is tight to stop key guessing; AI routes are generous for play. */
export const RATE_LIMITS = {
  /** Access-key checks and account sign-in: guessing protection. */
  auth: { limit: 10, windowMs: 60_000 },
  /** Story turns, prologue, roleplay: a fast player sends well under one a second. */
  turn: { limit: 30, windowMs: 60_000 },
  /** Smaller helper calls (choices, abilities, gear, blurbs, summaries, action expansion). */
  helper: { limit: 60, windowMs: 60_000 },
  /** Image generation is the most expensive call. */
  image: { limit: 30, windowMs: 60_000 },
  /** Cloud save sync. */
  sync: { limit: 30, windowMs: 60_000 },
} satisfies Record<string, RateLimitRule>;

export type RateLimitGroup = keyof typeof RATE_LIMITS;

interface Window {
  count: number;
  resetAt: number;
}

const windows = new Map<string, Window>();
const MAX_TRACKED = 10_000;

function prune(now: number) {
  if (windows.size < MAX_TRACKED) return;
  for (const [k, w] of windows) if (w.resetAt <= now) windows.delete(k);
  // Still full of live windows: drop the oldest entries rather than grow without bound.
  if (windows.size >= MAX_TRACKED) {
    const excess = windows.size - MAX_TRACKED / 2;
    let i = 0;
    for (const k of windows.keys()) {
      if (i++ >= excess) break;
      windows.delete(k);
    }
  }
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/** Counts one request for `clientId` in `group` and says whether it is allowed. */
export function checkRateLimit(
  group: string,
  clientId: string,
  rule: RateLimitRule,
  now: number = Date.now()
): RateLimitResult {
  prune(now);
  const key = `${group}:${clientId}`;
  let w = windows.get(key);
  if (!w || w.resetAt <= now) {
    w = { count: 0, resetAt: now + rule.windowMs };
    windows.set(key, w);
  }
  w.count += 1;
  const allowed = w.count <= rule.limit;
  return {
    allowed,
    remaining: Math.max(0, rule.limit - w.count),
    retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((w.resetAt - now) / 1000)),
  };
}

export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim() || "unknown";
  return req.headers.get("x-real-ip")?.trim() || "local";
}

/**
 * Applies a route group's limit. Returns a 429 response to send back, or null to go on.
 * Pass `accessKey` on routes that use one so players behind one network address
 * (a school, a household) don't share a limit.
 */
export function rateLimit(req: Request, group: RateLimitGroup, accessKey?: string | null): NextResponse | null {
  const id = accessKey && accessKey.trim() ? `key:${accessKey.trim().toLowerCase()}` : `ip:${clientIp(req)}`;
  const result = checkRateLimit(group, id, RATE_LIMITS[group]);
  if (result.allowed) return null;
  return NextResponse.json(
    { error: `Too many requests. Please wait ${result.retryAfterSeconds} s and try again.` },
    { status: 429, headers: { "Retry-After": String(result.retryAfterSeconds) } }
  );
}

/** For tests. */
export function resetRateLimits() {
  windows.clear();
}
