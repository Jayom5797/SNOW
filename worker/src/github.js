// Talks to GitHub for public repositories only, with no token.
// api.github.com allows 60 unauthenticated requests an hour per IP address, so an
// import makes two API calls. The download itself comes from codeload.github.com.
import { Readable } from "node:stream";
import { LIMITS, UserError, formatBytes } from "./limits.js";

const OWNER = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})";
const NAME = "[A-Za-z0-9._-]{1,100}";
const URL_PATTERN = new RegExp(`^https?://(?:www\\.)?github\\.com/(${OWNER})/(${NAME}?)(?:\\.git)?/?$`);
const SHORT_PATTERN = new RegExp(`^(${OWNER})/(${NAME})$`);

// Accepts https://github.com/owner/name (with or without .git or a trailing slash)
// and owner/name. Returns null for anything else, so no other host or path is fetched.
export function parseRepositoryUrl(input) {
  const text = String(input ?? "").trim();
  const match = URL_PATTERN.exec(text) ?? SHORT_PATTERN.exec(text);
  if (!match) return null;
  const [, owner, name] = match;
  if (name === "." || name === ".." || name.endsWith(".")) return null;
  return { owner, name };
}

const HEADERS = {
  Accept: "application/vnd.github+json",
  "User-Agent": "CodeTrail-importer",
  "X-GitHub-Api-Version": "2022-11-28",
};

async function request(url, { fetchImpl = fetch, headers = {} } = {}) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetchImpl(url, { headers: { ...HEADERS, ...headers }, signal: AbortSignal.timeout(30_000) });
      if (response.status >= 500 && attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
        continue;
      }
      return response;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }
  throw new UserError("Couldn't reach GitHub. Try again in a minute.", { retryable: true });
}

function explainFailure(response) {
  if (response.status === 404) {
    return new UserError("We couldn't find that repository. It may be private, or the name may be wrong. CodeTrail imports public repositories only.");
  }
  if (response.status === 403 || response.status === 429) {
    return new UserError("GitHub is limiting requests right now. Try again in a few minutes.", { retryable: true });
  }
  return new UserError(`GitHub answered with an error (${response.status}). Try again in a minute.`, { retryable: true });
}

/** Finds a public repository's default branch and the commit at its tip. */
export async function resolveRepository({ owner, name }, options = {}) {
  const repoResponse = await request(`https://api.github.com/repos/${owner}/${name}`, options);
  if (!repoResponse.ok) throw explainFailure(repoResponse);
  const repo = await repoResponse.json();
  if (repo.private) throw new UserError("That repository is private. CodeTrail imports public repositories only.");
  // GitHub's `size` counts the whole git history and every binary asset, so it says little about
  // the checked-out text this importer keeps. The download and scan caps while streaming are
  // the real protection, and they name the limit when one is hit.
  const branch = String(repo.default_branch ?? "");
  if (!branch) throw new UserError("That repository has no default branch yet, so there is nothing to import.");

  const commitResponse = await request(`https://api.github.com/repos/${owner}/${name}/commits/${encodeURIComponent(branch)}`, options);
  if (commitResponse.status === 409 || commitResponse.status === 422) throw new UserError("That repository has no commits yet, so there is nothing to import.");
  if (!commitResponse.ok) throw explainFailure(commitResponse);
  const commit = await commitResponse.json();
  if (!/^[0-9a-f]{40}$/.test(String(commit.sha))) throw new Error("GitHub returned an unexpected commit id.");
  return { defaultBranch: branch, commitSha: commit.sha };
}

/** Streams the tar.gz of one commit. Stops if the download grows past the safety cap. */
export async function downloadTarball({ owner, name, commitSha }, options = {}) {
  if (!/^[0-9a-f]{40}$/.test(commitSha)) throw new Error("Bad commit id.");
  const response = await request(`https://codeload.github.com/${owner}/${name}/tar.gz/${commitSha}`, { ...options, headers: { Accept: "*/*" } });
  if (!response.ok || !response.body) throw explainFailure(response);
  let received = 0;
  // An async generator, so an error here or in the download reaches whoever reads the stream.
  async function* guarded() {
    for await (const chunk of response.body) {
      received += chunk.length;
      if (received > LIMITS.maxDownloadBytes) {
        throw new UserError(`This repository's download is larger than ${formatBytes(LIMITS.maxDownloadBytes)}, which is too large to import.`);
      }
      yield chunk;
    }
  }
  return Readable.from(guarded());
}
