// Key pool behaviour with a fake client and a fake clock. No real API calls.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AllKeysSpentError, classifyError, KeyPool, nextPacificMidnight, type CooldownStore } from '../src/lib/gemini-pool';
import { geminiLimits, type GeminiLimits } from '../src/lib/gemini-limits';
import { geminiKeys } from '../src/lib/gemini-list';

const KEYS = ['SECRET-alpha-000000', 'SECRET-bravo-111111', 'SECRET-charlie-222222'];
const START = Date.UTC(2026, 5, 15, 18, 0, 0); // 11:00 Pacific

/** Errors shaped like the SDK's: a status and the JSON body as the message. */
const apiError = (status: number, body: object) => Object.assign(new Error(JSON.stringify({ error: body })), { name: 'ApiError', status });
const dailyQuota = () =>
  apiError(429, { code: 429, status: 'RESOURCE_EXHAUSTED', details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }, { retryDelay: '64190s' }] });
const minuteQuota = () =>
  apiError(429, { code: 429, status: 'RESOURCE_EXHAUSTED', details: [{ violations: [{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel' }] }, { retryDelay: '30s' }] });
const badKey = () => apiError(400, { code: 400, status: 'INVALID_ARGUMENT', message: 'API key not valid.', details: [{ reason: 'API_KEY_INVALID' }] });

function setup(overrides: Partial<GeminiLimits> = {}, keys = KEYS, store?: CooldownStore) {
  let now = START;
  const sleeps: number[] = [];
  const logs: string[] = [];
  const used: number[] = [];
  const clock = {
    now: () => now,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      now += ms;
      await new Promise((r) => setImmediate(r)); // let in-flight calls finish
    },
  };
  const pool = new KeyPool<number>({
    keys: () => keys,
    createClient: (key) => keys.indexOf(key) + 1, // the fake client is just the key's position
    limits: () => ({ ...geminiLimits(), requestsPerMinute: 100, concurrency: 10, ...overrides }),
    clock,
    store,
    log: (m) => logs.push(m),
    random: () => 0,
  });
  /** Runs one call; `failures` maps a key position to the error it throws. */
  const call = (failures: Record<number, () => Error> = {}, model = 'm') =>
    pool.run(model, async (n) => {
      used.push(n);
      if (failures[n]) throw failures[n]();
      return `answer from No ${n}`;
    });
  return { pool, call, used, sleeps, logs, advance: (ms: number) => (now += ms) };
}

test('keys are used in turn, one per call', async () => {
  const { call, used } = setup();
  for (let i = 0; i < 7; i++) await call();
  assert.deepEqual(used, [1, 2, 3, 1, 2, 3, 1]);
});

test('429 sets the key aside and the same call succeeds on the next key', async () => {
  const { call, used } = setup();
  assert.equal(await call({ 1: dailyQuota }), 'answer from No 2');
  assert.deepEqual(used, [1, 2]);
  used.length = 0;
  for (let i = 0; i < 4; i++) await call();
  assert.ok(!used.includes(1), 'key No 1 stays set aside');
});

test('a per-minute 429 uses the retry delay; a daily one lasts until Pacific midnight', async () => {
  const { call, used, advance } = setup();
  await call({ 1: minuteQuota });
  used.length = 0;
  advance(29_000);
  for (let i = 0; i < 3; i++) await call();
  assert.ok(!used.includes(1));
  advance(2_000);
  for (let i = 0; i < 3; i++) await call();
  assert.ok(used.includes(1), 'back after 30s');

  const day = setup();
  await day.call({ 1: dailyQuota });
  day.advance(12 * 3600_000); // 23:00 Pacific
  day.used.length = 0;
  for (let i = 0; i < 3; i++) await day.call();
  assert.ok(!day.used.includes(1));
  day.advance(3600_000 + 1000);
  for (let i = 0; i < 3; i++) await day.call();
  assert.ok(day.used.includes(1), 'back after midnight');
});

test('quota cooldowns are per model; a rejected key is set aside for every model', async () => {
  const { call, used } = setup();
  await call({ 1: dailyQuota }, 'm');
  await call({}, 'other'); // cursor is on 3
  await call({}, 'other');
  assert.deepEqual(used.slice(-2), [3, 1]);

  const rejected = setup();
  await rejected.call({ 1: badKey }, 'm');
  rejected.used.length = 0;
  for (let i = 0; i < 4; i++) await rejected.call({}, 'other');
  assert.ok(!rejected.used.includes(1));
});

test('403 also counts as a rejected key', async () => {
  const { call, used } = setup();
  await call({ 1: () => apiError(403, { code: 403, status: 'PERMISSION_DENIED' }) });
  assert.deepEqual(used, [1, 2]);
});

test('500, 503, 504 and timeouts are retried with growing delays without setting the key aside', async () => {
  for (const make of [
    () => apiError(500, {}),
    () => apiError(503, { status: 'UNAVAILABLE' }),
    () => apiError(504, {}),
    () => Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }),
  ]) {
    const { pool, used, sleeps, logs, call } = setup();
    let failures = 2;
    const value = await pool.run('m', async (n) => {
      used.push(n);
      if (failures-- > 0) throw make();
      return 'ok';
    });
    assert.equal(value, 'ok');
    assert.deepEqual(used, [1, 1, 1], 'same key');
    assert.deepEqual(sleeps, [1000, 2000]);
    assert.equal(logs.length, 0, 'nothing set aside');
    used.length = 0;
    await call();
    await call();
    await call();
    assert.ok(used.includes(1));
  }
});

test('temporary errors give up after the retry limit and respect a deadline', async () => {
  const limited = setup();
  await assert.rejects(limited.call({ 1: () => apiError(503, {}) }), /503|error/);
  assert.deepEqual(limited.used, [1, 1, 1, 1]);
  assert.deepEqual(limited.sleeps, [1000, 2000, 4000]);

  const late = setup();
  await assert.rejects(late.pool.run('m', async () => Promise.reject(apiError(503, {})), { deadline: START + 1500 }));
  assert.deepEqual(late.sleeps, [1000]);
});

test('an ordinary 400 passes through unchanged and never rotates', async () => {
  const { pool, used, sleeps } = setup();
  const original = apiError(400, { code: 400, status: 'INVALID_ARGUMENT', message: 'Unknown field.' });
  await assert.rejects(
    pool.run('m', async (n) => {
      used.push(n);
      throw original;
    }),
    (err) => err === original
  );
  assert.deepEqual(used, [1]);
  assert.equal(sleeps.length, 0);
  assert.equal(classifyError(apiError(404, {})).kind, 'other');
  assert.equal(classifyError(apiError(402, {})).kind, 'other');
});

test('Interactions API error shape is recognised', () => {
  const shaped = (status: number, code: string) => Object.assign(new Error('x'), { status, error: { code, message: 'm' } });
  assert.equal(classifyError(shaped(429, 'quota_exceeded')).kind, 'daily');
  assert.equal(classifyError(shaped(429, 'rate_limit_exceeded')).kind, 'minute');
  assert.equal(classifyError(shaped(401, 'authentication')).kind, 'rejected');
});

test('when every key is spent there is one clear error with the earliest return time', async () => {
  const { call, used } = setup();
  await assert.rejects(call({ 1: minuteQuota, 2: dailyQuota, 3: dailyQuota }), (err) => {
    assert.ok(err instanceof AllKeysSpentError);
    assert.equal(err.message, 'All 3 Gemini keys are used up, earliest back at 18:00 UTC.');
    assert.equal(err.earliest, START + 30_000);
    return true;
  });
  used.length = 0;
  await assert.rejects(call(), AllKeysSpentError);
  assert.equal(used.length, 0, 'no request is sent');
});

test('the limiter spreads a burst and waits when every key is at its rate', async () => {
  const { call, used, sleeps } = setup({ requestsPerMinute: 2 });
  for (let i = 0; i < 6; i++) await call();
  assert.deepEqual(used, [1, 2, 3, 1, 2, 3]);
  assert.equal(sleeps.length, 0);
  await call();
  assert.deepEqual(sleeps, [60_000]);
});

test('concurrency is limited per key', async () => {
  const { pool } = setup({ concurrency: 1 }, KEYS.slice(0, 2));
  let running = 0;
  let peak = 0;
  const slow = () =>
    pool.run('m', async () => {
      peak = Math.max(peak, ++running);
      await new Promise((r) => setImmediate(r));
      running--;
      return 1;
    });
  await Promise.all([slow(), slow(), slow(), slow(), slow()]);
  assert.equal(peak, 2);
});

test('cooldowns are shared through the store, keyed by hash', async () => {
  let saved: Record<string, number> = {};
  const store: CooldownStore = { load: async () => saved, save: async (c) => void (saved = { ...c }) };
  await setup({}, KEYS, store).call({ 1: dailyQuota });
  const second = setup({}, KEYS, store);
  await second.call();
  assert.deepEqual(second.used, [2]);
  assert.ok(!JSON.stringify(saved).includes('SECRET'));
});

test('no key text reaches any output', async () => {
  const { pool, logs, call } = setup();
  const printed: string[] = [];
  const originals = [console.log, console.error];
  console.log = console.error = (...a: unknown[]) => void printed.push(a.join(' '));
  const messages: string[] = [];
  try {
    await call({ 1: badKey });
    await pool.run('m', async () => Promise.reject(new Error(`bad request for ${KEYS[1]}`))).catch((e) => messages.push(e.message));
    await call({ 1: dailyQuota, 2: dailyQuota, 3: dailyQuota }).catch((e) => messages.push(e.message));
  } finally {
    [console.log, console.error] = originals;
  }
  assert.ok(logs.length > 0);
  assert.ok(![...logs, ...messages, ...printed].join(' ').includes('SECRET'));
  assert.ok(logs.every((l) => /key No \d/.test(l)));
});

test('keys come from GEMINI_API_KEYS, falling back to the single key', () => {
  const a = 'first-key-000000';
  const b = 'second-key-11111';
  assert.deepEqual(geminiKeys({ GEMINI_API_KEYS: ` ${a}, ${b} ,`, GEMINI_API_KEY: 'ignored-key-9999' }), [a, b]);
  assert.deepEqual(geminiKeys({ GEMINI_API_KEY: a }), [a]);
  assert.deepEqual(geminiKeys({ GEMINI_API_KEY1: b, GEMINI_API_KEY: a }), [a, b]);
});

test('Pacific midnight', () => {
  assert.equal(nextPacificMidnight(START), Date.UTC(2026, 5, 16, 7, 0, 0));
});
