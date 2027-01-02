#!/usr/bin/env node
// Film engine infrastructure. Uses only Node built-ins and the AWS CLI (no npm install, no Docker).
//
//   node scripts/film-infra.mjs secrets [--rotate-token]   store Kiro keys (from .env) and the worker token in SSM
//   node scripts/film-infra.mjs deploy                     create or update the stack
//   node scripts/film-infra.mjs build                      build and push the worker image in CodeBuild
//   node scripts/film-infra.mjs link-amplify <admin-email> set the Amplify variables for snow-v2 production
//   node scripts/film-infra.mjs probe [--credits N]        run the Kiro probe on a worker and print the result
//   node scripts/film-infra.mjs collect <repoUrl> [liveUrl]   read a public repo and capture a live site, download the results
//   node scripts/film-infra.mjs status                     stack, tasks, everything tagged project=snow-v2,component=film-engine
//   node scripts/film-infra.mjs destroy --yes              delete everything this script created
//
// Every resource is tagged project=snow-v2, component=film-engine. Nothing here prints a key or token.
import { spawnSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ACCOUNT = '700640308663';
const REGION = 'us-east-1';
const STACK = 'snow-film-engine';
const AMPLIFY_APP = 'snow-v2';
const DATA_BUCKET = 'snow-v2-data-700640308663';
const DATA_PREFIX = 'production/';
const PARAM_KEYS = '/snow-film/kiro-keys';
const PARAM_TOKEN = '/snow-film/worker-token';
const TAGS = { project: 'snow-v2', component: 'film-engine' };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const [cmd, ...rest] = process.argv.slice(2);
const flag = (name) => rest.includes(`--${name}`);
const flagValue = (name) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};

function aws(args, { json = true, input, allowFail = false, region = true } = {}) {
  const full = [...args, ...(region ? ['--region', REGION] : []), ...(json ? ['--output', 'json'] : [])];
  const r = spawnSync('aws', full, { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, AWS_PAGER: '' } });
  if (r.status !== 0) {
    if (allowFail) return null;
    throw new Error(`aws ${args.slice(0, 2).join(' ')} failed: ${(r.stderr || r.stdout || '').trim().slice(0, 600)}`);
  }
  if (!json) return r.stdout;
  return r.stdout.trim() ? JSON.parse(r.stdout) : {};
}

function guardAccount() {
  const r = spawnSync('aws', ['sts', 'get-caller-identity', '--query', 'Account', '--output', 'text'], { encoding: 'utf8' });
  const account = (r.stdout || '').trim();
  if (account !== ACCOUNT) {
    console.error(`Refusing to run: AWS account is "${account || 'unknown'}", expected ${ACCOUNT}.`);
    process.exit(2);
  }
}

const outputs = () => {
  const stack = aws(['cloudformation', 'describe-stacks', '--stack-name', STACK], { allowFail: true });
  const list = stack?.Stacks?.[0]?.Outputs ?? [];
  return Object.fromEntries(list.map((o) => [o.OutputKey, o.OutputValue]));
};

function ssmExists(name) {
  const r = aws(['ssm', 'describe-parameters', '--parameter-filters', `Key=Name,Values=${name}`], { allowFail: true });
  return Boolean(r?.Parameters?.length);
}

