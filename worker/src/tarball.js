// Reads a GitHub tarball (tar.gz stream) into memory, safely.
// Repository content is untrusted: nothing here executes it, follows links, or trusts a
// path. The archive can be hostile (huge, deeply nested, absolute or ".." paths,
// symlinks, a decompression bomb), so every limit is checked while streaming.
import { createGunzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import tar from "tar-stream";
import { detectImageMime, imageMimeForPath } from "./images.js";
import { LIMITS, UserError, formatBytes } from "./limits.js";

const VENDORED = new Set([
  "node_modules", "dist", ".venv", "venv", "vendor", "__pycache__", ".git", ".tox", ".next",
  "coverage", ".mypy_cache", ".pytest_cache", "site-packages", "bower_components", ".gradle",
]);
const GENERATED = new Set(["package-lock.json", "yarn.lock", "pnpm-lock.yaml", "poetry.lock", "Pipfile.lock", "composer.lock", "Cargo.lock"]);

// Returns why a path is skipped, or null. The path is already normalized and relative.
export function skipReasonForPath(path) {
  const parts = path.split("/");
  if (parts.slice(0, -1).some((part) => VENDORED.has(part))) return "vendored or generated folder";
  const name = parts[parts.length - 1];
  if (GENERATED.has(name)) return "generated lock file";
  if (/\.min\.(js|css)$/i.test(name)) return "minified file";
  return null;
}

// Returns a safe relative path, or null for anything that could leave the snapshot.
export function safePath(raw) {
  if (!raw || raw.includes("\0") || raw.includes("\\") || raw.startsWith("/")) return null;
  const parts = raw.split("/").filter((part) => part !== "");
  if (!parts.length || parts.some((part) => part === "." || part === "..")) return null;
  const path = parts.join("/");
  return path.length <= LIMITS.maxPathLength ? path : null;
}

function looksBinary(buffer) {
  const head = buffer.subarray(0, 8000);
  if (head.includes(0)) return true;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    return false;
  } catch {
    return true;
  }
}

export function countLines(text) {
  if (!text) return 0;
  const lines = text.split("\n").length;
  return text.endsWith("\n") ? lines - 1 : lines;
}

/**
 * @param {import("node:stream").Readable} source a tar.gz stream
 * @returns {Promise<{files: {path: string, buffer: Buffer, text: string, lineCount: number}[], images: {path: string, buffer: Buffer, mime: string}[], skipped: {path: string, reason: string}[], skippedCounts: Record<string, number>, scannedBytes: number}>}
 */
export async function readRepositoryFiles(source, limits = LIMITS) {
  const extract = tar.extract();
  const files = [];
  const images = [];
  let imageBytes = 0;
  const skipped = [];
  const skippedCounts = {};
  let keptBytes = 0;
  let scannedBytes = 0;

  const skip = (path, reason) => {
    skippedCounts[reason] = (skippedCounts[reason] ?? 0) + 1;
    if (skipped.length < limits.maxSkippedListed) skipped.push({ path, reason });
  };

  const done = pipeline(source, createGunzip(), extract);
  // If the loop below throws, the pipeline is destroyed and its own error is not needed.
  done.catch(() => {});

  try {
    for await (const entry of extract) {
      const { header } = entry;
      // GitHub puts everything under one top folder (owner-repo-sha/). Drop it.
      const full = String(header.name);
      const slash = full.indexOf("/");
      const relative = slash === -1 ? "" : full.slice(slash + 1);

      if (header.type !== "file") {
        entry.resume();
        if (header.type === "symlink" || header.type === "link") skip(relative || full, "link (not followed)");
        continue;
      }
      scannedBytes += header.size;
      if (scannedBytes > limits.maxScannedBytes) {
        throw new UserError(`This repository is too large to scan (more than ${formatBytes(limits.maxScannedBytes)} of files).`);
      }
      const path = safePath(relative);
      if (!path) {
        entry.resume();
        skip(relative || full, "unsafe or too long path");
        continue;
      }
      const reason = skipReasonForPath(path);
      if (reason) {
        entry.resume();
        skip(path, reason);
        continue;
      }
      const claimedImage = imageMimeForPath(path);
      if (claimedImage) {
        if (header.size > limits.maxImageBytes) {
          entry.resume();
          skip(path, `image over the ${formatBytes(limits.maxImageBytes)} limit`);
          continue;
        }
        if (images.length >= limits.maxImages) {
          entry.resume();
          skip(path, `image over the ${limits.maxImages}-image limit`);
          continue;
        }
        if (imageBytes + header.size > limits.maxImageTotalBytes) {
          entry.resume();
          skip(path, `image over the ${formatBytes(limits.maxImageTotalBytes)} total image limit`);
          continue;
        }
        const pieces = [];
        for await (const chunk of entry) pieces.push(chunk);
        const bytes = Buffer.concat(pieces);
        // The bytes must really be the image type the name claims.
        if (detectImageMime(bytes) !== claimedImage) {
          skip(path, "not a valid image");
          continue;
        }
        imageBytes += bytes.length;
        images.push({ path, buffer: bytes, mime: claimedImage });
        continue;
      }
      if (header.size > limits.maxFileBytes) {
        entry.resume();
        skip(path, `over the ${formatBytes(limits.maxFileBytes)} file limit`);
        continue;
      }
      const chunks = [];
      for await (const chunk of entry) chunks.push(chunk);
      const buffer = Buffer.concat(chunks);
      if (looksBinary(buffer)) {
        skip(path, "binary or not text");
        continue;
      }
      if (files.length + 1 > limits.maxFiles) {
        throw new UserError(`This repository has more than ${limits.maxFiles.toLocaleString("en-US")} text files, which is the limit.`);
      }
      keptBytes += buffer.length;
      if (keptBytes > limits.maxTotalBytes) {
        throw new UserError(`This repository has more than ${formatBytes(limits.maxTotalBytes)} of text files, which is the limit.`);
      }
      const text = buffer.toString("utf8");
      files.push({ path, buffer, text, lineCount: countLines(text) });
    }
    await done;
  } catch (error) {
    extract.destroy();
    source.destroy?.();
    throw error;
  }
  return { files, images, skipped, skippedCounts, scannedBytes };
}
