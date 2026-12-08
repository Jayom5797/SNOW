// Same rule as worker/src/github.js (parseRepositoryUrl). The backend cannot import the
// worker package in a deployed build, so the rule is repeated here and both copies are
// tested with the same list of addresses.
const OWNER = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})";
const NAME = "[A-Za-z0-9._-]{1,100}";
const URL_PATTERN = new RegExp(`^https?://(?:www\\.)?github\\.com/(${OWNER})/(${NAME}?)(?:\\.git)?/?$`);
const SHORT_PATTERN = new RegExp(`^(${OWNER})/(${NAME})$`);

export function parseRepositoryUrl(input) {
  const text = String(input ?? "").trim();
  const match = URL_PATTERN.exec(text) ?? SHORT_PATTERN.exec(text);
  if (!match) return null;
  const [, owner, name] = match;
  if (name === "." || name === ".." || name.endsWith(".")) return null;
  return { owner, name };
}
