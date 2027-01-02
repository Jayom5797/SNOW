// Standalone check: does each stored Kiro key answer? Touches no Snow code and no job.
// It starts one throwaway task from the existing worker task definition (the Kiro CLI and the key list live there),
// with its command replaced by a tiny script. The script tries each key on its own with a one-word prompt on the
// cheapest model and prints one line per key: the number, ok or not, the error text, seconds, credits. Key values are
// never printed (anything shaped like a key is masked). Run: node scripts/kiro-key-check.mjs
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REGION = 'us-east-1';
const STACK = 'snow-film-engine';
const CLUSTER = 'snow-film';
const TASK_DEF = 'snow-film-worker';
const LOG_GROUP = '/ecs/snow-film-worker';
const env = { ...process.env, AWS_PAGER: '', AWS_DEFAULT_REGION: REGION };

function aws(args) {
  const r = spawnSync('aws', args, { encoding: 'utf8', env });
  if (r.status !== 0) throw new Error(`aws ${args.slice(0, 3).join(' ')} failed: ${(r.stderr || r.stdout).slice(0, 300)}`);
  return r.stdout.trim() ? JSON.parse(r.stdout) : {};
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// what runs inside the task (plain Node, no dependencies)
const INSIDE = String.raw`
const { spawn } = require('node:child_process');
const keys = (process.env.KIRO_API_KEYS || '').split(',').map((k) => k.trim()).filter(Boolean);
const mask = (s) => String(s || '').replace(/ksk_[A-Za-z0-9_-]{8,}/g, '[key]').replace(/\s+/g, ' ').slice(0, 240);
console.log('KEYCHECK ' + JSON.stringify({ keys: keys.length }));
function one(key) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const env = { PATH: process.env.PATH, HOME: process.env.HOME, NO_COLOR: '1', TERM: 'dumb', CI: 'true', KIRO_API_KEY: key };
    const child = spawn('kiro-cli', ['chat', '--v3', '--no-interactive', '--output-format', 'stream-json', '--model', 'claude-haiku-5.5', 'Reply with the single word OK'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 90000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, error: mask(e.message) }); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let credits = 0, text = null, runError = null;
      for (const line of out.split('\n')) {
        const t = line.trim();
        if (!t.startsWith('{')) continue;
        try {
          const r = JSON.parse(t);
          if (r.type === 'metadata') for (const u of (r.data && r.data.meteringUsage) || []) credits += Number(u.value) || 0;
          if (r.type === 'runFinished') text = r.data && r.data.finalText;
          if (r.type === 'runError') runError = r.data || {};
        } catch (e) { /* not json */ }
      }
      const seconds = Math.round((Date.now() - t0) / 100) / 10;
      if (runError || text === null) resolve({ ok: false, errorType: runError && runError.errorType, error: mask((runError && runError.message) || err.trim().split('\n').pop() || 'exit ' + code), seconds, credits });
      else resolve({ ok: true, answer: mask(text).slice(0, 40), seconds, credits: Math.round(credits * 10000) / 10000 });
    });
  });
}
(async () => {
  for (let i = 0; i < keys.length; i++) {
    const r = await one(keys[i]);
    console.log('KEYCHECK ' + JSON.stringify({ n: i + 1, ...r }));
  }
  console.log('KEYCHECK done');
})();
`;

async function main() {
  const who = aws(['sts', 'get-caller-identity']);
  if (who.Account !== '700640308663') throw new Error(`wrong AWS account ${who.Account}`);
  const stack = aws(['cloudformation', 'describe-stacks', '--stack-name', STACK]).Stacks[0];
  const subnets = stack.Parameters.find((p) => p.ParameterKey === 'SubnetIds').ParameterValue;
  const sg = aws(['cloudformation', 'describe-stack-resources', '--stack-name', STACK, '--logical-resource-id', 'SecurityGroup']).StackResources[0].PhysicalResourceId;

  const dir = mkdtempSync(path.join(os.tmpdir(), 'kiro-key-check-'));
  const overrides = path.join(dir, 'overrides.json');
  const network = path.join(dir, 'network.json');
  writeFileSync(overrides, JSON.stringify({ containerOverrides: [{ name: 'worker', command: ['node', '-e', INSIDE] }] }));
  writeFileSync(network, JSON.stringify({ awsvpcConfiguration: { subnets: subnets.split(','), securityGroups: [sg], assignPublicIp: 'ENABLED' } }));
  const run = aws(['ecs', 'run-task', '--cluster', CLUSTER, '--task-definition', TASK_DEF, '--launch-type', 'FARGATE', '--count', '1', '--network-configuration', `file://${network}`, '--overrides', `file://${overrides}`, '--tags', 'key=project,value=snow-v2', 'key=component,value=film-engine', 'key=kind,value=key-check']);
  rmSync(dir, { recursive: true, force: true });
  if (!run.tasks?.length) throw new Error(`no task started: ${JSON.stringify(run.failures).slice(0, 300)}`);
  const taskArn = run.tasks[0].taskArn;
  const taskId = taskArn.split('/').pop();
  console.log(`task ${taskId} started; trying each key with a one-word prompt...`);

  let status = '';
  for (let i = 0; i < 60; i++) {
    await sleep(10_000);
    const t = aws(['ecs', 'describe-tasks', '--cluster', CLUSTER, '--tasks', taskArn]).tasks[0];
    status = t?.lastStatus ?? '';
    if (status === 'STOPPED') break;
  }
  if (status !== 'STOPPED') {
    aws(['ecs', 'stop-task', '--cluster', CLUSTER, '--task', taskArn]);
    throw new Error('the check did not finish in 10 minutes; the task was stopped');
  }
  await sleep(4000);
  const ev = aws(['logs', 'get-log-events', '--log-group-name', LOG_GROUP, '--log-stream-name', `worker/worker/${taskId}`, '--start-from-head']);
  const lines = (ev.events ?? []).map((e) => e.message.trim()).filter((m) => m.startsWith('KEYCHECK'));
  const results = [];
  let count = null;
  for (const l of lines) {
    const body = l.slice('KEYCHECK'.length).trim();
    if (body === 'done') continue;
    const j = JSON.parse(body);
    if (j.keys !== undefined) count = j.keys;
    else results.push(j);
  }
  if (!lines.length) throw new Error('the task printed no key results; check the log stream worker/worker/' + taskId);
  console.log(`\nkeys in the worker: ${count}`);
  for (const r of results) {
    console.log(`  key ${r.n}: ${r.ok ? `WORKS (answered "${r.answer}", ${r.seconds} s, ${r.credits} credits)` : `REFUSED (${r.errorType ?? 'error'}: ${r.error})`}`);
  }
  const working = results.filter((r) => r.ok).length;
  console.log(`\n${working} of ${results.length} keys answer.`);
  process.exit(working ? 0 : 1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(2);
});
