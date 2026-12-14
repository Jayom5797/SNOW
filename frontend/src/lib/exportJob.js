// What the Export dialog says and does, worked out from facts. No React here, so the rules are tested on their own.

/**
 * @param {{ visibility: "private"|"unlisted"|"public", latestVersion: number|null, versionRevision: number|null, draftRevision: number|null }} facts
 * `versionRevision` is the revision of the draft when the newest version was published.
 * @returns {{ needsPublish: boolean, reason: "none"|"never"|"changed"|"private", version: number|null, nextVisibility: "unlisted"|"public"|null }}
 */
export function exportPlan({ visibility, latestVersion, versionRevision, draftRevision }) {
  if (!latestVersion) return { needsPublish: true, reason: "never", version: 1, nextVisibility: visibility === "public" ? "public" : "unlisted" };
  if (visibility === "private") return { needsPublish: true, reason: "private", version: latestVersion + 1, nextVisibility: "unlisted" };
  if (draftRevision !== null && versionRevision !== null && draftRevision !== versionRevision) return { needsPublish: true, reason: "changed", version: latestVersion + 1, nextVisibility: visibility };
  return { needsPublish: false, reason: "none", version: latestVersion, nextVisibility: null };
}

/** "12.4 MB", "830 KB". */
export function sizeLabel(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** "0:42", "1:05". */
export function lengthLabel(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "";
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The part of a job row the dialog looks at, turned into one of: working, done, failed, stopped. */
export function exportPhase(job) {
  if (!job) return "idle";
  if (job.status === "succeeded") return "done";
  if (job.status === "failed") return "failed";
  if (job.status === "cancelled") return "stopped";
  return "working";
}

export const exportKey = (tourId) => `codetrail.export.${tourId}`;