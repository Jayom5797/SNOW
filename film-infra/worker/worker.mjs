// Snow film worker entry. One task runs one job, then exits.
// It gets JOB_ID and CALLBACK_BASE as plain settings, and WORKER_TOKEN and KIRO_API_KEYS as secrets.
// It holds no AWS credentials. Everything goes through the Snow API with the worker token.
import { runProbe } from './probe.mjs';

const { JOB_ID, CALLBACK_BASE, WORKER_TOKEN, KIRO_API_KEYS = '' } = process.env;
const keys = KIRO_API_KEYS.split(',').map((k) => k.trim()).filter(Boolean);
const UA = 'snow-film-worker/1';

if (!JOB_ID || !CALLBACK_BASE || !WORKER_TOKEN) {
  console.error('worker: JOB_ID, CALLBACK_BASE and WORKER_TOKEN are required');
  process.exit(2);
}

/** Removes key material from anything that leaves this process. */
export function redact(value) {
  const exact = keys.filter((k) => k.length >= 8);
  const scrub = (s) => {
    let out = s.replace(/ksk_[A-Za-z0-9_-]{8,}/g, '[redacted-key]');
    for (const k of exact) out = out.split(k).join('[redacted-key]');
    return out;
  };
  const walk = (v) => {
    if (typeof v === 'string') return scrub(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(value);
}

async function post(path, body) {
  let last;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(`${CALLBACK_BASE}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-film-token': WORKER_TOKEN, 'user-agent': UA },
        body: JSON.stringify(redact(body)),
        signal: AbortSignal.timeout(20_000),
      });
      const text = await res.text();
      if (res.ok) return text ? JSON.parse(text) : {};
      last = new Error(`${path} answered ${res.status}: ${text.slice(0, 200)}`);
      if (res.status >= 400 && res.status < 500 && res.status !== 429) break;
    } catch (err) {
      last = err;
    }
    await new Promise((r) => setTimeout(r, 1000 * attempt));
  }
  throw last ?? new Error(`${path} failed`);
}

const report = (body) => post('/api/film/worker/report', { jobId: JOB_ID, ...body });

async function main() {
  const { job } = await post('/api/film/worker/claim', { jobId: JOB_ID });
  if (!job) throw new Error('job not found');
  await report({ type: 'event', message: `worker started (${keys.length} Kiro key${keys.length === 1 ? '' : 's'})` });

  if (job.kind === 'probe') {
    const result = await runProbe({ job, keys, report, redact });
    await report({ type: 'result', result });
    return;
  }
  throw new Error(`unknown job kind: ${job.kind}`);
}

main().then(
  () => process.exit(0),
  async (err) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error('worker failed:', redact(message));
    try {
      await report({ type: 'error', message });
    } catch {
      // nothing more to do; the watchdog will stop this task if it hangs
    }
    process.exit(1);
  }
);
