import { describe, expect, it } from "vitest";
import { PICTURE_MAX_BYTES, altFromName, checkPicture } from "./pictures.js";

const file = (type, size) => ({ type, size, name: "a" });
describe("checkPicture", () => {
  it.each(["image/png", "image/jpeg", "image/webp", "image/gif"])("accepts %s", (type) => expect(checkPicture(file(type, 1000)).ok).toBe(true));
  it("accepts exactly 5 MB and refuses one byte more", () => {
    expect(checkPicture(file("image/png", PICTURE_MAX_BYTES)).ok).toBe(true);
    expect(checkPicture(file("image/png", PICTURE_MAX_BYTES + 1))).toEqual({ ok: false, message: "That picture is over 5 MB. Use a smaller one." });
  });
  it.each(["image/svg+xml", "application/pdf", "text/html", "video/mp4", ""])("refuses %s", (type) => expect(checkPicture(file(type, 10)).message).toMatch(/PNG, JPG, WebP or GIF/));
  it("refuses an empty file and a non-file", () => {
    expect(checkPicture(file("image/png", 0)).message).toMatch(/empty/);
    expect(checkPicture(null).ok).toBe(false);
    expect(checkPicture({}).ok).toBe(false);
  });
});
describe("altFromName", () => {
  it("makes a readable description", () => {
    expect(altFromName("login-page_v2.PNG")).toBe("login page v2");
    expect(altFromName("  spaced   out .jpg")).toBe("spaced out");
    expect(altFromName("")).toBe("");
    expect(altFromName(undefined)).toBe("");
    expect(altFromName("x".repeat(300) + ".png")).toHaveLength(200);
  });
});
