// Dev tool: sets up the structure of the five-scene demo tour (task 14) on the imported demo
// repository, so only the narration is left to record.
//
//   AWS_PROFILE=codenarrate node scripts/seed-demo-tour.mjs <backend-url> <user-email> [--dry-run]
//
// It finds the user's imported "Alemeno-Assignment" repository and its newest finished import,
// draws five diagrams whose code references are taken from the real symbols of that import (so
// the line numbers are right by construction), and creates a private tour with five scenes, one
// diagram each. It does not record, confirm or publish anything: the creator confirms each
// diagram, records the scene, and publishes. It refuses to run twice for the same user.
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { createDataClient, must } from "../src/data.js";

const [backendUrl, email, ...flags] = process.argv.slice(2);
const dryRun = flags.includes("--dry-run");
if (!backendUrl || !email) throw new Error("Usage: node scripts/seed-demo-tour.mjs <backend url> <user email> [--dry-run]");
const isLocal = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(backendUrl);
if (!isLocal && !backendUrl.startsWith("https://")) throw new Error("The backend address must be https:// or a local address.");
process.env.AWS_REGION ??= "us-east-1";

const TOUR_TITLE = "How an uploaded CSV becomes a report";
const REPOSITORY = "Alemeno-Assignment";

// Each node names the symbols it points at. `symbols` are qualified names from the import, and
// a node with none (the client, the database) has no code to show.
const PLAN = [
  {
    scene: "The upload arrives",
    diagram: "Upload flow",
    nodes: [
      { label: "Client", symbols: [] },
      { label: "Upload endpoint", symbols: ["app.routers.jobs.upload_csv"] },
      { label: "Job record", symbols: ["app.models.Job"] },
      { label: "Task queue", symbols: ["app.tasks.process_job"] },
    ],
    edges: [[0, 1, "POST a CSV"], [1, 2, "creates"], [1, 3, "queues"]],
  },
  {
    scene: "The background pipeline",
    diagram: "Background pipeline",
    nodes: [
      { label: "Worker task", symbols: ["app.tasks.process_job"] },
      { label: "Pipeline", symbols: ["app.services.pipeline.run_pipeline"] },
      { label: "Parse the CSV", symbols: ["app.services.pipeline.parse_csv"] },
      { label: "Build the summary", symbols: ["app.services.pipeline.build_summary"] },
    ],
    edges: [[0, 1, "runs"], [1, 2, "reads rows"], [1, 3, "summarises"]],
  },
  {
    scene: "Cleaning the rows",
    diagram: "Cleaning",
    nodes: [
      { label: "Clean rows", symbols: ["app.services.cleaning.clean_rows"] },
      { label: "Dates", symbols: ["app.services.cleaning._normalise_date"] },
      { label: "Amounts", symbols: ["app.services.cleaning._clean_amount"] },
      { label: "Text", symbols: ["app.services.cleaning._clean_str"] },
    ],
    edges: [[0, 1, "uses"], [0, 2, "uses"], [0, 3, "uses"]],
  },
  {
    scene: "Anomalies and the AI step",
    diagram: "Anomalies and AI",
    nodes: [
      { label: "Detect anomalies", symbols: ["app.services.anomaly.detect_anomalies"] },
      { label: "Classify what's left", symbols: ["app.services.llm.classify_uncategorised"] },
      { label: "Write the narrative", symbols: ["app.services.llm.generate_narrative"] },
      { label: "Fallback risk score", symbols: ["app.services.llm._heuristic_risk"] },
    ],
    edges: [[0, 1, "then"], [1, 2, "then"], [2, 3, "if the model fails"]],
  },
  {
    scene: "Reading the results",
    diagram: "Reading results",
    nodes: [
      { label: "Job status", symbols: ["app.routers.jobs.job_status"] },
      { label: "Job results", symbols: ["app.routers.jobs.job_results"] },
      { label: "Job list", symbols: ["app.routers.jobs.list_jobs"] },
      { label: "Summary row", symbols: ["app.models.JobSummary"] },
    ],
    edges: [[0, 1, "when done"], [1, 3, "reads"], [2, 0, "links to"]],
  },
];

