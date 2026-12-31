// One key per video: rotation order with failover. Uses a temporary folder, no real API calls.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { geminiLimits } from '../src/lib/gemini-limits';
import { KeyPool } from '../src/lib/gemini-pool';
import { nextVideoKey } from '../src/lib/gemini-rotation';

test('each video takes the next key, wrapping around', async () => {
  for (const name of Object.keys(process.env)) if (name.startsWith('GEMINI_API_KEY') || name === 'BUCKET_NAME') delete process.env[name];
  process.env.AWS_EXECUTION_ENV = 'test'; // keeps the counter in a temporary folder
  process.env.GEMINI_API_KEYS = [1, 2, 3, 4, 5].map((n) => `fake-key-number-${n}`).join(',');
  fs.mkdirSync('/tmp/snow-studio/accounts', { recursive: true });
  fs.writeFileSync('/tmp/snow-studio/accounts/gemini-rotation.json', JSON.stringify({ next: 3 }));
  const taken: number[] = [];
  for (let i = 0; i < 6; i++) taken.push(await nextVideoKey());
  assert.deepEqual(taken, [3, 4, 5, 1, 2, 3]);
});

test('all calls for one video stay on its key, and fail over when it runs out', async () => {
  const keys = ['aaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbb', 'ccccccccccccccc'];
  const used: number[] = [];
  const pool = new KeyPool<number>({
    keys: () => keys,
    createClient: (k) => keys.indexOf(k) + 1,
    limits: () => ({ ...geminiLimits(), requestsPerMinute: 100, concurrency: 10 }),
    clock: { now: () => Date.UTC(2026, 0, 1), sleep: async () => undefined },
  });
  for (let i = 0; i < 4; i++) await pool.run('m', async (n) => used.push(n), { preferred: 3 });
  assert.deepEqual(used, [3, 3, 3, 3]);
  used.length = 0;
  await pool.run(
    'm',
    async (n) => {
      used.push(n);
      if (n === 3) throw Object.assign(new Error('quota PerDay'), { status: 429 });
    },
    { preferred: 3 }
  );
  assert.deepEqual(used, [3, 1]);
});
