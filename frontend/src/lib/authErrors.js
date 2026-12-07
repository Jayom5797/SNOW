// Turns an error from the Amplify auth client into one plain sentence for the
// user. Match on error.code, never on error.message, which can be translated.
// Passwords are never put in a message.

const MESSAGES = {
  INVALID_EMAIL_OR_PASSWORD: ["credentials", "The email or password is wrong."],
  EMAIL_NOT_VERIFIED: ["unverified", "Confirm your email first. We sent you a new link."],
  PASSWORD_TOO_SHORT: ["password", "That password is too short. Use at least 10 characters."],
  PASSWORD_TOO_LONG: ["password", "That password is too long. Use 128 characters or fewer."],
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: ["exists", "An account with this email already exists. Sign in instead."],
  INVALID_PASSWORD: ["credentials", "The current password is wrong."],
  INVALID_TOKEN: ["token", "This link is invalid or has expired."],
  TOKEN_EXPIRED: ["token", "This link is invalid or has expired."],
  EMAIL_PASSWORD_DISABLED: ["disabled", "Email sign-in is turned off for this site."],
  EMAIL_PASSWORD_SIGN_UP_DISABLED: ["disabled", "Creating accounts with email is turned off for this site."],
};

export function describeAuthError(error) {
  if (!error) return null;

  if (error.status === 0 || error.name === "AuthRetryableFetchError") {
    return { kind: "network", message: "Can't reach the server. Check your connection and try again." };
  }
  if (error.status === 429 || error.code === "over_request_rate_limit") {
    return { kind: "rate-limit", message: "Too many attempts. Wait a minute and try again." };
  }
  const known = MESSAGES[error.code];
  if (known) return { kind: known[0], message: known[1] };

  return { kind: "unknown", message: "Something went wrong. Try again." };
}
