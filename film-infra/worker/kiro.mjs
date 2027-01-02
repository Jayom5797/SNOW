// Runs one Kiro CLI call for the film engine, following what Phase 1 measured:
//  - stream-json output, credits summed from metadata.meteringUsage (the text-mode line rounds to 0.00)
//  - images are passed as paths in the prompt; NO tool is trusted, so repository text in the prompt cannot make
//    Kiro read files or run commands (with --trust-tools=read a canary file leaked in a test)
//  - an empty working folder that holds only this call's inputs
//  - only the Kiro key in the environment; a throttled key rests and the next one is tried
import { spawn } from 'node:child_process';

const resting = new Map();
// answers that mean this key cannot be used: over its limit, out of credits, refused or unknown
const DEAD_KEY = /overage|limit ?reached|quota|insufficient|out of credits|unauthor|forbidden|invalid.{0,20}(key|token)|expired|access ?denied|not ?authorized|-32000/i;
let turn = 0;

function pickKey(keys) {
  const now = Date.now();
  for (let i = 0; i < keys.length; i++) {
    const k = keys[(turn + i) % keys.length];
    if ((resting.get(k) ?? 0) <= now) {
      turn = (turn + i + 1) % keys.length;
      return k;
    }
  }
  return null;
}

function once({ prompt, model, key, cwd, timeoutMs }) {
  const started = Date.now();
  return new Promise((resolve) => {
    const env = { PATH: process.env.PATH, HOME: process.env.HOME, NO_COLOR: '1', TERM: 'dumb', CI: 'true', KIRO_API_KEY: key };
    // Image paths are read only when the prompt is the positional argument (Phase 1 and the first kit run showed that
    // a piped prompt left the images unread). Linux caps one argument at 128 KB, so only very long prompts use stdin.
    const positional = Buffer.byteLength(prompt) < 120_000;
    const args = ['chat', '--v3', '--no-interactive', '--output-format', 'stream-json', ...(model ? ['--model', model] : []), ...(positional ? [prompt] : [])];
    const child = spawn('kiro-cli', args, { cwd, env, stdio: [positional ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ ok: false, error: String(e), credits: 0, seconds: 0 });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      let credits = 0;
      let finalText = null;
      let runError = null;
      for (const line of out.split('\n')) {
        const t = line.trim();
        if (!t.startsWith('{')) continue;
        let r;
        try {
          r = JSON.parse(t);
        } catch {
          continue;
        }
        if (r.type === 'metadata') for (const u of r.data?.meteringUsage ?? []) credits += Number(u.value) || 0;
        if (r.type === 'runFinished') finalText = r.data?.finalText ?? null;
        if (r.type === 'runError') runError = r.data ?? {};
      }
      const seconds = Math.round((Date.now() - started) / 100) / 10;
      if (runError || code !== 0 || finalText === null) {
        resolve({ ok: false, error: runError?.message ?? (err.trim().split('\n').pop() || `exit ${code}`), errorType: runError?.errorType ?? null, credits, seconds });
      } else resolve({ ok: true, text: finalText, credits, seconds });
    });
    if (!positional) child.stdin.end(prompt);
  });
}

/**
 * Runs a prompt, retrying once on another key when one is throttled. Returns { ok, text?, error?, credits, seconds, model }.
 * `onUsage` is called after every attempt with its credits, so the caller can record them and stop at a cap.
 */
export async function runKiro({ keys, prompt, model, cwd, timeoutMs = 240_000, onUsage = async () => true, step = 'kiro' }) {
  if (!keys.length) return { ok: false, error: 'No Kiro key is available.', credits: 0, seconds: 0 };
  let total = 0;
  let last = null;
  // one try per key at most (and at least three): a key that is throttled, over its limit or refused is set aside and the next is used
  for (let attempt = 0; attempt < Math.max(3, keys.length); attempt++) {
    const key = pickKey(keys);
    if (!key) return { ok: false, error: last ? `Every Kiro key is set aside. Last answer: ${last}` : 'Every Kiro key is set aside.', credits: total, seconds: 0, model };
    const r = await once({ prompt, model, key, cwd, timeoutMs });
    total += r.credits;
    const go = await onUsage({ step, model: model ?? null, credits: Math.round(r.credits * 100000) / 100000, seconds: r.seconds });
    if (r.ok) return { ...r, credits: total, model };
    const why = `${r.errorType ?? ''} ${r.error}`;
    last = String(r.error ?? '').slice(0, 160);
    if (/thrott/i.test(why)) {
      resting.set(key, Date.now() + 60_000);
      if (go === false) return { ...r, credits: total, model };
      continue;
    }
    if (DEAD_KEY.test(why)) {
      // the monthly limit or a bad key does not heal during a film: set it aside for the rest of this worker's life
      resting.set(key, Date.now() + 6 * 3600_000);
      if (go === false) return { ...r, credits: total, model };
      continue;
    }
    return { ...r, credits: total, model };
  }
  return { ok: false, error: `Kiro did not answer on any key. Last answer: ${last}`, credits: total, seconds: 0, model };
}

/** How many keys are set aside right now (throttled, over the limit or refused), never the keys themselves. */
export const keyStatus = (keys) => ({ total: keys.length, setAside: keys.filter((k) => (resting.get(k) ?? 0) > Date.now()).length });

/** Pulls the first JSON object or array out of a reply (models sometimes wrap it in text or a code fence). */
export function extractJson(text) {
  if (typeof text !== 'string') return null;
  const fence = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = fence ? fence[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) return null;
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  if (end <= start) return null;
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    return null;
  }
}
