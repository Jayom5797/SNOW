// Runs axe-core (the accessibility checker) on a page that is already open in Playwright, against WCAG 2.2 level AA and its best practices.
// Returns the violations in a short form: what is wrong, how serious, how many places, and the first few places.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
export async function axeCheck(page, { include = null, disable = [] } = {}) {
  await page.evaluate(axeSource);
  const result = await page.evaluate(
    async ({ include, disable }) => {
      const context = include ? { include: [include] } : document;
      const rules = Object.fromEntries(disable.map((id) => [id, { enabled: false }]));
      const out = await window.axe.run(context, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }, rules });
      return out.violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        help: violation.help,
        count: violation.nodes.length,
        places: violation.nodes.slice(0, 3).map((node) => ({ target: node.target.join(" "), summary: (node.failureSummary ?? "").split("\n").slice(1, 3).join(" ").trim().slice(0, 200) })),
      }));
    },
    { include, disable },
  );
  return result;
}
export const formatViolations = (violations) => violations.map((violation) => `  [${violation.impact}] ${violation.id}: ${violation.help} (${violation.count})\n${violation.places.map((place) => `      ${place.target.slice(0, 110)}${place.summary ? `  -> ${place.summary}` : ""}`).join("\n")}`).join("\n");
