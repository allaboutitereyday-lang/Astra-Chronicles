/**
 * Prompt-caching helpers for OpenRouter requests.
 *
 * Providers can reuse an identical prompt prefix from a recent request, which
 * cuts its input cost (roughly 75–90% off for the cached part) and speeds up
 * the first token. For that to work the cacheable part must come first and
 * must be byte-for-byte identical between turns.
 *
 * - Anthropic (Claude) caches only up to an explicit `cache_control` marker,
 *   and only when that prefix is at least ~1024 tokens.
 * - DeepSeek, Gemini 2.5 and OpenAI models cache an identical prefix
 *   automatically, so they get a plain string with the stable part first.
 */

export type SystemMessage =
  | { role: "system"; content: string }
  | {
      role: "system";
      content: Array<{ type: "text"; text: string; cache_control?: { type: "ephemeral" } }>;
    };

export function usesExplicitCacheMarkers(model: string): boolean {
  const m = (model || "").toLowerCase();
  return m.startsWith("anthropic/") || m.includes("claude");
}

/**
 * Builds a system message whose `stablePart` (identical every turn) comes first
 * and is marked cacheable where the provider needs a marker; `perTurnPart`
 * (scene state that changes each turn) follows it.
 */
export function buildCacheableSystemMessage(
  model: string,
  stablePart: string,
  perTurnPart: string
): SystemMessage {
  if (usesExplicitCacheMarkers(model)) {
    return {
      role: "system",
      content: [
        { type: "text", text: stablePart, cache_control: { type: "ephemeral" } },
        { type: "text", text: perTurnPart },
      ],
    };
  }
  return { role: "system", content: `${stablePart}\n\n${perTurnPart}` };
}

/** Number of prompt tokens the provider served from cache, if it reported it. */
export function cachedPromptTokens(usage: any): number {
  const n =
    usage?.prompt_tokens_details?.cached_tokens ??
    usage?.cache_read_input_tokens ??
    usage?.prompt_cache_hit_tokens ??
    0;
  return typeof n === "number" ? n : 0;
}
