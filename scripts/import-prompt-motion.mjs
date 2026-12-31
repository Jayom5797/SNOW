// Imports prompt-motion.com entries (full prompt, video, preview, poster) into the app bucket,
// keeping creator credit and source links.
// The site's policy forbids bulk copying without permission. The project owner reports having
// obtained that permission directly; do not run this otherwise.
// Usage: PROMPT_MOTION_PERMISSION=yes BUCKET_NAME=... S3_PREFIX=snow-studio/ node scripts/import-prompt-motion.mjs
import fs from 'node:fs';
import { HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

if (process.env.PROMPT_MOTION_PERMISSION !== 'yes') {
  throw new Error('Set PROMPT_MOTION_PERMISSION=yes only if you have permission from the site owner.');
}
const bucket = process.env.BUCKET_NAME;
if (!bucket) throw new Error('Set BUCKET_NAME.');
const prefix = (process.env.S3_PREFIX || '').replace(/^\/+|\/+$/g, '');
const keyOf = (k) => (prefix ? `${prefix}/${k}` : k);
const s3 = new S3Client({ region: process.env.BUCKET_REGION || 'us-east-1' });

const SITE = 'https://prompt-motion.com';
const HEADERS = { 'user-agent': 'SnowStudio-importer/1.0 (permitted one-off import)' };
const MEDIA = [
  ['poster', 'poster.webp', 'image/webp'],
  ['preview', 'preview.mp4', 'video/mp4'],
  ['video', 'video.mp4', 'video/mp4'],
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, timeout = 30000) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(timeout) });
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (attempt === 3) throw err;
      await sleep(3000 * attempt);
    }
  }
}

/** Joins the React Server Component payload that the page streams in script tags. */
function payload(html) {
  return [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)].map((m) => JSON.parse(m[1])).join('');
}

/** Long strings are sent as separate "id:T<hex byte length>,text" rows and referenced as "$id". */
function textRow(data, id) {
  const head = new RegExp(`(?:^|\\n|[^0-9a-f])${id}:T([0-9a-f]+),`).exec(data);
  if (!head) return null;
  return Buffer.from(data.slice(head.index + head[0].length), 'utf8').subarray(0, parseInt(head[1], 16)).toString('utf8');
}

function strings(data, key) {
  const found = [];
  for (const m of data.matchAll(new RegExp(`"${key}":("(?:[^"\\\\]|\\\\.)*")`, 'g'))) {
    let value = JSON.parse(m[1]);
    const ref = /^\$([0-9a-f]+)$/.exec(value);
    if (ref) value = textRow(data, ref[1]) ?? '';
    if (value && value !== '$undefined' && !found.includes(value)) found.push(value);
  }
  return found;
}

async function exists(key) {
  try {
    await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: keyOf(key) }));
    return true;
  } catch {
    return false;
  }
}
const put = (key, body, type) => s3.send(new PutObjectCommand({ Bucket: bucket, Key: keyOf(key), Body: body, ContentType: type }));

const refs = JSON.parse(fs.readFileSync('src/data/prompt-motion-refs.json', 'utf8').replace(/^\uFEFF/, ''));
const entries = {};
const problems = [];
let done = 0;

async function importOne(ref) {
  const url = `${SITE}/${ref.slug}`;
  const html = (await get(url)).toString('utf8');
  const data = payload(html);
  const prompts = strings(data, 'prompt');
  // Skill entries have an install command in place of a prompt.
  const install = /npx skills add [^"<\\]+/.exec(html)?.[0].replace(/&quot;/g, '"').trim() ?? null;
  if (!prompts.length && !install) problems.push(`${ref.slug}: no prompt found`);
  const media = [];
  for (const [field, file, type] of MEDIA) {
    if (!ref[field]) continue;
    const key = `skills/prompt-motion/${ref.slug}/${file}`;
    try {
      if (!(await exists(key))) await put(key, await get(ref[field], 180000), type);
      media.push(field);
    } catch (err) {
      problems.push(`${ref.slug} ${field}: ${err.message}`);
    }
  }
  entries[ref.slug] = {
    title: ref.title,
    creator: ref.handle,
    model: ref.model,
    sourceUrl: url,
    originalPost: /https:\/\/(?:x|twitter)\.com\/[A-Za-z0-9_]+\/status\/\d+/.exec(data)?.[0] ?? null,
    prompts,
    install: prompts.length ? null : install,
    note: strings(data, 'note')[0] ?? null,
    translation: strings(data, 'translation')[0] ?? null,
    media,
  };
}

// Four at a time, to stay gentle on the source.
const queue = [...refs];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let ref = queue.shift(); ref; ref = queue.shift()) {
      await importOne(ref).catch((err) => problems.push(`${ref.slug}: ${err.message}`));
      if (++done % 25 === 0) console.log(`${done}/${refs.length}`);
      await sleep(400);
    }
  })
);

await put(
  'skills/prompt-motion-prompts.json',
  JSON.stringify({ importedAt: new Date().toISOString(), source: SITE, entries }),
  'application/json'
);
const all = Object.values(entries);
console.log(`entries ${all.length}, with prompt ${all.filter((e) => e.prompts.length).length}, skill installs ${all.filter((e) => e.install).length}`);
console.log(`videos ${all.filter((e) => e.media.includes('video')).length}`);
if (problems.length) console.log('problems:', problems.join(' | '));
