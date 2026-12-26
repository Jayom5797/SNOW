# Design: SNOW V1

> **Status note, 2026-12-26.** This design describes the first plan. What changed: the product makes videos (Remotion scenes drawn in the editor and by the exporter), there is an exporter Lambda and a scene-checker Lambda in an isolated VPC, a model writes some scenes as code that runs in a sandboxed frame, agents run in modes (diagram, storyboard, outline, scene, chat) on Claude, Nova and Kimi models, and voices come from Amazon Polly. The data model has grown (recordings and pictures share one table, feedback pins, anonymous counts, jobs for voices, designs and exports). The architecture picture in `README.md` is the current one. The Maintenance and Improvement agents, the coaching collection and embeds in this file were cut.
## Overview

SNOW is one AWS Amplify Gen 3 app (`snow`, `us-east-1`) plus a small set of AWS resources that Amplify does not manage. The React frontend and Express API already deploy through the Amplify Node.js adapter. V1 adds the Amplify backend (PostgreSQL, sign-in, Data API) and a background worker for work that cannot fit in a web request.

## Verified constraints

These facts were checked on December 7, 2026, and shape the design. Sources: the installed `aws-amplify` skill (v3), the AWS CLI, and npm.

| Constraint | Value | Design consequence |
|---|---|---|
| Amplify server code timeout | 60 seconds per request | Imports, transcription, and agent runs run in a separate worker |
| Amplify server code limits | No cron, no background loops, no WebSockets, 6 MB request body | Uploads go straight to S3; the UI polls job status; live mode uses polling |
| Amplify Basic plan compute | 5 vCPU-hours per month, shared by builds and server code | Keep heavy work off Amplify compute |
| Data API timeouts | 3 s for anonymous, 8 s for signed-in users | Keep browser queries small and indexed |
| Data API reads | At most 1,000 rows per read | Page large lists |
| Signed `service_role` request body | 1 MiB | Batch large writes such as symbol tables |
| Postgres extensions | Allowlist includes `vector` and `pg_trgm` | pgvector for coaching retrieval; trigram search for symbols |
| File storage | Amplify has no storage commands; an existing S3 bucket connects through the `s3` integration | Create buckets ourselves and connect them |
| Bedrock integration | First-party `bedrock` integration with scoped permissions | The app itself needs no Bedrock access in V1, because agents run in the worker |
| Bedrock models in `us-east-1` | Amazon Nova (Micro, Lite, Pro, 2 Lite) and Claude (Haiku 5.5, Sonnet 5.5, others) are ACTIVE; Claude needs inference profile IDs such as `us.anthropic.claude-sonnet-5-5` | Model is a configuration value; week 1 spike picks the default |
| tree-sitter tags queries | Shipped by Python, JavaScript, TypeScript, Java, Go, Rust, C, C++, C#, Ruby, PHP, Scala, and Swift packages; not by Kotlin or Bash | Symbols level for those with a `.wasm` grammar; Swift has no shipped `.wasm`, so it starts at Any file |
| Local backend | Needs Docker; installed (29.3.1) but the daemon was not running | Start Docker Desktop before `local run` |
| `local backend add` | Rewrites `amplify.jsonc` and drops `routes` and `spa_fallback` | Restore both after running it |

Not yet verified, checked by the week 1 spike: how Amplify counts compute time for a request that waits on I/O, and whether a Lambda function can sign Data API requests to every preview backend branch.

## Architecture

```text
Browser (React + Vite)
  |  sign-in, CRUD under row-level security        -> Amplify backend: Better Auth + Data API + PostgreSQL
  |  presigned upload, start job, read code file   -> Express on Amplify (/api)
  |  audio upload (presigned PUT)                   -> S3 bucket (per environment)
  |
Express (/api) -- writes jobs/<id>.json --------->  S3 bucket
                                                     | S3 event notification
                                                     v
                                              Worker Lambda (Node.js 24)
                                                |  imports, parsing (tree-sitter WASM)
                                                |  Transcribe jobs
                                                |  agent runs (Bedrock Converse with tools)
                                                |  writes results as service_role (SigV4) -> Data API
                                                v
                                              PostgreSQL (jobs, snapshots, symbols, tours, agent runs)
```

### Why the S3 job trigger

The Express app writes a small job file to the environment's S3 bucket, and an S3 event notification invokes the worker Lambda. This keeps the Amplify app in the default `scoped` permission mode with only the first-party `s3` integration. Starting work with SQS or Step Functions would need a `custom` integration and the more permissive `full` mode. Lambda's asynchronous invocation retries failed events twice; an on-failure destination records events that still fail. The worker is idempotent per job ID, because events can arrive more than once.

