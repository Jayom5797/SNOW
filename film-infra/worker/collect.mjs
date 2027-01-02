// The 'collect' job: read a public repository as data, scan it, and capture the public pages of the live site.
// Results go to the job's folder in S3 through presigned upload links, because this task holds no AWS credentials.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fetchGithubArchive, RepoAccessError } from './archive.mjs';
import { captureSite } from './capture.mjs';
import { BlockedAddressError } from './guard.mjs';
import { scanRepo } from './scan.mjs';

const MAX_REPO_IMAGES = 16;
const MAX_REPO_MODELS = 6;
const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const message = (err) => (err instanceof Error ? err.message : String(err));

/** Queues files and uploads them in batches through links the Snow API hands out. */
function makeUploader(getUrls) {
  const queue = [];
  const sent = [];
  let bytes = 0;
  const put = (name, body, type) => queue.push({ name, body: Buffer.isBuffer(body) ? body : Buffer.from(body), type });
  const flush = async () => {
    while (queue.length) {
      const batch = queue.splice(0, 40);
      const { uploads } = await getUrls(batch.map((b) => ({ name: b.name, type: b.type })));
      const byName = new Map(uploads.map((u) => [u.name, u]));
      let next = 0;
      const lane = async () => {
        while (next < batch.length) {
          const item = batch[next++];
          const link = byName.get(item.name);
          if (!link) throw new Error(`no upload link for ${item.name}`);
          // a large archive (up to 160 MB) needs longer than a screenshot
          const res = await fetch(link.url, { method: 'PUT', headers: { 'content-type': item.type }, body: item.body, signal: AbortSignal.timeout(item.body.length > 20e6 ? 400_000 : 90_000) });
          if (!res.ok) throw new Error(`upload of ${item.name} answered ${res.status}`);
          bytes += item.body.length;
          sent.push(item.name);
        }
      };
      await Promise.all(Array.from({ length: 5 }, lane));
    }
  };
  return { put, flush, stats: () => ({ files: sent.length, bytes }) };
}

const json = (value) => Buffer.from(JSON.stringify(value), 'utf8');

