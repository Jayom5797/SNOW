// Runs every test suite one after another and prints one summary. LOCAL stack only.
//   aws amplifygen3 local run      (Docker up, app on http://localhost:3000)
//   node test/run-all.local.js            all local suites
//   node test/run-all.local.js --deployed <site> <backend>   also the deployed end-to-end test (preview only)
//   node test/run-all.local.js unit rls  only suites whose name contains a word
import { spawn } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const args = process.argv.slice(2);
const deployedAt = args.indexOf("--deployed");
const deployed = deployedAt >= 0 ? args.slice(deployedAt + 1, deployedAt + 3) : null;
const words = args.filter((word, i) => word !== "--deployed" && (deployedAt < 0 || i < deployedAt));

const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const node = process.execPath;
const suites = [
  { name: "unit: frontend and shared", cmd: npm, args: ["test", "-w", "frontend"], cwd: root },
  { name: "unit: backend", cmd: npm, args: ["test", "-w", "backend"], cwd: root },
  { name: "unit: worker", cmd: npm, args: ["test"], cwd: resolve(root, "worker") },
  ...["rls", "auth", "browser", "account", "tours", "tours-ui", "diagrams", "tours-diagram", "recording", "player", "versions", "publish", "pointer", "timeline", "agents", "agents-ui", "transcript-tools", "auth-ui", "stage-edit", "images", "layers", "cards", "export", "export-ui", "storyboard-ui", "studio-layout", "monitor", "record-in-stage", "camera-frame", "make", "home", "diagram-look", "board", "feedback", "feedback-ui", "blur", "light", "pictures", "voice", "motion", "mood", "chat", "onboarding", "transitions", "motion2", "playall", "navigation", "onevideo", "progress-shots"].map((name) => ({ name: `local: ${name}`, cmd: node, args: [`test/${name}.local.js`], cwd: resolve(root, "backend") })),
];
if (deployed?.length === 2) suites.push({ name: "deployed: import and publish", cmd: node, args: ["test/import.preview.js", deployed[0], deployed[1]], cwd: resolve(root, "backend") });

// Both of our own summaries ("12 passed, 0 failed.") and vitest's ("Tests  186 passed (186)").
function counts(output) {
  const text = output.replace(/\u001b\[[0-9;]*m/g, "");
  const own = [...text.matchAll(/(\d+) passed, (\d+) failed/g)].pop();
  if (own) return { passed: Number(own[1]), failed: Number(own[2]) };
  const vitest = [...text.matchAll(/Tests\s+(?:(\d+) failed \| )?(\d+) passed/g)].pop();
  if (vitest) return { passed: Number(vitest[2]), failed: Number(vitest[1] ?? 0) };
  return null;
}
const run = (suite) =>
  new Promise((done) => {
    const started = Date.now();
    let output = "";
    const child = spawn(suite.cmd, suite.args, { cwd: suite.cwd, shell: process.platform === "win32" && suite.cmd === npm, env: process.env });
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("close", (code) => done({ suite, code, output, seconds: Math.round((Date.now() - started) / 1000), counts: counts(output) }));
  });

const results = [];
for (const suite of suites) {
  if (words.length && !words.some((word) => suite.name.includes(word))) continue;
  process.stdout.write(`${suite.name} ... `);
  let result = await run(suite);
  // The local proxy now and then answers one request with a server error. One rerun of a failed suite tells that apart from a real failure.
  let reran = false;
  if (result.code !== 0 && suite.name.startsWith("local:")) {
    reran = true;
    result = await run(suite);
  }
  results.push({ ...result, reran });
  const c = result.counts;
  console.log(`${result.code === 0 ? "ok" : "FAILED"}${c ? ` (${c.passed} passed, ${c.failed} failed)` : ""} ${result.seconds}s${reran ? " [passed on the second try]".replace("passed on the second try", result.code === 0 ? "passed on the second try" : "failed twice") : ""}`);
  if (result.code !== 0) console.log(result.output.split("\n").filter((line) => /FAIL|Error|failed/.test(line)).slice(0, 8).join("\n"));
}

const failed = results.filter((r) => r.code !== 0);
const total = results.reduce((sum, r) => sum + (r.counts?.passed ?? 0), 0);
console.log(`\n${results.length} suites, ${total} checks passed, ${failed.length} suites failed.`);
if (results.some((r) => r.reran && r.code === 0)) console.log(`Passed only on a second try: ${results.filter((r) => r.reran && r.code === 0).map((r) => r.suite.name).join(", ")}`);
process.exitCode = failed.length ? 1 : 0;