function putSecret(name, value) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'film-secret-'));
  const file = path.join(dir, 'v');
  try {
    writeFileSync(file, value, { mode: 0o600 });
    const exists = ssmExists(name);
    aws(['ssm', 'put-parameter', '--name', name, '--type', 'SecureString', '--value', `file://${file}`, ...(exists ? ['--overwrite'] : ['--tags', ...Object.entries(TAGS).map(([k, v]) => `Key=${k},Value=${v}`)])], { json: false });
    if (exists) aws(['ssm', 'add-tags-to-resource', '--resource-type', 'Parameter', '--resource-id', name, '--tags', ...Object.entries(TAGS).map(([k, v]) => `Key=${k},Value=${v}`)], { json: false });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function getSecret(name) {
  const r = aws(['ssm', 'get-parameter', '--name', name, '--with-decryption'], { allowFail: true });
  return r?.Parameter?.Value ?? null;
}

function readEnvKeys() {
  const file = path.join(ROOT, '.env');
  if (!existsSync(file)) throw new Error('.env not found');
  const found = [];
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    // any number of keys: KIRO_API_KEY, KIRO_API_KEY2, KIRO_API_KEY_3, ...
    const m = /^\s*(?:export\s+)?KIRO_API_KEY_?(\d*)\s*=(.*)$/.exec(line);
    if (!m) continue;
    const value = m[2].trim().replace(/^["']|["']$/g, '');
    if (value) found.push([Number(m[1] || 0), value]);
  }
  found.sort((a, b) => a[0] - b[0]);
  return [...new Set(found.map(([, v]) => v))];
}

function failureEvents() {
  const r = aws(['cloudformation', 'describe-stack-events', '--stack-name', STACK], { allowFail: true });
  return (r?.StackEvents ?? [])
    .filter((e) => /FAILED/.test(e.ResourceStatus ?? '') && e.ResourceStatusReason)
    .slice(0, 6)
    .map((e) => `  ${e.LogicalResourceId}: ${e.ResourceStatusReason}`);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  guardAccount();

  if (cmd === 'secrets') {
    const keys = readEnvKeys();
    if (!keys.length) throw new Error('No KIRO_API_KEY in .env');
    putSecret(PARAM_KEYS, keys.join(','));
    if (flag('rotate-token') || !ssmExists(PARAM_TOKEN)) putSecret(PARAM_TOKEN, randomBytes(32).toString('base64url'));
    console.log(`stored ${keys.length} Kiro key(s) in ${PARAM_KEYS} and the worker token in ${PARAM_TOKEN} (values not shown)`);
    return;
  }

  if (cmd === 'deploy') {
    const vpc = aws(['ec2', 'describe-vpcs', '--filters', 'Name=isDefault,Values=true']).Vpcs?.[0]?.VpcId;
    if (!vpc) throw new Error('No default VPC.');
    const subnets = aws(['ec2', 'describe-subnets', '--filters', `Name=vpc-id,Values=${vpc}`, 'Name=default-for-az,Values=true']).Subnets.filter((s) => s.MapPublicIpOnLaunch).map((s) => s.SubnetId);
    if (!subnets.length) throw new Error('No public subnets in the default VPC.');
    console.log(`default VPC ${vpc}, ${subnets.length} public subnets`);
    const r = spawnSync('aws', ['cloudformation', 'deploy', '--region', REGION, '--stack-name', STACK, '--template-file', path.join(ROOT, 'film-infra', 'template.yaml'), '--capabilities', 'CAPABILITY_IAM', '--no-fail-on-empty-changeset', '--parameter-overrides', `VpcId=${vpc}`, `SubnetIds=${subnets.join(',')}`, 'MaxRunningTasks=12', 'WorkerCpu=4096', 'WorkerMemory=8192', '--tags', ...Object.entries(TAGS).map(([k, v]) => `${k}=${v}`)], { encoding: 'utf8', env: { ...process.env, AWS_PAGER: '' } });
    console.log((r.stdout || '').trim());
    if (r.status !== 0) {
      console.error((r.stderr || '').trim().slice(0, 1200));
      const events = failureEvents();
      if (events.length) console.error(`failed resources:\n${events.join('\n')}`);
      process.exit(1);
    }
    const o = outputs();
    console.log(`stack ready. Dispatch URL: ${o.DispatchUrl}\nRepository: ${o.RepositoryUri}`);
    return;
  }

  if (cmd === 'build') {
    const o = outputs();
    if (!o.SourceBucket) throw new Error('Deploy the stack first.');
    const dir = mkdtempSync(path.join(os.tmpdir(), 'film-build-'));
    const zip = path.join(dir, 'worker.zip');
    const workerDir = path.join(ROOT, 'film-infra', 'worker');
    // The worker folder plus the film engine, which lives in public/film-engine/ so the site can use it too.
    const stage = path.join(dir, 'src');
    cpSync(workerDir, stage, { recursive: true, filter: (p) => !p.includes(`${path.sep}node_modules`) });
    cpSync(path.join(ROOT, 'public', 'film-engine', 'engine.js'), path.join(stage, 'engine.js'));
    // the Snow skills (designed scenes): the catalog and only the guides it lists as designed scenes
    const skillsSrc = path.join(ROOT, 'snow-skills', 'Snow-PrePeoduction');
    const catalog = JSON.parse(readFileSync(path.join(skillsSrc, 'catalog.json'), 'utf8'));
    const list = Array.isArray(catalog) ? catalog : catalog.skills ?? catalog.entries ?? Object.values(catalog);
    const kept = list.filter((s) => s.route === 'Designed scene');
    mkdirSync(path.join(stage, 'skills'), { recursive: true });
    writeFileSync(path.join(stage, 'skills', 'catalog.json'), JSON.stringify(kept));
    for (const s of kept) {
      const dest = path.join(stage, 'skills', s.path);
      mkdirSync(path.dirname(dest), { recursive: true });
      cpSync(path.join(skillsSrc, s.path), dest);
    }
    console.log(`build stage: ${kept.length} designed-scene skills`);
    const t = spawnSync('tar', ['-a', '-c', '-f', zip, '-C', stage, ...readdirSync(stage)], { encoding: 'utf8' });
    if (t.status !== 0) throw new Error(`zip failed: ${t.stderr}`);
    aws(['s3', 'cp', zip, `s3://${o.SourceBucket}/worker.zip`, '--only-show-errors'], { json: false });
    rmSync(dir, { recursive: true, force: true });
    const started = aws(['codebuild', 'start-build', '--project-name', o.BuildProject]).build.id;
    console.log(`build ${started} started`);
    let last = '';
    for (let i = 0; i < 150; i++) {
      await sleep(10_000);
      const b = aws(['codebuild', 'batch-get-builds', '--ids', started]).builds[0];
      const phase = `${b.currentPhase} (${b.buildStatus})`;
      if (phase !== last) console.log(`  ${phase}`);
      last = phase;
      if (['SUCCEEDED', 'FAILED', 'FAULT', 'STOPPED', 'TIMED_OUT'].includes(b.buildStatus)) {
        if (b.buildStatus !== 'SUCCEEDED') {
          const ev = aws(['logs', 'get-log-events', '--log-group-name', b.logs.groupName, '--log-stream-name', b.logs.streamName, '--limit', '40', '--start-from-head', 'false'], { allowFail: true });
          console.error((ev?.events ?? []).map((e) => e.message.trimEnd()).join('\n'));
          process.exit(1);
        }
        console.log('image pushed');
        return;
      }
    }
    throw new Error('build is taking too long');
  }

  if (cmd === 'link-amplify') {
    const email = rest[0];
    if (!email || !email.includes('@')) throw new Error('Usage: link-amplify <admin-email>');
    const o = outputs();
    if (!o.DispatchUrl) throw new Error('Deploy the stack first.');
    const token = getSecret(PARAM_TOKEN);
    if (!token) throw new Error('Run secrets first.');
    const env = { ...process.env, AWS_PAGER: '', CI: 'true' };
    const set = (args, input) => {
      const r = spawnSync('aws', ['amplifygen3', 'var', 'set', ...args, '--app', AMPLIFY_APP, '-e', 'production'], { encoding: 'utf8', input, env });
      if (r.status !== 0) throw new Error(`var set ${args[0]} failed: ${(r.stderr || r.stdout).slice(0, 300)}`);
    };
    set(['FILM_WORKER_TOKEN', '--secret'], `${token}\n`);
    set(['FILM_DISPATCH_URL', o.DispatchUrl]);
    set(['FILM_ADMIN_EMAILS', email.toLowerCase()]);
    console.log('set FILM_WORKER_TOKEN (secret), FILM_DISPATCH_URL, FILM_ADMIN_EMAILS on snow-v2 production. Push to jayom to deploy them.');
    return;
  }

  if (cmd === 'probe') {
    const o = outputs();
    const token = getSecret(PARAM_TOKEN);
    if (!o.DispatchUrl || !token) throw new Error('Deploy the stack and store secrets first.');
    const id = `probe-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
    const key = `${DATA_PREFIX}films/${id}/job.json`;
    const now = new Date().toISOString();
    const job = { id, kind: 'probe', status: 'queued', createdAt: now, updatedAt: now, ownerId: 'cli', input: { maxCredits: Number(flagValue('credits') ?? 30), burst: 5 }, events: [], usage: [] };
    const dir = mkdtempSync(path.join(os.tmpdir(), 'film-probe-'));
    const file = path.join(dir, 'job.json');
    writeFileSync(file, JSON.stringify(job));
    aws(['s3', 'cp', file, `s3://${DATA_BUCKET}/${key}`, '--only-show-errors', '--content-type', 'application/json'], { json: false });
    const res = await fetch(o.DispatchUrl, { method: 'POST', headers: { 'content-type': 'application/json', 'x-film-token': token, 'user-agent': 'snow-film-cli/1' }, body: JSON.stringify({ jobId: id, kind: 'probe', callbackBase: 'https://snow-v2.amplify.app' }) });
    const body = await res.text();
    console.log(`dispatch answered ${res.status}: ${body.slice(0, 300)}`);
    if (!res.ok) process.exit(1);
    let shown = 0;
    for (let i = 0; i < 90; i++) {
      await sleep(10_000);
      aws(['s3', 'cp', `s3://${DATA_BUCKET}/${key}`, file, '--only-show-errors'], { json: false, allowFail: true });
      const cur = JSON.parse(readFileSync(file, 'utf8'));
      for (const e of cur.events.slice(shown)) console.log(`  ${e.at.slice(11, 19)} ${e.message}`);
      shown = cur.events.length;
      if (cur.status === 'completed' || cur.status === 'failed') {
        console.log(`status: ${cur.status}${cur.error ? `, error: ${cur.error}` : ''}`);
        writeFileSync(path.join(ROOT, 'docs', `film-probe-${id}.json`), JSON.stringify(cur, null, 2));
        console.log(`full result saved to docs/film-probe-${id}.json`);
        rmSync(dir, { recursive: true, force: true });
        return;
      }
    }
    throw new Error('probe did not finish in 15 minutes');
  }

  if (cmd === 'collect') {
    const refIndex = rest.indexOf('--ref');
    const [repoUrl, liveUrl] = rest.filter((a, i) => !a.startsWith('--') && (refIndex < 0 || i !== refIndex + 1));
    if (!repoUrl && !liveUrl) throw new Error('Usage: collect <repoUrl> [liveUrl]');
    const o = outputs();
    const token = getSecret(PARAM_TOKEN);
    if (!o.DispatchUrl || !token) throw new Error('Deploy the stack and store secrets first.');
    const id = `collect-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
    const key = `${DATA_PREFIX}films/${id}/job.json`;
    const now = new Date().toISOString();
    const ref = flagValue('ref');
    const job = { id, kind: 'collect', status: 'queued', createdAt: now, updatedAt: now, ownerId: 'cli', input: { ...(repoUrl ? { repoUrl } : {}), ...(liveUrl ? { liveUrl } : {}), ...(ref ? { ref } : {}) }, events: [], usage: [] };
    const dir = mkdtempSync(path.join(os.tmpdir(), 'film-collect-'));
    const file = path.join(dir, 'job.json');
    writeFileSync(file, JSON.stringify(job));
    aws(['s3', 'cp', file, `s3://${DATA_BUCKET}/${key}`, '--only-show-errors', '--content-type', 'application/json'], { json: false });
    const res = await fetch(o.DispatchUrl, { method: 'POST', headers: { 'content-type': 'application/json', 'x-film-token': token, 'user-agent': 'snow-film-cli/1' }, body: JSON.stringify({ jobId: id, kind: 'collect', callbackBase: 'https://snow-v2.amplify.app' }) });
    console.log(`dispatch answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    if (!res.ok) process.exit(1);
    let shown = 0;
    for (let i = 0; i < 120; i++) {
      await sleep(10_000);
      aws(['s3', 'cp', `s3://${DATA_BUCKET}/${key}`, file, '--only-show-errors'], { json: false, allowFail: true });
      const cur = JSON.parse(readFileSync(file, 'utf8'));
      for (const e of cur.events.slice(shown)) console.log(`  ${e.at.slice(11, 19)} ${e.message}`);
      shown = cur.events.length;
      if (cur.status === 'completed' || cur.status === 'failed') {
        console.log(`status: ${cur.status}${cur.error ? `, error: ${cur.error}` : ''}`);
        const out = path.join(os.tmpdir(), `film-${id}`);
        aws(['s3', 'sync', `s3://${DATA_BUCKET}/${DATA_PREFIX}films/${id}/`, out, '--only-show-errors'], { json: false, allowFail: true });
        writeFileSync(path.join(out, 'job-result.json'), JSON.stringify(cur, null, 2));
        console.log(`results downloaded to ${out}`);
        rmSync(dir, { recursive: true, force: true });
        return;
      }
    }
    throw new Error('the job did not finish in 20 minutes');
  }

  if (cmd === 'film') {
    // The same job /api/film/new starts: collect, then the server chains the kit job. Waits for both and downloads the kit.
    const refIndex = rest.indexOf('--ref');
    const [repoUrl, liveUrl] = rest.filter((a, i) => !a.startsWith('--') && (refIndex < 0 || i !== refIndex + 1));
    if (!repoUrl) throw new Error('Usage: film <repoUrl> [liveUrl] [--ref branch] [--auto] [--duration 120]');
    const auto = flag('auto');
    const begun = Date.now();
    const o = outputs();
    const token = getSecret(PARAM_TOKEN);
    const id = `collect-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
    const now = new Date().toISOString();
    const job = { id, kind: 'collect', status: 'queued', createdAt: now, updatedAt: now, ownerId: 'cli', input: { repoUrl, ...(liveUrl ? { liveUrl } : {}), ...(flagValue('ref') ? { ref: flagValue('ref') } : {}), autoKit: true, ...(auto ? { autoFilm: true } : {}), durationSec: Number(flagValue('duration') ?? 60), story: {} }, events: [], usage: [] };
    const dir = mkdtempSync(path.join(os.tmpdir(), 'film-run-'));
    const file = path.join(dir, 'job.json');
    writeFileSync(file, JSON.stringify(job));
    aws(['s3', 'cp', file, `s3://${DATA_BUCKET}/${DATA_PREFIX}films/${id}/job.json`, '--only-show-errors', '--content-type', 'application/json'], { json: false });
    const res = await fetch(o.DispatchUrl, { method: 'POST', headers: { 'content-type': 'application/json', 'x-film-token': token, 'user-agent': 'snow-film-cli/1' }, body: JSON.stringify({ jobId: id, kind: 'collect', callbackBase: 'https://snow-v2.amplify.app' }) });
    if (!res.ok) throw new Error(`dispatch answered ${res.status}: ${await res.text()}`);
    const read = (jobId) => {
      aws(['s3', 'cp', `s3://${DATA_BUCKET}/${DATA_PREFIX}films/${jobId}/job.json`, file, '--only-show-errors'], { json: false, allowFail: true });
      return JSON.parse(readFileSync(file, 'utf8'));
    };
    const shown = {};
    const show = (j) => {
      for (const e of j.events.slice(shown[j.id] ?? 0)) console.log(`  ${e.at.slice(11, 19)} [${j.kind}] ${e.message}`);
      shown[j.id] = j.events.length;
    };
    let kitId = null;
    for (let i = 0; i < 180; i++) {
      await sleep(10_000);
      const c = read(id);
      show(c);
      if (c.status === 'failed') throw new Error(`collect failed: ${c.error}`);
      kitId = c.kitJobId ?? null;
      if (!kitId) continue;
      const k = read(kitId);
      show(k);
      if (k.status === 'failed') throw new Error(`kit failed: ${k.error}`);
      if (k.status === 'completed') {
        const out = path.join(os.tmpdir(), `film-${kitId}`);
        aws(['s3', 'sync', `s3://${DATA_BUCKET}/${DATA_PREFIX}films/${kitId}/`, out, '--only-show-errors'], { json: false, allowFail: true });
        console.log(`kit ${kitId} completed after ${Math.round((Date.now() - begun) / 1000)} s; files in ${out}`);
        if (!auto) {
          rmSync(dir, { recursive: true, force: true });
          return;
        }
        // Auto: the server starts the film from the kit; follow it to the end, timing the whole run
        let filmId = null;
        for (let w = 0; w < 30 && !filmId; w++) {
          filmId = read(kitId).filmJobId ?? null;
          if (!filmId) await sleep(5000);
        }
        if (!filmId) throw new Error('Auto: the film did not start after the kit');
        console.log(`film ${filmId} started by the server`);
        await waitForFilm(filmId, begun, dir);
        return;
      }
    }
    throw new Error('the film did not finish in 30 minutes');
  }

  if (cmd === 'kit') {
    // Builds only the kit again from an existing collect job (no new capture).
    const sourceJobId = rest[0];
    if (!/^collect-[A-Za-z0-9_-]+$/.test(sourceJobId ?? '')) throw new Error('Usage: kit <collectJobId>');
    const o = outputs();
    const token = getSecret(PARAM_TOKEN);
    const id = `kit-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
    const now = new Date().toISOString();
    const job = { id, kind: 'kit', status: 'queued', createdAt: now, updatedAt: now, ownerId: 'cli', input: { sourceJobId, maxCredits: Number(flagValue('credits') ?? 12) }, events: [], usage: [] };
    const dir = mkdtempSync(path.join(os.tmpdir(), 'film-kit-'));
    const file = path.join(dir, 'job.json');
    writeFileSync(file, JSON.stringify(job));
    aws(['s3', 'cp', file, `s3://${DATA_BUCKET}/${DATA_PREFIX}films/${id}/job.json`, '--only-show-errors', '--content-type', 'application/json'], { json: false });
    const res = await fetch(o.DispatchUrl, { method: 'POST', headers: { 'content-type': 'application/json', 'x-film-token': token, 'user-agent': 'snow-film-cli/1' }, body: JSON.stringify({ jobId: id, kind: 'kit', callbackBase: 'https://snow-v2.amplify.app' }) });
    if (!res.ok) throw new Error(`dispatch answered ${res.status}: ${await res.text()}`);
    let shown = 0;
    for (let i = 0; i < 90; i++) {
      await sleep(10_000);
      aws(['s3', 'cp', `s3://${DATA_BUCKET}/${DATA_PREFIX}films/${id}/job.json`, file, '--only-show-errors'], { json: false, allowFail: true });
      const cur = JSON.parse(readFileSync(file, 'utf8'));
      for (const e of cur.events.slice(shown)) console.log(`  ${e.at.slice(11, 19)} ${e.message}`);
      shown = cur.events.length;
      if (cur.status === 'completed' || cur.status === 'failed') {
        const out = path.join(os.tmpdir(), `film-${id}`);
        aws(['s3', 'sync', `s3://${DATA_BUCKET}/${DATA_PREFIX}films/${id}/`, out, '--only-show-errors'], { json: false, allowFail: true });
        console.log(`status: ${cur.status}${cur.error ? `, error: ${cur.error}` : ''}; files in ${out}`);
        rmSync(dir, { recursive: true, force: true });
        return;
      }
    }
    throw new Error('the kit did not finish in 15 minutes');
  }

  if (cmd === 'render') {
    // Renders a hand-written timeline through the real path: a film job, parallel segment tasks, then the join.
    // The CLI stands in for the director: it uploads timeline.json and reports the film job's result with that job's token.
    const [tlFile] = rest.filter((a) => !a.startsWith('--') && a !== flagValue('read'));
    if (!tlFile || !existsSync(tlFile)) throw new Error('Usage: render <timeline.json> --read <jobId,jobId>');
    const readJobs = String(flagValue('read') ?? '').split(',').filter((s) => /^[A-Za-z0-9_-]{6,64}$/.test(s));
    const timeline = JSON.parse(readFileSync(tlFile, 'utf8'));
    const master = getSecret(PARAM_TOKEN);
    if (!master) throw new Error('Run secrets first.');
    const id = `film-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
    const now = new Date().toISOString();
    const job = { id, kind: 'film', status: 'running', stage: 'directing', createdAt: now, updatedAt: now, ownerId: 'cli', input: { readJobs }, events: [{ at: now, message: 'Film created by the CLI with a hand-written timeline.' }], usage: [] };
    const dir = mkdtempSync(path.join(os.tmpdir(), 'film-render-'));
    const file = path.join(dir, 'job.json');
    writeFileSync(file, JSON.stringify(job));
    const base = `s3://${DATA_BUCKET}/${DATA_PREFIX}films/${id}`;
    aws(['s3', 'cp', file, `${base}/job.json`, '--only-show-errors', '--content-type', 'application/json'], { json: false });
    aws(['s3', 'cp', tlFile, `${base}/timeline.json`, '--only-show-errors', '--content-type', 'application/json'], { json: false });
    const jobToken = createHmac('sha256', master).update(id).digest('hex');
    const started = Date.now();
    const res = await fetch('https://snow-v2.amplify.app/api/film/worker/report', { method: 'POST', headers: { 'content-type': 'application/json', 'x-film-job-token': jobToken, 'user-agent': 'snow-film-cli/1' }, body: JSON.stringify({ jobId: id, type: 'result', result: { director: 'cli', durationSec: timeline.durationSec } }) });
    console.log(`film ${id}: report answered ${res.status}`);
    if (!res.ok) throw new Error(await res.text());
    await waitForFilm(id, started, dir);
    return;
  }

  if (cmd === 'direct') {
    // The full film from a finished kit: the director (script, voice, timeline), then the parallel render and the join.
    // The same job the "Make the film" button starts; choices.json of the kit is used when it exists.
    const kitJobId = rest[0];
    if (!/^kit-[A-Za-z0-9_-]+$/.test(kitJobId ?? '')) throw new Error('Usage: direct <kitJobId> [--duration 180] [--voice Matthew]');
    const o = outputs();
    const token = getSecret(PARAM_TOKEN);
    const dir = mkdtempSync(path.join(os.tmpdir(), 'film-direct-'));
    const file = path.join(dir, 'job.json');
    aws(['s3', 'cp', `s3://${DATA_BUCKET}/${DATA_PREFIX}films/${kitJobId}/job.json`, file, '--only-show-errors'], { json: false });
    const kitJob = JSON.parse(readFileSync(file, 'utf8'));
    if (kitJob.status !== 'completed') throw new Error(`kit ${kitJobId} is ${kitJob.status}`);
    const id = `film-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
    const now = new Date().toISOString();
    const voice = flagValue('voice');
    const job = { id, kind: 'film', status: 'queued', stage: 'directing', createdAt: now, updatedAt: now, ownerId: 'cli', input: { kitJobId, sourceJobId: kitJobId, readJobs: [kitJobId, kitJob.input.sourceJobId], durationSec: Number(flagValue('duration') ?? 180), story: kitJob.input.story ?? {}, maxCredits: Number(flagValue('credits') ?? 30), ...(voice ? { voice } : {}) }, events: [{ at: now, message: `Film created by the CLI from kit ${kitJobId}.` }], usage: [] };
    writeFileSync(file, JSON.stringify(job));
    aws(['s3', 'cp', file, `s3://${DATA_BUCKET}/${DATA_PREFIX}films/${id}/job.json`, '--only-show-errors', '--content-type', 'application/json'], { json: false });
    const started = Date.now();
    const res = await fetch(o.DispatchUrl, { method: 'POST', headers: { 'content-type': 'application/json', 'x-film-token': token, 'user-agent': 'snow-film-cli/1' }, body: JSON.stringify({ jobId: id, kind: 'film', callbackBase: 'https://snow-v2.amplify.app' }) });
    if (!res.ok) throw new Error(`dispatch answered ${res.status}: ${await res.text()}`);
    console.log(`film ${id} started`);
    await waitForFilm(id, started, dir);
    return;
  }

  if (cmd === 'scan-logs') {
    // Checks the worker's and Lambdas' CloudWatch logs for the Kiro key, the worker token, or anything shaped like a key.
    const keyList = (getSecret(PARAM_KEYS) ?? '').split(',').filter((k) => k.length > 10);
    const token = getSecret(PARAM_TOKEN) ?? '';
    const groups = ['/ecs/snow-film-worker', '/aws/lambda/snow-film-dispatch', '/aws/lambda/snow-film-watchdog'];
    let lines = 0;
    let pattern = 0;
    let exactKey = 0;
    let exactToken = 0;
    for (const group of groups) {
      let next;
      do {
        const page = aws(['logs', 'filter-log-events', '--log-group-name', group, ...(next ? ['--next-token', next] : [])], { allowFail: true });
        if (!page) break;
        for (const ev of page.events ?? []) {
          lines++;
          if (/ksk_[A-Za-z0-9_-]{8,}/.test(ev.message)) pattern++;
          if (keyList.some((k) => ev.message.includes(k))) exactKey++;
          if (token && ev.message.includes(token)) exactToken++;
        }
        next = page.nextToken;
      } while (next);
    }
    console.log(`log lines scanned: ${lines}; key-shaped strings: ${pattern}; exact Kiro key: ${exactKey}; exact worker token: ${exactToken}`);
    return;
  }

  if (cmd === 'status') {
    const stack = aws(['cloudformation', 'describe-stacks', '--stack-name', STACK], { allowFail: true });
    console.log(`stack: ${stack?.Stacks?.[0]?.StackStatus ?? 'not deployed'}`);
    const o = outputs();
    if (o.ClusterName) {
      const tasks = aws(['ecs', 'list-tasks', '--cluster', o.ClusterName], { allowFail: true })?.taskArns ?? [];
      console.log(`tasks running: ${tasks.length}`);
      const img = aws(['ecr', 'describe-images', '--repository-name', 'snow-film-worker'], { allowFail: true });
      console.log(`images in repository: ${img?.imageDetails?.length ?? 0}`);
    }
    const tagged = aws(['resourcegroupstaggingapi', 'get-resources', '--tag-filters', 'Key=project,Values=snow-v2', 'Key=component,Values=film-engine'], { allowFail: true })?.ResourceTagMappingList ?? [];
    console.log(`resources tagged project=snow-v2,component=film-engine (${tagged.length}):`);
    for (const r of tagged) console.log(`  ${r.ResourceARN}`);
    return;
  }

  if (cmd === 'destroy') {
    if (!flag('yes')) {
      console.error('This deletes the film engine worker resources and its secrets. Add --yes.');
      process.exit(2);
    }
    const o = outputs();
    if (o.ClusterName) {
      for (const arn of aws(['ecs', 'list-tasks', '--cluster', o.ClusterName], { allowFail: true })?.taskArns ?? []) aws(['ecs', 'stop-task', '--cluster', o.ClusterName, '--task', arn], { allowFail: true });
    }
    const imgs = aws(['ecr', 'list-images', '--repository-name', 'snow-film-worker'], { allowFail: true })?.imageIds ?? [];
    if (imgs.length) aws(['ecr', 'batch-delete-image', '--repository-name', 'snow-film-worker', '--image-ids', ...imgs.map((i) => (i.imageDigest ? `imageDigest=${i.imageDigest}` : `imageTag=${i.imageTag}`))], { allowFail: true });
    if (o.SourceBucket) aws(['s3', 'rm', `s3://${o.SourceBucket}`, '--recursive', '--only-show-errors'], { json: false, allowFail: true });
    if (o.ClusterName || stackExists()) {
      aws(['cloudformation', 'delete-stack', '--stack-name', STACK], { json: false });
      aws(['cloudformation', 'wait', 'stack-delete-complete', '--stack-name', STACK], { json: false });
    }
    for (const p of [PARAM_KEYS, PARAM_TOKEN]) aws(['ssm', 'delete-parameter', '--name', p], { json: false, allowFail: true });
    console.log('destroyed. The data bucket (films/ objects) is not touched. Run status to confirm nothing tagged remains.');
    return;
  }

  console.error('Usage: node scripts/film-infra.mjs secrets | deploy | build | link-amplify <email> | probe | collect <repo> [live] | scan-logs | status | destroy --yes');
  process.exit(2);
}

/** Follows a film job to its end, then downloads the video, the contact sheet, the script and per-part timings. */
async function waitForFilm(id, started, dir) {
  const file = path.join(dir, 'poll.json');
  const read = (jobId) => {
    aws(['s3', 'cp', `s3://${DATA_BUCKET}/${DATA_PREFIX}films/${jobId}/job.json`, file, '--only-show-errors'], { json: false, allowFail: true });
    return JSON.parse(readFileSync(file, 'utf8'));
  };
  let shown = 0;
  for (let i = 0; i < 240; i++) {
    await sleep(10_000);
    const cur = read(id);
    for (const e of cur.events.slice(shown)) console.log(`  ${e.at.slice(11, 19)} ${e.message}`);
    shown = cur.events.length;
    if (cur.status === 'completed' || cur.status === 'failed') {
      const wall = Math.round((Date.now() - started) / 1000);
      console.log(`status: ${cur.status}${cur.error ? `, error: ${cur.error}` : ''}; ${wall} s in all`);
      const out = path.join(os.tmpdir(), `film-${id}`);
      mkdirSync(out, { recursive: true });
      const get = (key, name) => aws(['s3', 'cp', `s3://${DATA_BUCKET}/${DATA_PREFIX}films/${key}`, path.join(out, name), '--only-show-errors'], { json: false, allowFail: true });
      get(`${id}/script.json`, 'script.json');
      get(`${id}/timeline.json`, 'timeline.json');
      const stats = [];
      for (const p of cur.renders ?? []) {
        const r = read(p.jobId);
        stats.push({ index: p.index, jobId: p.jobId, status: r.status, error: r.error, created: r.createdAt, updated: r.updatedAt, stats: r.result?.stats });
      }
      if (cur.muxJobId) {
        get(`${cur.muxJobId}/final.mp4`, 'final.mp4');
        get(`${cur.muxJobId}/sheet.jpg`, 'sheet.jpg');
        const m = read(cur.muxJobId);
        stats.push({ mux: cur.muxJobId, status: m.status, error: m.error, result: m.result, created: m.createdAt, updated: m.updatedAt });
      }
      writeFileSync(path.join(out, 'render-stats.json'), JSON.stringify({ film: cur, parts: stats, wallSec: wall }, null, 2));
      console.log(`files in ${out}`);
      rmSync(dir, { recursive: true, force: true });
      return;
    }
  }
  throw new Error('the film did not finish in 40 minutes');
}

function stackExists() {
  return Boolean(aws(['cloudformation', 'describe-stacks', '--stack-name', STACK], { allowFail: true })?.Stacks?.length);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
