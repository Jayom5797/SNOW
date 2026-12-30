// The videos a person has exported (MP4 files kept for 14 days), newest first. Pure rules here; the panel and the download are elsewhere.
export const EXPORT_KEEP_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;

/**
 * @param {Array<{id: string, status: string, created_at: string, input?: {tourId?: string}, result?: {key?: string, size_bytes?: number}}>} jobs export jobs, any order
 * @param {Record<string, string>} titles tour title by tour id
 * @param {number} [now]
 * @returns {Array<{id: string, title: string, when: string, state: "ready"|"working"|"failed"|"expired", sizeMb: number|null}>}
 */
export function pastExportRows(jobs, titles = {}, now = Date.now()) {
  return [...(Array.isArray(jobs) ? jobs : [])]
    .filter((job) => job && typeof job.id === "string")
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    .map((job) => {
      const made = Date.parse(job.created_at);
      const old = Number.isFinite(made) && now - made > EXPORT_KEEP_DAYS * DAY;
      const state = job.status === "succeeded" ? (old || !String(job.result?.key ?? "").startsWith("exports/") ? "expired" : "ready") : ["queued", "running"].includes(job.status) ? "working" : "failed";
      return { id: job.id, title: titles[job.input?.tourId] || "A video", when: job.created_at, state, sizeMb: job.result?.size_bytes ? Math.round((job.result.size_bytes / (1024 * 1024)) * 10) / 10 : null };
    });
}

/** Asks for the file and saves it: through the signed address when there is one, through the API otherwise. */
export async function downloadExport(id, { apiFetch, apiFetchBlob }) {
  const answer = await apiFetch(`/api/exports/${id}/url`);
  if (!answer.ok) return { ok: false, message: answer.data?.error ?? "The file couldn't be fetched. Try again in a moment." };
  let href = answer.data.url;
  let release = () => {};
  if (!answer.data.direct) {
    const file = await apiFetchBlob(answer.data.url);
    if (!file.ok) return { ok: false, message: file.error ?? "The file couldn't be fetched. Try again in a moment." };
    href = URL.createObjectURL(file.blob);
    release = () => setTimeout(() => URL.revokeObjectURL(href), 10000);
  }
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = answer.data.name;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  release();
  return { ok: true, name: answer.data.name };
}