export async function runCollect({ job, report, uploadUrls }) {
  const { repoUrl, liveUrl, ref } = job.input ?? {};
  if (!repoUrl && !liveUrl) throw new Error('Give a repository address, a live address, or both.');
  const uploader = makeUploader(uploadUrls);
  const log = (line) => void report({ type: 'event', message: line }).catch(() => undefined);
  const result = { errors: [] };

  if (repoUrl) {
    let archive = null;
    try {
      await report({ type: 'event', message: `fetching ${repoUrl}${ref ? ` at ${ref}` : ''}` });
      archive = await fetchGithubArchive(repoUrl, ref);
      await report({ type: 'event', message: `archive: ${archive.info.filesKept} files, ${Math.round(archive.info.bytesKept / 1024)} KB, commit ${archive.info.commit ? archive.info.commit.slice(0, 10) : 'unknown'}` });
      uploader.put('archive.zip', Buffer.from(archive.zipBytes), 'application/zip');

      const scan = scanRepo(archive.dir, log);
      scan.archive = archive.info;
      // the best repository pictures go up on their own (r01.png, ...), so the kit and the render never unpack the archive
      for (const [i, img] of scan.images.slice(0, MAX_REPO_IMAGES).entries()) {
        const ext = path.extname(img.file).toLowerCase().replace('.jpeg', '.jpg');
        const name = `repo-images/r${String(i + 1).padStart(2, '0')}${ext}`;
        try {
          uploader.put(name, readFileSync(path.join(archive.dir, img.file)), IMAGE_TYPES[ext]);
          img.upload = name;
        } catch {
          // unreadable: left without an upload, the kit skips it
        }
      }
      for (const [i, m] of (scan.models ?? []).slice(0, MAX_REPO_MODELS).entries()) {
        const name = `repo-models/m${String(i + 1).padStart(2, '0')}.glb`;
        try {
          uploader.put(name, readFileSync(path.join(archive.dir, m.file)), 'model/gltf-binary');
          m.upload = name;
        } catch {
          // unreadable: left without an upload
        }
      }
      if (scan.models?.length) await report({ type: 'event', message: `models: ${scan.models.length} 3D model(s) found, ${scan.models.filter((x) => x.upload).length} kept` });
      if (scan.images.length) await report({ type: 'event', message: `images: ${scan.images.length} pictures found in the repository, best ${scan.images.filter((x) => x.upload).length} kept` });
      uploader.put('scan.json', json(scan), 'application/json');
      result.archive = archive.info;
      result.scan = {
        files: scan.stats.files,
        textFiles: scan.stats.textFiles,
        candidateCount: scan.candidateCount,
        topCandidates: scan.candidates.slice(0, 10).map((c) => ({ file: c.file, score: c.score, signals: c.signals.map((s) => s.signal), payloads: c.payloads.map((p) => ({ kind: p.kind, name: p.name, line: p.line, approxBytes: p.approxBytes ?? null })) })),
        images: scan.images.filter((x) => x.upload).map((x) => ({ file: x.file, upload: x.upload, width: x.width, height: x.height, score: x.score })),
        mermaidBlocks: scan.mermaid.length,
        mermaidParsed: scan.mermaid.filter((m) => m.parsed).length,
        logos: scan.brand.logos.length,
        colors: scan.brand.colors.length,
        fonts: scan.brand.fontFaces.length + scan.brand.fontFiles.length,
        routes: { pages: scan.routes.pages.length, api: scan.routes.api.length },
        architectureSignals: scan.architecture.signals.length,
        facts: scan.docs.facts.length,
        title: scan.docs.title,
        tagline: scan.docs.tagline,
      };
      await report({ type: 'event', message: `scan: ${scan.candidateCount} visual candidates, ${scan.mermaid.length} Mermaid blocks, ${scan.docs.facts.length} fact candidates` });
      await uploader.flush();
      // the repo side is in S3: the server can start the kit now, while the site capture runs (speed work)
      await report({ type: 'stage', stage: 'scan-ready', message: 'scan ready; the kit can start' }).catch(() => undefined);
    } catch (err) {
      const text = err instanceof RepoAccessError ? `${err.status}: ${err.message}` : message(err);
      result.errors.push(`repository: ${text}`);
      await report({ type: 'event', message: `repository step failed: ${text}` });
    } finally {
      await archive?.cleanup().catch(() => undefined);
    }
  }

  if (liveUrl) {
    try {
      await report({ type: 'event', message: `capturing ${liveUrl}` });
      const manifest = await captureSite({ liveUrl, put: uploader.put, flush: uploader.flush, log });
      uploader.put('capture/manifest.json', json(manifest), 'application/json');
      await uploader.flush();
      result.capture = {
        pages: manifest.pages.map((p) => ({ url: p.url, status: p.status, title: p.title, boxes: p.boxes.length, canvases: p.canvases.length, screenshot: p.screenshot?.file ?? null, errors: p.errors })),
        sequences: manifest.sequences.map((s) => ({ name: s.name, frames: s.frames.length, produced: s.framesProduced, seconds: Math.round(s.totalMs / 100) / 10 })),
        linkDebug: manifest.linkDebug,
        pageState: manifest.pageState,
        webgl: { renderer: manifest.webgl.renderer, contexts: manifest.webgl.contexts.length, lost: manifest.webgl.lost },
        chromiumSandbox: manifest.chromiumSandbox,
        blockedRequests: manifest.blocked.length,
        warnings: manifest.warnings,
      };
    } catch (err) {
      const text = err instanceof BlockedAddressError ? `address refused: ${err.message}` : message(err);
      result.errors.push(`capture: ${text}`);
      await report({ type: 'event', message: `capture step failed: ${text}` });
    }
  }

  await uploader.flush();
  result.uploaded = uploader.stats();
  if (result.errors.length && !result.scan && !result.capture) throw new Error(result.errors.join('; '));
  return result;
}
