import { describe, expect, it } from "vitest";
import { describeAuthError } from "./authErrors.js";

describe("describeAuthError", () => {
  it("returns null when there is no error", () => {
    expect(describeAuthError(null)).toBeNull();
    expect(describeAuthError(undefined)).toBeNull();
  });

  it("maps known codes to a kind and a plain sentence", () => {
    expect(describeAuthError({ code: "INVALID_EMAIL_OR_PASSWORD", status: 401 })).toEqual({
      kind: "credentials",
      message: "The email or password is wrong.",
    });
    expect(describeAuthError({ code: "EMAIL_NOT_VERIFIED", status: 403 }).kind).toBe("unverified");
    expect(describeAuthError({ code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL", status: 422 }).kind).toBe("exists");
    expect(describeAuthError({ code: "PASSWORD_TOO_SHORT", status: 400 }).kind).toBe("password");
    expect(describeAuthError({ code: "INVALID_TOKEN", status: 400 }).kind).toBe("token");
    expect(describeAuthError({ code: "TOKEN_EXPIRED", status: 400 }).kind).toBe("token");
  });

  it("explains a wrong current password when changing it", () => {
    expect(describeAuthError({ code: "INVALID_PASSWORD", status: 400 }).message).toBe(
      "The current password is wrong."
    );
  });

  it("reports an unreachable server for status 0", () => {
    expect(describeAuthError({ status: 0, message: "Failed to fetch" })).toEqual({
      kind: "network",
      message: "Can't reach the server. Check your connection and try again.",
    });
  });

  it("reports rate limiting for status 429 and for its code", () => {
    expect(describeAuthError({ status: 429 }).kind).toBe("rate-limit");
    expect(describeAuthError({ code: "over_request_rate_limit", status: 400 }).kind).toBe("rate-limit");
  });

  it("falls back to a generic sentence and never echoes the server message", () => {
    const result = describeAuthError({ code: "SOMETHING_NEW", status: 500, message: "internal detail: db password" });
    expect(result.kind).toBe("unknown");
    expect(result.message).not.toContain("db password");
  });
});