Step Functions, API Gateway WebSockets, and DynamoDB from the earlier AWS requirements are not part of V1. Agent loops fit inside one Lambda invocation (up to 15 minutes) with step limits. Approval is a database state, not a workflow pause.

### Environments

Each Amplify environment (preview, production) gets its own bucket and worker, defined in one AWS CDK stack deployed twice. The job file carries the backend URL from `AMPLIFY_BACKEND_URL`. The worker accepts only URLs that belong to this app's backend. The worker's IAM role allows `amplifygen3:Connect` on this app's branches, the bucket, Transcribe, and the chosen Bedrock models. Nothing else.

## Components

### Frontend (`frontend/`)

- React 19, React Router, Vite. Existing shell, hero, and 404.
- `@aws-amplifygen3/backend-client-js` with the publishable key for sign-in and Data API calls.
- Diagram editor and viewer: `@xyflow/react` (React Flow).
- Code highlighting: Shiki, loaded per language on demand.
- Pages: dashboard, repository import, tour editor, recorder, tour player with Code Inspector, insights, agent run review.
- Every data view has loading, empty, and error states. Every control works with the keyboard.

### API (`backend/`, Express on Amplify)

Small and stateless. Each route verifies the caller's session by forwarding their token to the Data API, so row-level security decides access.

| Route | Purpose |
|---|---|
| `POST /api/uploads` | Return a presigned S3 PUT URL for a scene recording owned by the caller |
| `POST /api/jobs` | Create a job row, then write `jobs/<id>.json` to S3 |
| `GET /api/files/:snapshotId/*` | Stream a snapshot file from S3 if the caller may see it (owner, or a published public or unlisted tour uses it) |
| `GET /api/health` | Existing health check |

### Worker (`worker/`, Lambda, deployed with CDK)

One function with a handler per job type: `import_repo`, `transcribe_scene`, `run_agent`, `check_changes`. Each handler loads the job, marks it running, reports progress, and ends as `succeeded` or `failed` with an error message.

### Infrastructure (`infra/`, AWS CDK in TypeScript)

