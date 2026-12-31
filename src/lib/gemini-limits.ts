/**
 * Limits and model order for the Gemini key pool.
 *
 * Google applies rate limits per project (not per key) and does not publish free-tier numbers
 * for the Flash models; see your own project's values at https://aistudio.google.com/rate-limit
 * and override these defaults with the environment variables.
 * https://aistudio.google.com/docs/rate-limits
 */
export const geminiLimits = () => ({
  requestsPerMinute: Number(process.env.GEMINI_RPM) || 5,
  concurrency: Number(process.env.GEMINI_CONCURRENCY) || 2,
  /** Cooldown after a per-minute 429 that carries no retry delay. */
  minuteCooldownMs: 60_000,
  /** Cooldown for a key the API rejects (invalid, blocked or project restricted). */
  rejectedCooldownMs: 60 * 60_000,
  maxTransientRetries: 3,
  retryBaseMs: 1_000,
});

export type GeminiLimits = ReturnType<typeof geminiLimits>;

/** Text models in the order they are tried. Shown in the app as M0, M1, M2, ... */
export function textModels(primary: string): string[] {
  const fallbacks = (process.env.GEMINI_FALLBACK_MODELS || 'gemini-3.6-flash,gemini-3.5-flash-lite')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  return [...new Set([primary, ...fallbacks])];
}
