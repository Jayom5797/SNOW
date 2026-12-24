// A guard against committing a password again. GitGuardian scans every commit of a pull request and flags a
// password written into a test, even a throwaway one for a local test user (PR #6 was flagged for three).
// Tests must make their passwords at run time, from random bytes, and never write one as text.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const roots = [here, join(here, "../scripts"), join(here, "../../worker/scripts"), join(here, "../../frontend/harness")];
const files = roots.flatMap((root) => {
  try {
    return readdirSync(root).filter((name) => /\.(m?js)$/.test(name)).map((name) => join(root, name));
  } catch {
    return [];
  }
});
// name = "text" or `text` where the name says it is a password, a secret or a key, and the text is not made at run time.
const LITERAL = /\b(\w*(?:password|passwd|secret|apikey|api_key|token)\w*)\s*[:=]\s*(["'`])([^"'`$\n]{6,})\2/i;
// Values that are not secrets: a form label, a test name, a refused short password on purpose.
const ALLOWED = [/^password$/i, /^short$/i, /^Password$/];

describe("tests do not carry passwords as text", () => {
  it("has files to look at", () => {
    expect(files.length).toBeGreaterThan(10);
  });
  it.each(files.map((file) => [file.slice(file.indexOf("backend") >= 0 ? file.indexOf("backend") : file.indexOf("worker")), file]))("%s", (_name, file) => {
    const found = [];
    readFileSync(file, "utf8")
      .split(/\r?\n/)
      .forEach((line, index) => {
        if (/getBy|locator\(|aria-|placeholder|label|redirectTo|\.fill\(\s*["'`]|name:\s*["'`]/.test(line) && !/password\s*[:=]/i.test(line)) return;
        const match = LITERAL.exec(line);
        if (match && !ALLOWED.some((allowed) => allowed.test(match[3])) && !/\$\{/.test(match[0])) found.push(`line ${index + 1}: ${line.trim().slice(0, 100)}`);
      });
    expect(found, "Make the password from random bytes: `${randomBytes(12).toString(\"base64url\")}Aa1`").toEqual([]);
  });
});
