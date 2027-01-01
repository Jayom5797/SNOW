// Snow film worker entry. One task runs one job, then exits.
// It gets JOB_ID and CALLBACK_BASE as plain settings and JOB_TOKEN, a token that is valid for this one job only.
// Tasks that call Kiro also get KIRO_API_KEYS as a secret. The task holds no AWS credentials:
// everything goes through the Snow API, and files go out through presigned upload links.
import { runCollect } from './collect.mjs';
import { runDirector } from './director.mjs';
import { runKit } from './kit.mjs';
import { runProbe } from './probe.mjs';
import { runMux, runRender } from './render.mjs';

const { JOB_ID, CALLBACK_BASE, JOB_TOKEN, KIRO_API_KEYS = '' } = process.env;
const keys = KIRO_API_KEYS.split(',').map((k) => k.trim()).filter(Boolean);
const UA = 'snow-film-worker/1';

if (!JOB_ID || !CALLBACK_BASE || !JOB_TOKEN) {
  console.error('worker: JOB_ID, CALLBACK_BASE and JOB_TOKEN are required');
  process.exit(2);
}

/** Removes key and token material from anything that leaves this process. */
export function redact(value) {
  const exact = [...keys, JOB_TOKEN].filter((k) => k && k.length >= 8);
  const scrub = (s) => {
    let out = s.replace(/ksk_[A-Za-z0-9_-]{8,}/g, '[redacted-key]');
    for (const k of exact) out = out.split(k).join('[redacted]');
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
        headers: { 'content-type': 'application/json', 'x-film-job-token': JOB_TOKEN, 'user-agent': UA },
        body: JSON.stringify(redact(body)),
        signal: AbortSignal.timeout(25_000),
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
const uploadUrls = (files) => post('/api/film/worker/upload-url', { jobId: JOB_ID, files });
/** Read links for files of this job or of the job it was built from. Missing files are left out. */
const downloadUrls = async (fromJobId, names) => (names.length ? (await post('/api/film/worker/download-url', { jobId: JOB_ID, fromJobId, names })).downloads : []);

async function main() {
  const { job } = await post('/api/film/worker/claim', { jobId: JOB_ID });
  if (!job) throw new Error('job not found');
  await report({ type: 'event', message: `worker started (${job.kind}, ${keys.length} Kiro key${keys.length === 1 ? '' : 's'})` });

  if (job.kind === 'probe') {
    await report({ type: 'result', result: await runProbe({ job, keys, report, redact }) });
    return;
  }
  if (job.kind === 'collect') {
    await report({ type: 'result', result: await runCollect({ job, report, uploadUrls }) });
    return;
  }
  if (job.kind === 'kit') {
    await report({ type: 'result', result: await runKit({ job, keys, report, uploadUrls, downloadUrls }) });
    return;
  }
  if (job.kind === 'film') {
    await report({ type: 'result', result: await runDirector({ job, keys, report, uploadUrls, downloadUrls }) });
    return;
  }
  if (job.kind === 'render') {
    await report({ type: 'result', result: await runRender({ job, report, uploadUrls, downloadUrls }) });
    return;
  }
  if (job.kind === 'mux') {
    await report({ type: 'result', result: await runMux({ job, report, uploadUrls, downloadUrls }) });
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
