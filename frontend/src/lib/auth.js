import { backend } from "./backend.js";
import { describeAuthError } from "./authErrors.js";

// Starts GitHub sign-in. On success the browser leaves for GitHub, so this only
// returns when something went wrong.
export async function startGithubSignIn() {
  const { data, error } = await backend.auth.signIn.social({
    provider: "github",
    callbackURL: `${window.location.origin}/dashboard`,
  });
  if (error) return describeAuthError(error);
  if (data?.url) {
    window.location.assign(data.url);
    return null;
  }
  return { kind: "unknown", message: "GitHub sign-in didn't start. Try again." };
}

export function verifyEmailUrl() {
  return `${window.location.origin}/verify-email`;
}

export function resetPasswordUrl() {
  return `${window.location.origin}/reset-password`;
}
