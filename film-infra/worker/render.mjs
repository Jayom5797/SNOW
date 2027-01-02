// 'render' jobs draw one segment of a film with the Snow film engine and encode it; 'mux' joins the segments.
// A film is split into segments rendered by several tasks at once, because every frame depends only on its time.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { modelHead, routeThree, WEBGL_ARGS } from './models.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ORIGIN = 'http://film.local';
const TYPES = { '.json': 'application/json', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.js': 'text/javascript', '.html': 'text/html', '.woff2': 'font/woff2', '.woff': 'font/woff' };

function ffmpeg(args, { input } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { stdio: [input ? 'pipe' : 'ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${err.slice(-600)}`))));
    if (input) {
      // if ffmpeg stops early, writes fail with EPIPE; the exit code above carries the real error
      p.stdin.on('error', () => undefined);
      input(p.stdin);
    }
  });
}

async function fetchTo(url, file) {
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`download answered ${res.status}`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

async function putFile(uploadUrls, name, file, type) {
  const { uploads } = await uploadUrls([{ name, type }]);
  const res = await fetch(uploads[0].url, { method: 'PUT', headers: { 'content-type': type }, body: readFileSync(file), signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw new Error(`upload of ${name} answered ${res.status}`);
}

/** Asset keys look like "<jobId>/<path>". Downloads them into dir, grouped by job. */
async function downloadAssets(timeline, downloadUrls, dir) {
  const keys = new Set();
  for (const v of Object.values(timeline.assets?.images ?? {})) keys.add(typeof v === 'string' ? v : v.src);
  for (const v of Object.values(timeline.assets?.points ?? {})) if (typeof v === 'string' || v.src) keys.add(typeof v === 'string' ? v : v.src);
  for (const v of Object.values(timeline.assets?.svgs ?? {})) keys.add(typeof v === 'string' ? v : v.src);
  for (const v of Object.values(timeline.assets?.diagrams ?? {})) keys.add(typeof v === 'string' ? v : v.src);
  for (const v of Object.values(timeline.assets?.models ?? {})) keys.add(typeof v === 'string' ? v : v.src);
  const byJob = new Map();
  for (const k of keys) {
    const [job, ...rest] = String(k).split('/');
    if (!byJob.has(job)) byJob.set(job, []);
    byJob.get(job).push(rest.join('/'));
  }
  for (const [job, names] of byJob) {
    const links = await downloadUrls(job, names);
    for (const l of links) {
      const file = path.join(dir, job, l.name);
      mkdirSync(path.dirname(file), { recursive: true });
      await fetchTo(l.url, file);
    }
  }
}

const PAGE = `<!doctype html><html><head><meta charset="utf-8">${modelHead(ORIGIN)}</head><body style="margin:0;background:#000">
<canvas id="c"></canvas><script src="${ORIGIN}/engine.js"></script><script>
window.boot = async (tl, W, H) => {
  const c = document.getElementById('c'); c.width = W; c.height = H;
  const images = {}, points = {};
  const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('image failed: ' + src)); i.src = src; });
  for (const [id, v] of Object.entries(tl.assets.images || {})) images[id] = await load('${ORIGIN}/a/' + (typeof v === 'string' ? v : v.src));
  for (const [id, v] of Object.entries(tl.assets.svgs || {})) {
    // a cleaned SVG kept inside a kit data file: drawn as an image, so it cannot run anything
    const data = await (await fetch('${ORIGIN}/a/' + (typeof v === 'string' ? v : v.src))).json();
    if (!data.svg) continue;
    // give the SVG a real pixel size from its viewBox, so it is not drawn at the 300x150 default
    let svg = data.svg;
    const vb = String(data.viewBox || (svg.match(/viewBox="([^"]+)"/) || [])[1] || '').split(/[\\s,]+/).map(Number);
    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
      const k = 1600 / Math.max(vb[2], vb[3]);
      svg = svg.replace(/<svg\\b[^>]*/, (tag) => tag.replace(/\\s(width|height)="[^"]*"/g, '') + ' width="' + Math.round(vb[2] * k) + '" height="' + Math.round(vb[3] * k) + '"');
    }
    images[id] = await load('data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg))));
  }
  // designed diagrams: one picture of the parts that are always there, and one per step, so steps can build up in order.
  // SVG visibility is inherited but can be turned back on by a child, which is how one step is shown on its own.
  const diagrams = {};
  for (const [id, v] of Object.entries(tl.assets.diagrams || {})) {
    const data = await (await fetch('${ORIGIN}/a/' + (typeof v === 'string' ? v : v.src))).json();
    if (!data.svg) continue;
    const doc = new DOMParser().parseFromString(data.svg, 'image/svg+xml');
    const root = doc.documentElement;
    root.setAttribute('width', '1920'); root.setAttribute('height', '1080');
    const items = [...root.querySelectorAll('[data-motion-item]')];
    const steps = [...new Set(items.map((el) => Number(el.getAttribute('data-step')) || 0))].sort((a, b) => a - b);
    const snap = async () => load('data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(new XMLSerializer().serializeToString(root)))));
    items.forEach((el) => el.setAttribute('visibility', 'hidden'));
    const base = await snap();
    const layers = [];
    root.setAttribute('visibility', 'hidden');
    // arrowheads and masks inherit from where they are defined, so they stay visible
    root.querySelectorAll('marker, mask, clipPath, linearGradient, radialGradient').forEach((el) => el.setAttribute('visibility', 'visible'));
    for (const s of steps) {
      items.forEach((el) => el.setAttribute('visibility', Number(el.getAttribute('data-step')) === s ? 'visible' : 'hidden'));
      layers.push({ step: s, img: await snap() });
    }
    diagrams[id] = { base, layers };
  }
  // 3D models from the repository: three.js loads each GLB; a model that fails to load is left out of the film
  const models = {};
  if (Object.keys(tl.assets.models || {}).length) {
    await new Promise((res) => { const iv = setInterval(() => { if (window.SnowModelsReady) { clearInterval(iv); res(); } }, 50); setTimeout(() => { clearInterval(iv); res(); }, 15000); });
    for (const [id, v] of Object.entries(tl.assets.models)) {
      try {
        await window.SnowModels.load(id, '${ORIGIN}/a/' + (typeof v === 'string' ? v : v.src), { width: W, height: H, accent: (tl.palette || {}).accent });
        models[id] = { draw: (angle, t, elevation) => window.SnowModels.draw(id, angle, t, elevation) };
      } catch (err) { console.warn('model failed to load ' + id + ': ' + err); }
    }
  }
  for (const [id, v] of Object.entries(tl.assets.points || {})) {
    if (v.fromImage) points[id] = SnowFilm.pointsFromImage(images[v.fromImage], v.count || 9000, 7);
    else if (v.fromText) points[id] = SnowFilm.pointsFromText(v.fromText, v.count || 9000, tl.font, 11);
    else points[id] = (await (await fetch('${ORIGIN}/a/' + (typeof v === 'string' ? v : v.src))).json()).points;
  }
  await document.fonts.ready;
  window.film = SnowFilm.createFilm(c, tl, { images, points, diagrams, models });
  return { images: Object.keys(images).length, diagrams: Object.keys(diagrams).length, models: Object.keys(models).length, points: Object.fromEntries(Object.entries(points).map(([k, p]) => [k, p.length])) };
};
window.frames = (t0, count, fps, quality, keepBoxesEvery) => {
  const out = [], boxes = [];
  const c = document.getElementById('c');
  for (let i = 0; i < count; i++) {
    const t = t0 + i / fps;
    const b = window.film.seek(t);
    if (keepBoxesEvery && i % keepBoxesEvery === 0) boxes.push({ t, boxes: b });
    out.push(c.toDataURL('image/jpeg', quality).slice(23));
  }
  return { out, boxes };
};
</script></body></html>`;

export async function runRender({ job, report, uploadUrls, downloadUrls }) {
  const { parentId, segment } = job.input ?? {};
  if (!parentId || !segment) throw new Error('A render job needs its film and its segment.');
  const work = mkdtempSync(path.join(tmpdir(), 'render-'));
  const assetsDir = path.join(work, 'a');
  mkdirSync(assetsDir, { recursive: true });
  const [tlLink] = await downloadUrls(parentId, ['timeline.json']);
  if (!tlLink) throw new Error('The film has no timeline.');
  await fetchTo(tlLink.url, path.join(work, 'timeline.json'));
  const timeline = JSON.parse(readFileSync(path.join(work, 'timeline.json'), 'utf8'));
  const t0 = Date.now();
  await downloadAssets(timeline, downloadUrls, assetsDir);
  const downloadSec = (Date.now() - t0) / 1000;

  const fps = timeline.fps || 30;
  const W = timeline.width || 1920;
  const H = timeline.height || 1080;
  const first = segment.from;
  const last = segment.to; // exclusive
  const engine = readFileSync(path.join(HERE, 'engine.js'), 'utf8');

  const browser = await chromium.launch({ headless: true, args: ['--disable-dev-shm-usage', ...(Object.keys(timeline.assets?.models ?? {}).length ? WEBGL_ARGS : job.input.gpu ? [] : ['--disable-gpu'])], env: { PATH: process.env.PATH, HOME: process.env.HOME, PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH } });
  const out = path.join(work, `seg-${String(segment.index).padStart(3, '0')}.mp4`);
  const stats = { frames: last - first, downloadSec };
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    // Everything is served from one made-up origin: nothing leaves the task, and the canvas stays readable.
    await page.route(`${ORIGIN}/**`, async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === '/' || u.pathname === '/index.html') return route.fulfill({ contentType: 'text/html', body: PAGE });
      if (u.pathname === '/engine.js') return route.fulfill({ contentType: 'text/javascript', body: engine });
      if (u.pathname.startsWith('/a/')) {
        const rel = decodeURIComponent(u.pathname.slice(3));
        const file = path.resolve(assetsDir, rel);
        if (!file.startsWith(assetsDir + path.sep)) return route.fulfill({ status: 403, body: '' });
        try {
          return route.fulfill({ contentType: TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream', body: readFileSync(file) });
        } catch {
          return route.fulfill({ status: 404, body: '' });
        }
      }
      return route.fulfill({ status: 404, body: '' });
    });
    // registered after the general route, so it wins: three.js from the worker's own package, nothing from the network
    await routeThree(page, ORIGIN);
    await page.route(/^(?!http:\/\/film\.local)/, (route) => route.abort('blockedbyclient'));
    await page.goto(`${ORIGIN}/`);
    const booted = await page.evaluate(([tl, w, h]) => window.boot(tl, w, h), [timeline, W, H]);
    stats.booted = booted;

    const renderStart = Date.now();
    const keptBoxes = [];
    let encodeErr = null;
    const batch = 15;
    await ffmpeg(['-y', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(fps), '-g', String(fps * 2), out], {
      input: async (stdin) => {
        try {
          for (let f = first; f < last; f += batch) {
            const n = Math.min(batch, last - f);
            const { out: frames, boxes } = await page.evaluate(([a, b, c, d, e]) => window.frames(a, b, c, d, e), [f / fps, n, fps, 0.92, 15]);
            keptBoxes.push(...boxes);
            for (const b64 of frames) {
              if (!stdin.write(Buffer.from(b64, 'base64'))) await new Promise((r) => stdin.once('drain', r));
            }
            if ((f - first) % (batch * 20) === 0) void report({ type: 'event', message: `segment ${segment.index}: frame ${f - first} of ${last - first}` }).catch(() => undefined);
          }
        } catch (err) {
          encodeErr = err;
        } finally {
          stdin.end();
        }
      },
    });
    if (encodeErr) throw encodeErr;
    stats.renderSec = (Date.now() - renderStart) / 1000;
    stats.msPerFrame = Math.round((stats.renderSec * 1000) / Math.max(1, stats.frames));
    writeFileSync(path.join(work, 'boxes.json'), JSON.stringify(keptBoxes));
  } finally {
    await browser.close().catch(() => undefined);
  }
  await putFile(uploadUrls, `seg-${String(segment.index).padStart(3, '0')}.mp4`, out, 'video/mp4');
  await putFile(uploadUrls, 'boxes.json', path.join(work, 'boxes.json'), 'application/json');
  return { segment, stats };
}

export async function runMux({ job, report, uploadUrls, downloadUrls }) {
  const { parentId, segments } = job.input ?? {};
  if (!parentId || !Array.isArray(segments) || !segments.length) throw new Error('A mux job needs its film and its segments.');
  const work = mkdtempSync(path.join(tmpdir(), 'mux-'));
  const files = [];
  for (const s of segments) {
    const name = `seg-${String(s.index).padStart(3, '0')}.mp4`;
    const [link] = await downloadUrls(s.jobId, [name]);
    if (!link) throw new Error(`segment ${s.index} is missing`);
    const file = path.join(work, name);
    await fetchTo(link.url, file);
    files.push(file);
  }
  writeFileSync(path.join(work, 'list.txt'), files.map((f) => `file '${f}'`).join('\n'));
  const [tlLink] = await downloadUrls(parentId, ['timeline.json']);
  const timeline = tlLink ? await (await fetch(tlLink.url)).json() : {};
  let audio = null;
  if (timeline.audio) {
    const [job2, ...rest] = String(timeline.audio).split('/');
    const [aLink] = await downloadUrls(job2, [rest.join('/')]);
    if (aLink) {
      audio = path.join(work, `audio${path.extname(rest.join('/')) || '.wav'}`);
      await fetchTo(aLink.url, audio);
    }
  }
  const final = path.join(work, 'final.mp4');
  const args = ['-y', '-f', 'concat', '-safe', '0', '-i', path.join(work, 'list.txt')];
  if (audio) args.push('-i', audio, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest');
  else args.push('-c', 'copy');
  args.push('-movflags', '+faststart', final);
  const t0 = Date.now();
  await ffmpeg(args);
  // a contact sheet: one frame every 6 s, for reviewing the film at a glance
  const sheet = path.join(work, 'sheet.jpg');
  const every = Math.max(2, Math.round((timeline.durationSec || 60) / 30));
  await ffmpeg(['-y', '-i', final, '-vf', `fps=1/${every},scale=480:-1,tile=6x5`, '-frames:v', '1', '-q:v', '4', sheet]).catch(() => undefined);
  await putFile(uploadUrls, 'final.mp4', final, 'video/mp4');
  try {
    await putFile(uploadUrls, 'sheet.jpg', sheet, 'image/jpeg');
  } catch {
    // the sheet is optional
  }
  await report({ type: 'event', message: `joined ${files.length} segments${audio ? ' with audio' : ''} in ${Math.round((Date.now() - t0) / 100) / 10}s` });
  return { segments: files.length, audio: Boolean(audio), muxSec: (Date.now() - t0) / 1000 };
}