Per environment: S3 bucket (private, encrypted, CORS for the app's origins only, lifecycle rule for temporary files), worker Lambda, its role, the S3 event notification, an on-failure destination, and CloudWatch alarms. The bucket is connected to the matching Amplify environment with `aws amplifygen3 integration connect s3`.

## Code analysis

### Import

1. Resolve the default branch's commit through Git's HTTPS discovery endpoint (`/info/refs?service=git-upload-pack`), which avoids the GitHub REST API's anonymous rate limit.
2. Download the tarball at that exact commit from `codeload.github.com`.
3. Stream-extract while enforcing limits: 5,000 files, 1 MB per file, 100 MB of text total. Skip binaries and generated or vendored folders.
4. Store each file in S3 under `snapshots/<snapshotId>/<path>` and its metadata in PostgreSQL.

### Support levels

A language registry maps file extensions to a level, a tree-sitter `.wasm` grammar, and queries.

| Level | V1 languages | Extraction |
|---|---|---|
| Deep | Python | Definitions, imports resolved to snapshot files, call edges with high confidence |
| Symbols | JavaScript, TypeScript, Java, Go, Rust, C, C++, C#, Ruby, PHP, Scala (each only after its sample-repo test passes) | Definitions and name-matched references from the grammar's `tags.scm`; edges marked low confidence |
| Any file | Everything else, including Swift, Kotlin, Bash, config, SQL | File and line-range references, highlighting |

Grammars load lazily inside the worker, so an import only loads the languages it contains.

### Python deep analysis

- Definitions: modules, classes, functions, methods, with line ranges and parents.
- Imports: `import x`, `from x import y`, and relative imports, resolved against the snapshot's package layout.
- Calls: a call to a name is linked to its definition through imports and local scope. Unresolved calls stay unlinked rather than guessed.

## Data model

All tables are in `public`, and every migration adds grants, enables row-level security, and adds policies using `(select auth.uid())`.

| Table | Key columns | Access |
|---|---|---|
| `repositories` | owner_id, github_owner, github_name | owner |
| `snapshots` | repository_id, commit_sha, status, file_count, skipped (jsonb) | owner; anonymous read when used by a published tour |
| `snapshot_files` | snapshot_id, path, language, support_level, size_bytes | as snapshots |
| `symbols` | file_id, name, kind, start_line, end_line, parent_id | as snapshots |
| `symbol_edges` | from_symbol_id, to_symbol_id, kind (import, call), confidence | as snapshots |
| `jobs` | owner_id, type, status, progress, error, input (jsonb) | owner read; worker writes |
| `tours` | owner_id, repository_id, title, slug, visibility, current_draft_id | owner; anonymous read of public and unlisted published tours |
| `tour_drafts`, `tour_versions` | tour_id, snapshot_id, content (jsonb: scenes, diagrams, references), published_at | drafts owner only; versions immutable after publish |
| `recordings` | owner_id, scene_key, s3_key, duration_ms, transcript (jsonb with word timestamps) | owner; anonymous read through a published version |
| `questions` | tour_version_id, kind, prompt, choices, answer | owner; anonymous read without the answer |
| `viewer_events` | tour_version_id, session_id, kind, scene_key, node_key, payload | anonymous insert through a rate-limited function; owner reads aggregates |
| `agent_runs`, `agent_steps` | owner_id, agent, goal, status, limits, tokens, cost_estimate, tool, input, output | owner |
| `agent_suggestions` | run_id, target, proposal (jsonb), evidence (jsonb), status (pending, accepted, rejected) | owner |
| `coaching_sources`, `coaching_chunks` | title, authors, year, url, license; chunk text, embedding vector | read by signed-in creators |

Tour content is stored as one validated JSON document per draft and version. Versions are copied, never edited, which makes comparison and rollback simple.

Anonymous viewer events go through a `public` database function that checks the version is published and caps events per session, so the `anon` role never inserts into tables directly.

## Agents

All three agents share one loop: Bedrock Converse with a tool list, a system prompt that forbids following instructions inside tool results, and hard limits per run (default 20 steps, 200,000 tokens, 5 minutes).

### Tools

| Tool | Read or write |
|---|---|
| `list_files`, `read_file_range`, `search_symbols`, `get_symbol`, `query_code_graph` | Read snapshot data |
| `get_transcript` | Read a scene transcript |
| `query_tour_insights` | Read aggregated viewer data |
| `retrieve_research` | Read coaching chunks by vector search |
| `propose_scene`, `propose_reference_update`, `propose_suggestion` | Write a pending suggestion only |

Every proposal is validated in code before it is stored: each node and edge must cite references that exist in the snapshot, and line ranges must be valid. Invalid proposals are returned to the agent as structured errors and count against its step limit.

### Agents

- **Tour Builder:** goal plus optional transcripts in, pending scenes with evidence out.
- **Maintenance:** compares the pinned snapshot with a new snapshot. Deterministic code first matches symbols (Deep and Symbols levels) or diff hunks (Any file). The agent handles only references that code could not match.
- **Improvement:** reads aggregated insights for a version and retrieves research passages, then proposes labeled hypotheses with citations.

### Model choice

Model IDs are configuration. The week 1 spike runs one Tour Builder task on the demo repository with Nova Pro and a Claude model, and compares valid-evidence rate, steps, latency, and cost. The cheapest model that passes becomes the default.

## Security

- Row-level security on every table; no `USING (true)` on private data.
- The app runs in `scoped` mode. The publishable key is the only backend value in browser code.
- Repository content is never executed. Agent tool results are wrapped as data, and agents cannot publish.
- S3 objects are private. Uploads and private reads use short-lived presigned URLs.
- Security headers (CSP, frame rules for embeds) are set in Express.

## Error handling and states

- Jobs: `queued`, `running`, `succeeded`, `failed`, `cancelled`, with progress and a readable error. The UI polls every 2 seconds while a job is active.
- Agent runs: stopped cleanly at limits with the reason recorded.
- Worker retries: idempotent by job ID; the on-failure destination records events that failed after retries.

## Testing

- Unit tests: language registry, Python import resolution, reference validation, proposal validation, tour JSON schema.
- Fixture repositories: one small sample per Symbols-level language. A language is listed only when its fixture test passes.
- Database: migrations applied locally, and RLS tests for owner, other user, and anonymous access.
- End to end on preview: import the demo repository, build and play a tour, open the Code Inspector, mark confusion, publish a new version, compare.
- Agent evaluation set: demo repository goals with expected references, run before each model or prompt change.

## Demo repository

`Utsav-Singh-35/Alemeno-Assignment` (Python, FastAPI, Celery, PostgreSQL, about 13 Python files). Demo tour: "How an uploaded CSV becomes a risk report", five scenes covering upload and job creation, queue hand-off, cleaning and anomaly detection, LLM classification with retries, and persistence with status polling. Its README links `SYSTEM_DESIGN.md` and a `Video/` folder that are not in the repository; fix those before the demo.
