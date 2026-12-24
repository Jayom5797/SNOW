// Dev tool: finds which kinds of text the WAF in front of the data API refuses in a JSON body (task 50: a designed scene is code, and the job
// result and the tour draft carry it). It writes small test values to the `result` of one throwaway job row and reports which are blocked.
//   AWS_PROFILE=snow node scripts/probe-waf.mjs <backend-url>
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { createDataClient, must } from "../src/data.js";

const [backendUrl] = process.argv.slice(2);
if (!backendUrl?.startsWith("https://")) throw new Error("Usage: node scripts/probe-waf.mjs <backend url>");
process.env.AWS_REGION ??= "us-east-1";
const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, awsCredentialsProvider: fromNodeProviderChain() });
const client = createDataClient(backendUrl);
let userId;
const composition = JSON.parse(readFileSync(new URL("../../video/spike/runs/try-scene-code/result.json", import.meta.url), "utf8"));
const source = readFileSync(new URL("../../video/spike/runs/try-scene-code/Scene.tsx", import.meta.url), "utf8");
const js = readFileSync(new URL("../../video/spike/runs/try-scene-code/scene.js", import.meta.url), "utf8");
const b64 = (text) => Buffer.from(text, "utf8").toString("base64");
const cases = {
  "plain words": "A scene about brain scans and how sure the module is.",
  "a relative path ../../../src/kit": 'import { Screen } from "../../../src/kit";',
  "a single ../": "see ../data/file.csv",
  "JSX tags": "<div style={{ color: 'red' }}>Hello</div>",
  "an arrow function and a call": "const f = (a) => a.map((x) => x + 1); f([1, 2]);",
  "require( and exports.": 'const k = require("react"); exports.Scene = function () {};',
  "useCurrentFrame and spring": "const frame = useCurrentFrame(); const t = spring({ frame, fps });",
  "SQL-looking words": "SELECT name FROM users WHERE id = 1; DROP TABLE x;",
  "a script tag": "<script>alert(1)</script>",
  "the real scene source (TSX)": source,
  "the real compiled code (JS)": js,
  "the real source, base64": b64(source),
  "the real compiled code, base64": b64(js),
  "the real source, base64 with a prefix": `b64:${b64(source)}`,
};
try {
  const created = await admin.createUser({ email: `waf-probe-${Date.now()}@example.com`, password: randomBytes(18).toString("base64url"), name: "WAF probe", data: { emailVerified: true } });
  if (created.error) throw new Error(`createUser: ${created.error.message}`);
  userId = (created.data.user ?? created.data).id;
  const job = must(await client.from("jobs").insert({ owner_id: userId, type: "run_agent", input: {} }).select("id").single(), "job");
  for (const [name, value] of Object.entries(cases)) {
    const answer = await client.from("jobs").update({ result: { probe: value } }).eq("id", job.id).select("id");
    const blocked = answer.error && /REQUEST_BLOCKED|firewall|WAF/i.test(`${answer.error.code ?? ""} ${answer.error.message ?? ""}`);
    console.log(`${blocked ? "BLOCKED " : answer.error ? "ERROR   " : "allowed "} ${name}${answer.error && !blocked ? `  (${String(answer.error.message).slice(0, 80)})` : ""}  [${String(value).length} chars]`);
  }
} finally {
  if (userId) await admin.deleteUser({ userId });
  console.log("cleaned up the temporary user");
}
void composition;