const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, ...(isLocal ? {} : { awsCredentialsProvider: fromNodeProviderChain() }) });
const client = createDataClient(backendUrl);

const found = await admin.listUsers({ search: { field: "email", value: email } });
const user = (found.data?.users ?? []).find((candidate) => candidate.email === email);
if (!user) throw new Error(`No account with the email ${email}.`);
const repository = must(await client.from("repositories").select("id,github_name").eq("owner_id", user.id).eq("github_name", REPOSITORY).maybeSingle(), "find the repository");
if (!repository) throw new Error(`${email} has not imported ${REPOSITORY} yet. Import it from the dashboard first.`);
const snapshot = must(await client.from("snapshots").select("id,commit_sha").eq("repository_id", repository.id).eq("status", "ready").order("completed_at", { ascending: false }).limit(1).maybeSingle(), "find the import");
if (!snapshot) throw new Error("That repository has no finished import.");
const existing = must(await client.from("tours").select("id").eq("owner_id", user.id).eq("title", TOUR_TITLE), "look for an earlier demo tour");
if (existing.length > 0) throw new Error("The demo tour already exists for this account. Nothing was changed.");

// The real symbols and files of this import.
const files = must(await client.from("snapshot_files").select("id,path,line_count").eq("snapshot_id", snapshot.id), "files");
const pathById = new Map(files.map((file) => [file.id, file.path]));
const symbols = must(await client.from("symbols").select("file_id,qualified_name,start_line,end_line").eq("snapshot_id", snapshot.id).limit(5000), "symbols");
const bySymbol = new Map(symbols.map((symbol) => [symbol.qualified_name, symbol]));
const problems = PLAN.flatMap((entry) => entry.nodes.flatMap((node) => node.symbols.filter((name) => !bySymbol.has(name)).map((name) => `${entry.diagram}: ${name}`)));
if (problems.length > 0) throw new Error(`These symbols are not in the import (the repository may have changed):\n  ${problems.join("\n  ")}`);

const diagramFor = (entry) => ({
  nodes: entry.nodes.map((node, index) => ({
    key: `node-${index + 1}`,
    label: node.label,
    x: 40 + (index % 2) * 300,
    y: 40 + Math.floor(index / 2) * 160,
    references: node.symbols.map((name) => {
      const symbol = bySymbol.get(name);
      return { path: pathById.get(symbol.file_id), start_line: symbol.start_line, end_line: symbol.end_line, symbol: name };
    }),
  })),
  edges: entry.edges.map(([from, to, label], index) => ({ key: `edge-${index + 1}`, from: `node-${from + 1}`, to: `node-${to + 1}`, label })),
});

if (dryRun) {
  for (const entry of PLAN) console.log(`${entry.scene}: ${JSON.stringify(diagramFor(entry).nodes.map((node) => `${node.label} -> ${node.references.map((r) => `${r.path}:${r.start_line}-${r.end_line}`).join(", ") || "no code"}`))}`);
  console.log("Dry run: nothing was created.");
} else {
  const tour = must(await client.from("tours").insert({ owner_id: user.id, repository_id: repository.id, title: TOUR_TITLE }).select("id").single(), "create the tour");
  const scenes = [];
  for (const [index, entry] of PLAN.entries()) {
    const diagram = must(await client.from("diagrams").insert({ owner_id: user.id, repository_id: repository.id, snapshot_id: snapshot.id, name: entry.diagram, content: diagramFor(entry) }).select("id").single(), `create ${entry.diagram}`);
    scenes.push({ key: `scene-${index + 1}`, title: entry.scene, notes: "", recording: null, diagram_id: diagram.id, highlights: [] });
  }
  must(await client.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snapshot.id, content: { schema: 2, scenes } }), "create the draft");
  console.log(`Created the tour "${TOUR_TITLE}" with ${scenes.length} scenes and ${PLAN.length} diagrams, pinned to commit ${snapshot.commit_sha.slice(0, 7)}.`);
  console.log(`Open it at /tours/${tour.id} . For each scene: open it, confirm the diagram, record, check the transcript. Then publish.`);
}
