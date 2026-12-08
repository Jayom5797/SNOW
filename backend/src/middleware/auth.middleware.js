import { createClient } from "@aws-amplifygen3/backend-client-js";

const backendUrl = () => process.env.AMPLIFY_BACKEND_URL;
const publishableKey = () => process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;

// Acts as the signed-in user. The browser sends its session token; every database call
// the API makes with it passes through the same row-level security as a call from the
// browser, so the API can never see or change another user's rows. A token that is
// missing, expired or forged fails at the first database call.
export function requireUser(request, response, next) {
  const header = request.get("authorization") ?? "";
  const token = /^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(header)?.[1];
  if (!token) {
    response.status(401).json({ error: "Sign in to continue." });
    return;
  }
  if (!backendUrl() || !publishableKey()) {
    response.status(503).json({ error: "The account service isn't connected to this copy of the site." });
    return;
  }
  request.db = createClient(backendUrl(), publishableKey(), { webTokenProvider: () => token });
  next();
}

// Maps a failed database call to an HTTP answer. A refused token is the user's problem;
// anything else is ours.
export function sendDataError(response, error) {
  if (error?.status === 401 || error?.status === 403 || error?.code === "PGRST301") {
    response.status(401).json({ error: "Your session ended. Sign in again." });
    return;
  }
  console.error("Data API error:", error?.message ?? error);
  response.status(502).json({ error: "The database didn't answer. Try again in a moment." });
}
