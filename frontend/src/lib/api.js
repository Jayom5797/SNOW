import { backend } from "./backend.js";

// Calls CodeTrail's own API (/api/...) as the signed-in user. The API checks the token
// by using it for its own database calls, so the browser's session is the only credential.
// Always resolves: { ok, status, data } where data is the parsed JSON body or null.
export async function apiFetch(path, { method = "GET", body } = {}) {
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
