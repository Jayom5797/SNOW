import { describe, expect, it } from "vitest";
import { describeDevice, displayName, formatDate, initialOf, providerLabel } from "./account.js";

describe("account helpers", () => {
  it("falls back from name to email to a plain label", () => {
    expect(displayName({ name: " Utsav ", email: "a@b.co" })).toBe("Utsav");
    expect(displayName({ name: "", email: "a@b.co" })).toBe("a@b.co");
    expect(displayName(null)).toBe("Your account");
  });

  it("uses the first letter of the name or email as the initial", () => {
    expect(initialOf({ name: "utsav" })).toBe("U");
    expect(initialOf({ email: "zed@b.co" })).toBe("Z");
    expect(initialOf(null)).toBe("?");
  });

  it("formats dates and reports Unknown for missing or bad values", () => {
    expect(formatDate("2026-12-07T10:00:00Z")).toBe("7 December 2026");
    expect(formatDate("")).toBe("Unknown");
    expect(formatDate("not a date")).toBe("Unknown");
  });

  it("labels known sign-in providers and passes unknown ones through", () => {
    expect(providerLabel("credential")).toBe("Email and password");
    expect(providerLabel("github")).toBe("GitHub");
    expect(providerLabel("gitlab")).toBe("gitlab");
  });

  it("names the browser and system from a user agent", () => {
    const edge = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36 Edg/120";
    const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36";
    const safari = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605 Version/17 Safari/604";
    expect(describeDevice(edge)).toBe("Edge on Windows");
    expect(describeDevice(chrome)).toBe("Chrome on Windows");
    expect(describeDevice(safari)).toBe("Safari on iOS");
    expect(describeDevice("")).toBe("Unknown device");
  });
});
