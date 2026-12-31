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

/**
 * Storyboard and scene drawing order. gemini-3.8-flash is left out: it did not finish inside the
 * deployed time limit. Override with GEMINI_DESIGN_MODELS (comma separated).
 */
export function designModels(): string[] {
  const listed = (process.env.GEMINI_DESIGN_MODELS || 'gemini-3.6-flash,gemini-3.5-flash-lite')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  return [...new Set(listed)];
}

/**
 * How long one AI request may take. A deployed request is cut off at 60s, so it gets 55s;
 * on a developer machine there is no cut-off (change with GEMINI_TIMEOUT_MS).
 */
export const requestTimeoutMs = () =>
  process.env.NODE_ENV === 'production' ? 55_000 : Number(process.env.GEMINI_TIMEOUT_MS) || 180_000;

/** The 3.7/3.8 models reject MINIMAL thinking. */
export const thinkingLevelFor = (model: string) => (/gemini-3\.[78]/.test(model) ? 'LOW' : 'MINIMAL');
