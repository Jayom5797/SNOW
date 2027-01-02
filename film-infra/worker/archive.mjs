// Reads a public GitHub repository as data. Nothing from it is ever run.
// Limits and rules follow ReAmplify's packages/verify/src/archive.ts: capped download, capped file count and size,
// no dependency or build folders, no paths that leave the folder, no links (every entry is written as a plain file).
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { unzipSync } from 'fflate';

// Images may be larger than text files: a game or design repo keeps its gallery art in the repository
// (ghostlight-isles: 48 PNGs, 61.7 MB of its 64.8 MB). Everything else keeps the 1 MB cap.
export const LIMITS = { maxDownloadBytes: 160 * 1024 * 1024, maxTotalBytes: 260 * 1024 * 1024, maxFiles: 8000, maxFileBytes: 1024 * 1024, maxImageBytes: 10 * 1024 * 1024, timeoutMs: 150_000 };
// GLB models count as pictures here: a character or a ship is usually larger than 1 MB
const IMAGE_FILE = /\.(png|jpe?g|webp|glb)$/i;
const IGNORED_FOLDERS = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build', '.next', 'target', '__pycache__', '.venv', '.turbo', '.amplify']);
const GITHUB_URL = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/;

export class RepoAccessError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseGithubUrl(url) {
  const m = GITHUB_URL.exec(String(url).trim());
  if (!m || m[1] === '.' || m[1] === '..' || m[2] === '.' || m[2] === '..') {
    throw new RepoAccessError('unsupported_url', 'Only https://github.com/<owner>/<repo> addresses are supported.');
  }
  return { owner: m[1], repo: m[2] };
}

async function readCapped(res, max) {
  const declared = Number(res.headers.get('content-length') ?? 0);
  if (declared > max) throw new RepoAccessError('too_large', `The repository archive is ${Math.round(declared / 1048576)} MB, over the ${Math.round(max / 1048576)} MB limit.`);
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel();
      throw new RepoAccessError('too_large', `The repository archive is over the ${Math.round(max / 1048576)} MB limit.`);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** The commit HEAD points at, so the archive is taken at one fixed commit. Falls back to HEAD when the API is rate limited. */
/** A branch, tag or commit name: letters, digits, dot, dash, underscore and slash, no "..". */
export function cleanRef(ref) {
  if (ref === undefined || ref === null || ref === '') return null;
  const r = String(ref).trim();
  if (!/^[A-Za-z0-9._\/-]{1,120}$/.test(r) || r.includes('..') || r.startsWith('/') || r.endsWith('/')) {
    throw new RepoAccessError('unsupported_url', 'The branch name is not valid.');
  }
  return r;
}

async function headCommit(owner, repo, ref) {
  try {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/commits/${encodeURIComponent(ref ?? 'HEAD')}`, {
      headers: { accept: 'application/vnd.github.sha', 'user-agent': 'snow-film-worker/1' },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) {
      const sha = (await res.text()).trim();
      if (/^[0-9a-f]{40}$/.test(sha)) return sha;
    }
  } catch {
    // use HEAD below
  }
  return null;
}

/** Downloads the archive and unpacks plain files into a temp folder. The caller must call cleanup(). */
export async function fetchGithubArchive(url, ref) {
  const { owner, repo } = parseGithubUrl(url);
  const wanted = cleanRef(ref);
  const sha = await headCommit(owner, repo, wanted);
  if (wanted && !sha) throw new RepoAccessError('not_found_or_private', `GitHub has no branch, tag or commit named "${wanted}" in ${owner}/${repo}, or the repository is private.`);
  let res;
  try {
    res = await fetch(`https://codeload.github.com/${owner}/${repo}/zip/${sha ?? 'HEAD'}`, {
      headers: { 'user-agent': 'snow-film-worker/1', accept: 'application/zip' },
      signal: AbortSignal.timeout(LIMITS.timeoutMs),
    });
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    throw new RepoAccessError('unreachable', timedOut ? 'GitHub did not answer in time.' : `Could not reach GitHub: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (res.status === 404) throw new RepoAccessError('not_found_or_private', `GitHub has no public repository at ${owner}/${repo}. It does not exist or it is private.`);
  if (res.status === 403 || res.status === 429) throw new RepoAccessError('unreachable', `GitHub refused the download (HTTP ${res.status}), probably a rate limit.`);
  if (!res.ok) throw new RepoAccessError('unreachable', `GitHub answered HTTP ${res.status}.`);
  const bytes = await readCapped(res, LIMITS.maxDownloadBytes);

  const info = { owner, repo, ref: wanted, commit: sha, downloadedBytes: bytes.length, filesKept: 0, bytesKept: 0, skipped: { tooLarge: 0, unsafePath: 0, ignoredFolder: 0 } };
  let totalBytes = 0;
  let exceeded = null;
  const seen = new Set();
  let files;
  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        if (exceeded || file.name.endsWith('/')) return false;
        const inner = file.name.split('/').slice(1); // drop the top folder GitHub adds
        if (inner.length === 0 || inner.some((s) => s === '' || s === '.' || s === '..' || s.includes('\\') || s.includes('\0') || /^[A-Za-z]:/.test(s))) {
          info.skipped.unsafePath++;
          return false;
        }
        if (inner.slice(0, -1).some((s) => IGNORED_FOLDERS.has(s))) {
          info.skipped.ignoredFolder++;
          return false;
        }
        if (file.originalSize > (IMAGE_FILE.test(file.name) ? LIMITS.maxImageBytes : LIMITS.maxFileBytes)) {
          info.skipped.tooLarge++;
          return false;
        }
        if (seen.size >= LIMITS.maxFiles) {
          exceeded = new RepoAccessError('too_large', `The repository has more than ${LIMITS.maxFiles} files.`);
          return false;
        }
        totalBytes += file.originalSize;
        if (totalBytes > LIMITS.maxTotalBytes) {
          exceeded = new RepoAccessError('too_large', `The repository holds more than ${Math.round(LIMITS.maxTotalBytes / 1048576)} MB of readable files.`);
          return false;
        }
        seen.add(inner.join('/'));
        return true;
      },
    });
  } catch (e) {
    throw new RepoAccessError('unreachable', `The archive could not be unpacked: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (exceeded) throw exceeded;

  const base = await mkdtemp(join(tmpdir(), 'film-repo-'));
  const root = join(base, 'repo');
  await mkdir(root, { recursive: true });
  try {
    for (const [name, data] of Object.entries(files)) {
      const inner = name.split('/').slice(1).join('/');
      const target = resolve(root, inner);
      if (!target.startsWith(root + sep)) {
        info.skipped.unsafePath++;
        continue;
      }
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, data, { mode: 0o644 });
      info.filesKept++;
      info.bytesKept += data.length;
    }
  } catch (e) {
    await rm(base, { recursive: true, force: true });
    throw e;
  }
  // When the API was rate limited the folder name carries the commit: <repo>-<sha>.
  if (!info.commit) {
    const top = Object.keys(files)[0]?.split('/')[0] ?? '';
    const m = /-([0-9a-f]{40})$/.exec(top);
    info.commit = m ? m[1] : null;
  }
  return { dir: root, zipBytes: bytes, info, cleanup: () => rm(base, { recursive: true, force: true }) };
}
