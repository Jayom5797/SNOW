import { apiFetch, apiFetchBlob, apiUpload, publicFetch, publicFetchBlob } from "./api.js";

const OFFLINE = "Can't reach the server. Check your connection and try again.";

/**
 * Stores a finished take: asks the API for an upload address, sends the file there, then tells
 * the API it is done so it can check what arrived. Always resolves.
 * @returns {Promise<{ok: true, recording: {id: string, duration_ms: number, kind: string}} | {ok: false, message: string}>}
 */
export async function saveRecording({ tourId, sceneKey, blob, kind, mime, durationMs }) {
  const started = await apiFetch("/api/recordings", { method: "POST", body: { tourId, sceneKey, kind, mime, size: blob.size } });
  if (!started.ok) return { ok: false, message: started.data?.error ?? "The recording couldn't be started. Try again." };
  const { id, upload } = started.data;
  // Sending the same file to the same address again is harmless, so a dropped connection or a
  // server error is retried before the take is given up on.
  let sent;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (upload.direct) {
      try {
        const response = await fetch(upload.url, { method: upload.method, headers: upload.headers, body: blob });
        sent = { ok: response.ok, status: response.status };
      } catch {
        sent = { ok: false, offline: true, status: 0 };
      }
    } else {
      sent = await apiUpload(upload.url, blob, upload.headers);
    }
    if (sent.ok || (sent.status !== 0 && sent.status < 500)) break;
    await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
  }
  if (!sent.ok) {
    await apiFetch(`/api/recordings/${id}`, { method: "DELETE" });
    return { ok: false, message: sent.offline || sent.status === 0 ? OFFLINE : (sent.data?.error ?? "The upload didn't finish. Try again.") };
  }
  // Finishing is safe to repeat (an already finished recording just answers again), so a dropped
  // connection or a server error is retried before the take is given up on.
  let done;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    done = await apiFetch(`/api/recordings/${id}/complete`, { method: "POST", body: { duration_ms: Math.round(durationMs) } });
    if (done.ok || (done.status !== 0 && done.status < 500)) break;
    await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
  }
  if (!done.ok) {
    await apiFetch(`/api/recordings/${id}`, { method: "DELETE" });
    return { ok: false, message: done.data?.error ?? "The upload couldn't be checked. Try again." };
  }
  return { ok: true, recording: { id, duration_ms: done.data.duration_ms, kind } };
}

export async function deleteRecording(id) {
  const answer = await apiFetch(`/api/recordings/${id}`, { method: "DELETE" });
  return answer.ok;
}

/**
 * An address a <audio> or <video> element can play. In the cloud that is a signed storage
 * address; locally the file is fetched with the session token into a temporary in-memory
 * address, which `release` frees.
 * @returns {Promise<{ok: true, url: string, kind: string, release: () => void} | {ok: false, message: string}>}
 */
export async function playableRecording(id) {
  const answer = await apiFetch(`/api/recordings/${id}/url`);
  if (!answer.ok) return { ok: false, message: answer.data?.error ?? "The recording couldn't be loaded." };
  if (answer.data.direct) return { ok: true, url: answer.data.url, kind: answer.data.kind, release: () => {} };
  const file = await apiFetchBlob(answer.data.url);
  if (!file.ok) return { ok: false, message: file.error };
  const url = URL.createObjectURL(file.blob);
  return { ok: true, url, kind: answer.data.kind, release: () => URL.revokeObjectURL(url) };
}

/** Like playableRecording, for a published tour's recording and a viewer who isn't signed in. */
export async function publicPlayableRecording(slug, id) {
  const answer = await publicFetch(`/api/public/tours/${slug}/recordings/${id}/url`);
  if (!answer.ok) return { ok: false, message: answer.data?.error ?? "The recording couldn't be loaded." };
  if (answer.data.direct) return { ok: true, url: answer.data.url, kind: answer.data.kind, release: () => {} };
  const file = await publicFetchBlob(answer.data.url);
  if (!file.ok) return { ok: false, message: file.error };
  const url = URL.createObjectURL(file.blob);
  return { ok: true, url, kind: answer.data.kind, release: () => URL.revokeObjectURL(url) };
}
