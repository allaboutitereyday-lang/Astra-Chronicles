/**
 * Models that OpenRouter has retired, and what to use instead.
 *
 * A request to a retired model fails (HTTP 404 "no provider serves this model"),
 * and every fallback chain then silently burns time on it. Saved player
 * settings can still name an old model, so selections are passed through
 * `replaceRetiredModel` before use.
 *
 * Checked against https://openrouter.ai/api/v1/models on 2026-12-16.
 * To change a replacement, edit it here; the rest of the code uses the new IDs.
 */
export const RETIRED_MODEL_REPLACEMENTS: Readonly<Record<string, string>> = {
  // Fast state/choice extractor and vision model. 3.5 Flash Lite has the same
  // input price ($0.30 per million tokens) and native JSON mode.
  "google/gemini-2.5-flash": "google/gemini-3.5-flash-lite",
  // Uncensored roleplay prose models.
  "sao10k/l3.1-euryale-70b": "thedrummer/skyfall-36b-v2",
  "anthracite-org/magnum-v4-72b": "thedrummer/unslopnemo-12b",
  // Older IDs already migrated elsewhere; kept so every path agrees.
  "nousresearch/hermes-3-llama-3.1-70b": "nousresearch/hermes-4-405b",
  "nousresearch/hermes-3-llama-3.1-405b": "nousresearch/hermes-4-405b",
  "deepseek/deepseek-chat": "deepseek/deepseek-v3.2",
};

export function replaceRetiredModel(modelId: string): string;
export function replaceRetiredModel(modelId: string | null | undefined): string | null | undefined;
export function replaceRetiredModel(modelId: string | null | undefined) {
  if (!modelId) return modelId;
  const trimmed = modelId.trim();
  return RETIRED_MODEL_REPLACEMENTS[trimmed] || trimmed;
}
