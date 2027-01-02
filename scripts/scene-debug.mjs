// Standalone debug: why do scene calls hang? One real scene prompt alone, then six at once. Touches no Snow code and no job.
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
(async () => {
  const { runKiro } = await import('/app/kiro.mjs');
  const { scenePrompt, skillCandidates } = await import('/app/studio.mjs');
  const keys = (process.env.KIRO_API_KEYS || '').split(',').map((k) => k.trim()).filter(Boolean);
  const palette = { bg: '#1a1208', surface: '#15131d', text: '#f4f1ff', muted: '#a9a4bd', accent: '#ffe2a8', accent2: '#ffb347' };
  const chapter = { index: 1, kind: 'fact', duration: 9, data: { heading: 'The server replays every battle', text: 'Your browser reports how the raid went. The server replays it.', source: 'README.md, line 58', highlight: [], words: 'Every battle is replayed on the server before loot is paid'.split(' ').map((w, i) => ({ w, t: 0.4 + i * 0.45 })) } };
  const mask = (s) => String(s || '').replace(/ksk_[A-Za-z0-9_-]{8,}/g, '[key]').replace(/\s+/g, ' ').slice(0, 200);
  async function call(label, idx) {
    const prompt = scenePrompt({ chapter, candidates: skillCandidates(chapter, idx), palette, product: 'Ghostlight Isles' });
    const t0 = Date.now();
    const r = await runKiro({ keys, prompt, model: 'claude-sonnet-5.5', cwd: '/tmp', timeoutMs: 150000, step: 'dbg' });
    console.log('SCENEDBG ' + JSON.stringify({ label, promptBytes: Buffer.byteLength(prompt), ok: r.ok, seconds: Math.round((Date.now() - t0) / 100) / 10, credits: r.credits, error: r.ok ? null : mask(r.error), replyChars: r.ok ? String(r.text).length : null, hasCode: r.ok ? /s\.(text|kinetic|glow)/.test(r.text) : null }));
  }
  await call('alone', 1);
  await Promise.all([1, 2, 3, 4, 5, 6].map((i) => call('six-at-once-' + i, i)));
  console.log('SCENEDBG done');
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
    throw new Error('the debug did not finish in 12 minutes; the task was stopped');
  }
  await sleep(4000);
  const ev = aws(['logs', 'get-log-events', '--log-group-name', LOG_GROUP, '--log-stream-name', `worker/worker/${taskId}`, '--start-from-head']);
  const lines = (ev.events ?? []).map((e) => e.message.trim()).filter((m) => m.startsWith('SCENEDBG'));
  const results = [];
  let count = null;
  for (const l of lines) {
    const body = l.slice('SCENEDBG'.length).trim();
    if (body === 'done') continue;
    const j = JSON.parse(body);
    if (j.keys !== undefined) count = j.keys;
    else results.push(j);
  }
  if (!lines.length) throw new Error('the task printed no key results; check the log stream worker/worker/' + taskId);
  console.log('\nscene calls (one real prompt alone, then six at once):');
  for (const r of results) {
    console.log(`  ${r.label}: ${r.ok ? `ANSWERED in ${r.seconds} s, ${r.credits} credits, ${r.replyChars} chars, code ${r.hasCode}` : `FAILED after ${r.seconds} s: ${r.error}`}  (prompt ${r.promptBytes} bytes)`);
  }
  const working = results.filter((r) => r.ok).length;
  console.log(`\n${working} of ${results.length} calls answered.`);
  process.exit(working ? 0 : 1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(2);
});
