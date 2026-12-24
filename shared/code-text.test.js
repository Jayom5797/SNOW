import { describe, expect, it } from "vitest";
import { decodeCode, encodeCode, isEncodedCode } from "./code-text.js";

// What the data API's firewall refuses (measured on the preview backend): a path climb and an HTML-like tag.
const REFUSED = [/\.\.\//, /<[a-zA-Z]/];

describe("encodeCode and decodeCode", () => {
  it("round-trips code, including quotes, line breaks, JSX and a path climb", () => {
    const code = `import { Screen } from "../../../src/kit";\nexport const Scene = () => <Screen kicker="x">héllo \u2192 \u00e9\u00e8</Screen>;\n`;
    expect(decodeCode(encodeCode(code))).toBe(code);
  });
  it("round-trips a long file, and treats an empty one as not stored (a scene always has code)", () => {
    expect(() => decodeCode(encodeCode(""))).toThrow(/not stored in the expected form/);
    const long = "const a = 1;\n".repeat(5000);
    expect(decodeCode(encodeCode(long))).toBe(long);
  });
  it("produces text the firewall accepts, for code that it would refuse", () => {
    const code = 'import x from "../../../src/kit"; const e = <div>hi</div>;';
    expect(REFUSED.some((pattern) => pattern.test(code))).toBe(true);
    expect(REFUSED.some((pattern) => pattern.test(encodeCode(code)))).toBe(false);
  });
  it("uses only base64 characters", () => {
    expect(encodeCode("anything at all \u{1F600} <>../")).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
  });
});

describe("decodeCode refuses anything that is not base64", () => {
  it.each([["plain code", "export const Scene = () => null;"], ["a tag", "<div>"], ["a path climb", "../../x"], ["bad length", "abc"], ["empty", ""], ["a number", 5], ["null", null]])("%s", (_name, value) => {
    expect(() => decodeCode(value)).toThrow(/not stored in the expected form/);
  });
});

describe("isEncodedCode", () => {
  it("is true for base64 and false for code", () => {
    expect(isEncodedCode(encodeCode("export const Scene = 1;"))).toBe(true);
    expect(isEncodedCode("export const Scene = 1;")).toBe(false);
    expect(isEncodedCode("")).toBe(false);
    expect(isEncodedCode(undefined)).toBe(false);
  });
});
