import { backend } from "./backend.js";

// Calls CodeTrail's own API (/api/...) as the signed-in user. The API checks the token
// by using it for its own database calls, so the browser's session is the only credential.
// Always resolves: { ok, status, data } where data is the parsed JSON body or null.
async function apiFetchOnce(path, { method = "GET", body } = {}) {
  if (!backend) return { ok: false, status: 0, data: { error: "Sign-in isn't available here." } };
  const { data: session } = await backend.auth.getSession();
  const token = session?.session?.access_token;
  if (!token) return { ok: false, status: 401, data: { error: "Sign in to continue." } };
  try {
    const response = await fetch(path, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: "Can't reach the server. Check your connection and try again." } };
  }
}

// Like apiFetch, for a response that is a file (an image). Always resolves:
// { ok, status, blob, error } where error is a plain sentence when ok is false.
async function apiFetchBlobOnce(path) {
  if (!backend) return { ok: false, status: 0, blob: null, error: "Sign-in isn't available here." };
  const { data: session } = await backend.auth.getSession();
  const token = session?.session?.access_token;
  if (!token) return { ok: false, status: 401, blob: null, error: "Sign in to continue." };
  try {
    const response = await fetch(path, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      return { ok: false, status: response.status, blob: null, error: body?.error ?? "The image couldn't be loaded." };
    }
    return { ok: true, status: response.status, blob: await response.blob(), error: null };
  } catch {
    return { ok: false, status: 0, blob: null, error: "Can't reach the server. Check your connection and try again." };
  }
}// Sends a file to a path on our own API (the local stand-in for a storage upload address).
// Always resolves: { ok, status, data }.
export async function apiUpload(path, blob, headers = {}) {
  if (!backend) return { ok: false, status: 0, data: { error: "Sign-in isn't available here." } };
  const { data: session } = await backend.auth.getSession();
  const token = session?.session?.access_token;
  if (!token) return { ok: false, status: 401, data: { error: "Sign in to continue." } };
  try {
    const response = await fetch(path, { method: "PUT", headers: { Authorization: `Bearer ${token}`, ...headers }, body: blob });
    const data = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: "Can't reach the server. Check your connection and try again." } };
  }
}

// For the public pages: no session, no token. Always resolves: { ok, status, data }.
async function publicFetchOnce(path) {
  try {
    const response = await fetch(path);
    const data = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: "Can't reach the server. Check your connection and try again." } };
  }
}

// A public file as a blob (a recording on a local stand-in for storage). Always resolves.
async function publicFetchBlobOnce(path) {
  try {
    const response = await fetch(path);
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      return { ok: false, status: response.status, blob: null, error: body?.error ?? "The recording couldn't be loaded." };
    }
    return { ok: true, status: response.status, blob: await response.blob(), error: null };
  } catch {
    return { ok: false, status: 0, blob: null, error: "Can't reach the server. Check your connection and try again." };
  }
}

// Reading is safe to repeat, so a dropped connection or a server error gets one more try before
// the page tells the person something is wrong. Writing (POST, PUT, DELETE) is never repeated here.
async function readTwice(run) {
  const first = await run();
  if (first.ok || (first.status !== 0 && first.status < 500)) return first;
  await new Promise((resolve) => setTimeout(resolve, 350));
  return run();
}
export const apiFetch = (path, options = {}) => ((options.method ?? "GET") === "GET" ? readTwice(() => apiFetchOnce(path, options)) : apiFetchOnce(path, options));
export const apiFetchBlob = (path) => readTwice(() => apiFetchBlobOnce(path));
export const publicFetch = (path) => readTwice(() => publicFetchOnce(path));
export const publicFetchBlob = (path) => readTwice(() => publicFetchBlobOnce(path));
