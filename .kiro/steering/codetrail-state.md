# CodeTrail: project state and handoff

Read this first in any new chat. It is the single source of truth for where the project stands.
Last updated: 2026-12-08, day 2 of the build. Check `git log` for anything newer.

## 1. What this is

CodeTrail turns a spoken walkthrough of a codebase into an interactive architecture tour linked to real code. A creator imports a public GitHub repository, records short explanations, and publishes scenes with narration, transcript, diagram, and exact code references. Three bounded AI agents (Tour Builder, Maintenance, Improvement) draft, maintain, and improve tours. The creator approves every change. Viewers need no account.

- Hackathon: AWS Builder Center "Amplify Your Ideas", category `#personal-expression`.
- Deadline: **January 15, 2027** (submit by January 14). Scoring is 25% each: Impact, Technical Execution, Communication, Originality.
- Developer: Utsav Singh, a student, working full time on this.
- Full requirements, design, and tasks: `.kiro/specs/codetrail-v1/` (requirements.md, design.md, tasks.md). Product description and AWS notes: `Documents/CodeTrail_Project_Overview.md` and `Documents/CodeTrail_AWS_Requirements.md` (local only, gitignored).

## 2. How to work with this user

- Plain, short, honest answers. No hype. Say what was and was not verified. Do not invent facts, statistics, or claims. Mark unknowns as unknown.
- He wants the next step stated clearly, and asks for approval before anything that costs money, creates AWS resources, or changes production.
- **Branches:** develop on `utsav`. Pushing `utsav` deploys to Amplify **preview**. Pushing or merging into `main` deploys **production**, so always ask first. He sometimes merges `utsav` into `main` himself through a GitHub pull request.
- **UI work follows the antislop skill, applied "during" the work:** no em dashes in any text, no generic CTAs or buzzwords, no fake stats, testimonials, or links to nowhere, every control works, loading, empty, and error states exist, keyboard and mobile work, text contrast at least 4.5:1, 44px touch targets.
- Secrets: never ask for them in chat and never print them. The GitHub client secret lives in `.secrets/client_secrets.env` (gitignored).
- Kiro blocks writes to `.kiro/settings/`. If MCP settings must change, give the user the exact JSON to paste. The Playwright MCP was offered and deferred by the user ("do this later").
- Not logged, not built, not needed: a visitor chatbot, an agent that can publish, Step Functions, WebSockets, DynamoDB, SQS. See design.md.

## 3. Where everything is

| Thing | Value |
|---|---|
| Repo | https://github.com/Utsav-Singh-35/CodeTrail (branches `main`, `utsav`) |
| Local folder | `C:\Users\SAMSUNG\Desktop\SNOW` (`Documents/`, `rough/`, `assects/` are local only) |
| Production | https://codetrail.amplify.app (deploys from `main`) |
| Preview | https://preview-4jiy--codetrail.amplify.app (deploys from every other branch) |
| Amplify app | `codetrail`, Region `us-east-1`, Amplify Gen 3 (`aws amplifygen3`), Basic (free) plan |
| AWS account | 025066242516, SSO profile `codenarrate` (IAM Identity Center, `AdministratorAccess`) |
| AWS credits | $200 promotional, valid until July 2027 |
| Demo repository | https://github.com/Utsav-Singh-35/Alemeno-Assignment (Python, FastAPI, Celery) |
| GitHub OAuth app | "CodeTrail (local)", Client ID `Ov23li3BQCjfU6dmHiKJ`, one callback so far: `http://localhost:3001/auth/callback/github` |

Daily AWS login: `aws sso login --profile codenarrate` then `$env:AWS_PROFILE = "codenarrate"`. The MCP server stops working when the SSO session expires.

## 4. Status

### Live in production (merged from `utsav`, PR #1)
Hero page, sinking 404, CodeTrail logo and favicon, README, steering files, the V1 spec. **No backend code and no sign-in.** Production has no database.

### Built and tested on `utsav` (local only, see git log for what is committed)
- React 19 + Vite frontend, Express API, one npm workspace. Deployed through the Amplify Node.js adapter (static React from the CDN, `/api` to Express).
- Amplify backend added **locally**: PostgreSQL, Better Auth, Data API, run in Docker with `aws amplifygen3 local run`.
- Sign-in: email and password with **email verification required**, plus GitHub. Pages: `/signin`, `/signup`, `/forgot-password`, `/reset-password`, `/verify-email`. Header shows Sign in, or the user's name and Sign out.
- Six tables with grants and row-level security: `repositories`, `snapshots`, `snapshot_files`, `symbols`, `symbol_edges`, `jobs`. Migration: `migrations/20261207172832_create_repositories_snapshots_and_jobs.sql`.
- Account area (signed-in): `/dashboard` (repositories from the Data API, account panel), `/profile`, `/settings` (name, password, other devices), public `/help`, header account menu, and a `#docs` section on the home page. Sign-in now lands on `/dashboard`. Five test suites, all passing (section 7).
- **Preview cloud backend exists** (task 2.6 mostly done): secret set, `aws amplifygen3 deploy` succeeded (deployment `134fnbe7ev`, backend branch `source-upload`), migration applied, `/health` 200. Backend URL `https://source-upload-a11c22--codetrail.backend.amplify.app`. Fork PR deploys on preview are disabled. Still to do: add `<BackendUrl>/auth/callback/github` to the GitHub OAuth app (user), test real Gmail on preview, measure idle BCU, check which backend a git push of `utsav` uses.

### Not done
- (OUTDATED, kept for history) **No cloud backend exists** (`Backend: null` on the app). No S3 bucket, no Lambda, no CDK stack, no budget alert in the account. Nothing billable has been created beyond the Amplify app.
- Everything from tasks 1.x (spikes), 3.x (infrastructure), 4.x (repository import) onward in tasks.md.

### Task progress (tasks.md is authoritative)
Done: 2.1 local backend, 2.2 GitHub sign-in, 2.3 tables, 2.4 access tests, 2.5 email sign-up and sign-in.
Next: **2.6 cloud backend on preview**, then 1.x spikes, 3.x infrastructure, 4.x repository import.

## 5. Next steps, in order

1. The email sign-in work is committed on `utsav` and **not pushed**. Do not push until task 2.6 is done (see risk below).
2. **Task 2.6, create the cloud backend on preview.** Needs user approval:
   - Preview deploys fork pull requests, and Amplify refuses to add a backend while that is on. Run `aws amplifygen3 env edit --env preview --deploy-on-fork-pull-request disable` (ask first).
   - Store the GitHub secret for the deployed backend before deploying: `printf %s "$VALUE" | aws amplifygen3 var set GITHUB_CLIENT_SECRET --secret --scope BACKEND --env preview` (the user pastes the value, never into chat). Same later for `production`.
   - `aws amplifygen3 deploy` (preview) creates the backend and applies `migrations/`. Then add the preview backend callback `<BackendUrl>/auth/callback/github` to the GitHub OAuth app (it allows up to 10 redirect URIs; add production later). Get `BackendUrl` with `aws amplifygen3 backend info --env preview`.
   - Run the checks against preview (they create temporary users; get the user's go-ahead first, delete the users afterwards).
   - Production gets its own empty database only on `deploy -e production`, with the user's go-ahead.
3. **Week 1 spikes (tasks 1.1 to 1.3):** Bedrock model comparison (Nova Pro vs a Claude model, costs a few cents), how Amplify counts compute for requests that wait on I/O, and whether a Lambda can sign Data API calls to every branch.
4. **Task 3, worker infrastructure with CDK.** Needs approval for `cdk bootstrap`, the preview stack (S3 bucket, worker Lambda, trigger, alarm), and the AWS Budgets alert. Ask the user for the alert email address and amount (suggested $10, based on usage before credits).
5. **Task 4, repository import** and Python analysis (tree-sitter WASM), then week 2 onward.

### Risks to remember
- **Pushing `utsav` or merging it into `main` before the cloud backend exists is unverified.** `amplify.jsonc` now has a `backend.auth` block that references `${env:GITHUB_CLIENT_SECRET}`. A git deployment does not create a backend, and a missing backend secret might fail the build with `CONFIG_RETRIEVAL_FAILED`. A failed build does not replace the live site, but it would block production updates. Do task 2.6 on preview first.
- The shared auth email sender on deployed backends sends at most **100 auth emails per account and day**, and refuses addresses at reserved domains such as `example.com`. Fine for the pilot, but real addresses are required there. Local tests use `@example.com` through Mailpit, which has no such rule.
- Amplify Basic limits: 5 vCPU-hours of server compute a month, shared by builds and `/api` requests; backend 100 BCU-hours; 2 backends; 1 GB database per branch. Whether an idle database eats the BCU allowance is **not measured yet**. Measure it after the cloud backend exists.
- Technical Execution is judged on how well the app is built on Amplify. Keep the database and sign-in on Amplify. Heavy work goes to Lambda.

## 6. Architecture in one screen

```text
Browser (React) -> Amplify backend (sign-in, Data API, PostgreSQL with RLS)
Browser (React) -> Express /api on Amplify (presigned S3 URLs, start jobs, read code files)
Express -> writes jobs/<id>.json to S3 -> S3 event -> worker Lambda (imports, parsing, Transcribe, agents)
Worker -> writes results to the Data API as service_role (SigV4)
```

Amplify server code stops after 60 seconds, has no cron, no background loops, no WebSockets, and a 6 MB request body, so long work runs in the worker Lambda (up to 15 minutes). The job file in S3 is the trigger so the Amplify app can stay in `scoped` permission mode. Language support has three levels: Deep (Python first), Symbols (tree-sitter tags: JavaScript, TypeScript, Java, Go, Rust, C, C++, C#, Ruby, PHP, Scala, each only after its fixture test passes), and Any file. Full detail: design.md.

## 7. Commands and tests

| Task | Command |
|---|---|
| Start everything locally (needs Docker Desktop) | `aws amplifygen3 local run` then open **http://localhost:3000** (use `localhost`, not `127.0.0.1`) |
| Stop the local backend, keep data | `aws amplifygen3 local stop` |
| Local console / mail catcher | http://localhost:54323 / http://localhost:8025 |
| Unit tests (12 frontend, 3 backend) | `npm test` |
| Production build | `npm run build` |
| Access-rule test (15 checks) | `npm run test:rls -w backend` |
| Email sign-in end-to-end (22 checks) | `npm run test:auth -w backend` |
| Real-browser test of the pages (31 checks) | `npm run test:browser -w backend` |
| Account pages, help, docs in a real browser (54 checks) | `npm run test:account -w backend` |
| Apply new migration locally | `aws amplifygen3 local migration apply` |

The three `test:*` suites need `local run` active. They refuse to run against anything but a local backend, create temporary users, and delete them. The browser test drives the installed Chrome through `playwright-core`, so it downloads nothing. After editing `amplify.jsonc` `backend.auth`, restart `local run`: the local backend reads it only at startup.

## 8. Gotchas already learned (do not rediscover)

- **Every client-side route needs an entry in `routes` in `amplify.jsonc`.** `spa_fallback` does not apply next to the Node.js adapter. Current entries: `/404`, `/health`, `/signin`, `/signup`, `/forgot-password`, `/reset-password`, `/verify-email`, `/dashboard`, `/profile`, `/settings`, `/help`. Unknown paths still show a plain "Not Found" on Amplify. `living-ui.css` is a prebuilt bundle: new styles go in `styles/account.css` or `app.css`, not as new Tailwind classes.
- `aws amplifygen3 local backend add` and `local init` **rewrite `amplify.jsonc` and drop `routes` and `spa_fallback`**. Copy them first and put them back.
- `local run` passes `PORT=3000` to the dev script and trusts only that origin. `frontend/vite.config.js` reads `PORT`; the Express API stays on 5000 through `backend/src/dev.js`. Plain `npm run dev` uses 5173 and has no backend.
- The backend URL and publishable key reach browser code through `define` in `vite.config.js` (`import.meta.env.AMPLIFY_BACKEND_URL` and `..._PUBLISHABLE_KEY`). With neither set, `backendConfigured` is false, the header shows no Sign in button, and the auth pages show "Sign-in isn't available here". That is why production works without a backend.
- A sign-in refused as unverified makes the backend send a **second** verification email whose link ends on the backend's own page, because `signIn.email` takes no callback URL. The sign-up email links back to `/verify-email`. The UI offers "Send the link again" with a 60 second wait because the backend sends at most one verification or reset email per address per minute.
- Password reset always answers the same way for known and unknown addresses. Do not change that: it stops people from probing which emails have accounts.
- Local migrations: never edit an applied file; add a new one. Every table needs a grant, `enable row level security`, and per-operation policies using `(select auth.uid())`. Owner columns are `text` with `default auth.uid()`. Worker-only tables have no write grants (the worker uses `service_role`).
- Local `backend.auth` and deployed backends read the **same** block in `amplify.jsonc`. Email verification is required everywhere.
- `frontend/public/404.html` is an extracted page whose data stream declares fixed text lengths. If you edit text inside it, keep the replacement the same length or the aquarium stops loading (this broke once).
- Windows: `aws agent-toolkit list-available-skills` needs `PYTHONUTF8=1` or it errors on non-ASCII characters in descriptions.
- Chrome headless via `playwright-core` can emulate a 360px phone. The earlier screenshot method could not go below about 500px.
- Kiro prints a warning for any command containing `dev`. Use the background process tool for long-running servers.

## 9. Tooling installed on this machine

AWS CLI 2.43.2 (with `amplifygen3`), Docker Desktop 29.3.1, Node 22.20, uv 0.13.13, Git. AWS Agent Toolkit with 28 AWS skills in `~/.kiro/skills` (including `aws-amplify`; proof of install is `Documents/proof-aws-amplify-skill-install.log`). The AWS MCP server is configured in Kiro, Claude Code, Cursor, Gemini CLI, and Windsurf with `AWS_MCP_PROXY_PROFILES=codenarrate`; backups of the edited files end in `.bak-before-aws-profile`. Restart Kiro to load it. Rules for AWS work are in `.kiro/steering/aws-agent-rules.md`.

## 10. Hackathon checklist (do not forget)

Live public URL (production), public GitHub repo with README and architecture, demo video under 3 minutes, Builder Center article of 500+ words with real pilot data and measured cost, proof of the Agent Toolkit `aws-amplify` skill (screenshot the install), category tag `#personal-expression`, original unpublished work. A pilot with 3 to 5 real developers is planned for week 5 so the article has real evidence. The demo repository's README links `SYSTEM_DESIGN.md` and a `Video/` folder that do not exist; fix those before the demo.

## 11. Update 2026-12-08 (day 2): infrastructure exists

- **Backends:** production https://prod--codetrail.backend.amplify.app, preview (branch utsav) https://utsav-go74--codetrail.backend.amplify.app. Git deploys create one backend per branch. Add both /auth/callback/github URLs to the GitHub OAuth app (user step, was pending). A third leftover backend source-upload-a11c22 may exist: delete with approval.
- **Main is merged:** PR #2 merged into main; production deployed after the production GITHUB_CLIENT_SECRET backend variable was set.
- **Infra in infra/ (CDK, TypeScript, not an npm workspace):** stacks CodeTrailBudget ( monthly, alerts to utsavsingh3529@gmail.com) and CodeTrailWorkerPreview (S3 bucket, worker Lambda, S3 trigger on jobs/*.json, SNS alerts, alarms). Deploy with cd infra; $env:AWS_PROFILE='codenarrate'; npx cdk deploy --all. The user must click the SNS confirmation email once. Production worker stack not created yet.
- **Worker contract:** app writes jobs/<uuid>.json as {type, input}; worker writes 
esults/<uuid>.json. Only handler so far: ping. Tested end to end on preview, including the failure path.
- **S3 integration** codetrail_preview_data is connected to preview; BUCKET_NAME and BUCKET_REGION reach the app after the next preview deploy.
- **Model:** Nova Pro (us.amazon.nova-pro-v1:0) for now. Claude needs the Anthropic use-case form (user step). See .kiro/specs/codetrail-v1/spike-results.md.
- **Idle database use:** 0.36 BCU-hours after 12 idle hours, no growth. Amplify returns cache-control: no-cache for all files and cannot be changed.
- **Next:** task 4 (repository import). Spike 1.2 chart reading is optional.
- **Budget:** codetrail-monthly-50-usd excludes the service "Kiro" (the coding assistant, $25.82 in December before credits, covered by credits). Actual CodeTrail spend was $0.00 on 2026-12-08. Budget emails to a new recipient need address verification (AWS notice, recipients added after 2026-09-30): check the inbox for a verification mail.

## 12. Update 2026-12-08 (day 2, evening): repository import is built (tasks 4.1 to 4.4, milestone 5)

- **Flow:** browser -> POST /api/jobs (Express, acts as the user with their token, creates the jobs row, writes jobs/<id>.json to S3) -> S3 trigger -> worker Lambda (worker/src/lambda.js) reads the job from the database, imports, writes snapshots/<id>/<path> to S3 and rows to the database. The page polls the jobs row through the Data API. Code is read through GET /api/snapshots/:id/file?path=.
- **Folders:** worker/ (own package, not a workspace; build with 
ode worker/scripts/build.mjs, which cdk runs before synth), infra/ (CDK), ackend/ (Express), rontend/. worker/node_modules must be installed (
pm install in worker/) for worker tests and local runs.5,000 text files, 1 MiB per file, 100 MiB of text in total (raised on 2026-12-08; the old GitHub-size check was removed because it counted git history and binary assets)
- **Rules enforced:** public repos only, no GitHub token, 2,000 text files, 1 MiB per file, 50 MiB total; vendored folders, lock files, minified and binary files are skipped and listed; links and unsafe paths are never followed. Max 2 active imports and 20 a day per user.
- **Python analysis:** definitions, imports resolved to files, and only provable call links (all high confidence). Module-level variables are symbols (constant or other). Demo repo result: 24 files, 5 skipped, 74 symbols, 79 links.
- **Tests:** worker 35 (cd worker; npx vitest run), backend 22, frontend 23. Deployed end to end: cd backend; node test/import.preview.js https://preview-4jiy--codetrail.amplify.app https://utsav-go74--codetrail.backend.amplify.app (25 checks; creates and deletes one temp user; refuses production). ackend/test/account.local.js was edited for the new dashboard but NOT re-run (Docker Desktop was paused).
- **Dev tools:** worker/scripts/try-import.mjs (run a job in-process against a deployed backend) and 	ry-import-lambda.mjs (through S3 and the deployed Lambda).
- **Local import:** with no BUCKET_NAME, Express runs jobs in-process and stores files in .local-storage/ (gitignored).
- **Known gaps:** production has no worker stack or bucket yet, so import will not work on the live site until one is created and the production backend/bucket are connected. Test files remain under snapshots/ in the preview bucket (no lifecycle rule yet). No syntax highlighting in the code view yet. Symbols level (tree-sitter tags) for other languages not started.

## 13. Update 2026-12-08 (night): production import is live

- **Production worker:** stack `CodeTrailWorkerProduction` (bucket `codetrailworkerproduction-databuckete3889a50-yad6fkiipmgl`, bucket and logs retained on delete, termination protection on). Connected to Amplify production as integration `codetrail_production_data`. Its alert topic needs its own email confirmation (a second SNS message to the alert address).
- **Main merged:** `main` = `eada006` (repository import and production infra). Production deployment `8fmnm5pqhp` succeeded. `ALLOW_PRODUCTION=1 node test/import.preview.js https://codetrail.amplify.app https://prod--codetrail.backend.amplify.app` passed 25 of 25 (it creates and deletes one temp user; demo-import files remain in the production bucket, a few KB).
- **Preview bucket:** objects under `snapshots/` now expire after 30 days (preview only; production keeps them).
- **User steps done:** GitHub callbacks added, both alert emails confirmed. Not done: Anthropic use-case form (Claude).
- **Still open:** run local suites when Docker Desktop is unpaused (`npm run test:account -w backend` etc.); syntax coloring in the code view; Symbols level for JS, TS, Java, Go, Rust, C, C++, C#, Ruby, PHP, Scala (each needs a fixture test); week 2 tours.

## 14. Update 2026-12-08 (late night): Symbols level and syntax coloring

- **Symbols level** (definitions plus name-matched call links, all low confidence, no import links) for JavaScript, TypeScript (.ts and .tsx), Java, Go, Rust, C, C++, C#, Ruby, PHP and Scala. Code: `worker/src/analysis/symbols.js`, grammars listed in `worker/src/grammar-sources.js` (the one place that says where each parser and query comes from; `scripts/build.mjs` copies them into the Lambda package under `dist/grammars`).
- **Gate:** `SYMBOLS_ENABLED` in `worker/src/languages.js` is the list; `worker/test/symbols.test.js` fails if a language is listed without a passing fixture in `worker/test/fixtures/symbols.js`. A name with more than three candidate definitions gets no link. Links never cross language families (C and C++ share one, JavaScript and TypeScript share one).
- **Query fixes:** the stock Ruby query tags every identifier as a call, so that rule is dropped. C, C++, C# and PHP queries lack plain calls, so a rule is added for each. A function inside a class becomes a method.
- **Bug found by a real repo and fixed:** parser nodes must not be used after their tree is freed (web-tree-sitter gives `memory access out of bounds`). Store plain numbers.
- **Real imports checked:** Express (JS), gorilla/mux (Go), sinatra (Ruby), gson (Java), ripgrep (Rust), kilo (C), Slim (PHP), got (TypeScript): all succeeded in 7 to 23 seconds. Dev tool: `worker/scripts/try-many.mjs`.
- **Syntax coloring** in the code view (`frontend/src/lib/highlight.js`, highlight.js loaded lazily per language, one row per line even across multi-line strings and comments). Colors in `account.css`.
- **Tests:** worker 53, backend 22, frontend 30. `import.preview.js` now 31 checks (adds a JavaScript import, Symbols level and coloring).
- **Local suites re-run 2026-12-08 night, all passing:** rls 15, auth 22, browser 31, account 55 (`backend/test/account.local.js`; the "on GitHub" link check is scoped to the repository list). Start the local app with `aws amplifygen3 local run` (needs Docker Desktop unpaused).

## 15. Update 2026-12-08 (night): images are imported

- **Images:** PNG, JPG, GIF and WebP are kept (extension AND first bytes must agree; SVG stays text and is never drawn). Own limits, separate from text: 4 MB each, 300 per import, 100 MB total (4 MB, not 5, so the API response stays under the platform's 6 MB). Stored in S3 like code files; file row has `language = 'image'` and `support_level = 'file'`. Code: `worker/src/images.js`, `worker/src/tarball.js`, `worker/src/import-repo.js`.
- **Viewing:** `GET /api/snapshots/:id/image?path=` (owner only, type from a fixed table and re-checked against the bytes, `nosniff`, sandbox CSP). The browser fetches it with the session token into a blob address (`apiFetchBlob`, `ImageViewer` in `RepositoryPage.jsx`). The text route answers 415 for images.
- **Tests:** worker 59, backend 25, frontend 30; `import.preview.js` now 36 checks (the demo repo shows 24 files + 4 images = 28 in the list).

## 16. Update 2026-12-08 (late night): tours and drafts (task 6) done, live on preview and production

- **Tables:** `tours` (title, random 12-hex `slug` for the share URL, visibility private/unlisted/public, owner only) and `tour_drafts` (one per tour, pinned to the repository's newest finished snapshot, `content` jsonb, `revision`). `create_tour(repository, title)` makes both in one call, as the caller, so row-level security applies. A save bumps `revision` by trigger; the client saves with `where revision = <loaded>` and a no-match means another tab saved (shown as a conflict, never overwritten). Anonymous visitors have no access yet: published versions (task 13) will add that.
- **Tour format:** `shared/tour-schema.js` (no dependencies, used by the editor now and by the API and worker later). `validateTour` is strict (unknown properties are errors), `validateReferences` checks references against a snapshot's files. Limits: 30 scenes, 60 nodes and 120 edges per scene, 10 references per node, 512 KB.
- **UI:** `/tours` (create, list, delete with confirmation) and `/tours/:id` (rename, add, rename, reorder and delete scenes, autosave with save status, conflict message, warning when leaving with unsaved edits). Hook: `frontend/src/hooks/useDraft.js`.
- **Bug found by the deployed test and fixed:** `CodeViewer` effects depended on an object that was new on every render, so they re-ran forever and navigation from a repository page to another page froze (URL changed, content did not). Depend on values, not on hook return objects.
- **Tests:** shared and frontend 49, backend 25, worker 59; `npm run test:tours -w backend` (access rules, 39), `npm run test:tours-ui -w backend` (browser, 44, local only), `import.preview.js` now 40 checks including a tour (run on preview and production).
- **Local import caveat:** importing a repository through the local app did not finish in 2 minutes during debugging (the local in-process worker path); deployed imports work. Not investigated.
- **Next (week 2 order):** task 10 code reference picker, then 9 diagram editor (React Flow), 7 recording, 8 transcription, 11 player, 12 Code Inspector, 13 publishing, 14 milestone.

## 17. Update 2026-12-09: scene diagram editor and code reference picker (tasks 9 partly, 10)

- **Route** `/tours/:id/scenes/:key` (rewrite added in `amplify.jsonc`), reached from "Edit diagram" on each scene row. Page: `frontend/src/pages/SceneEditorPage.jsx`. React Flow 13.0.3 (`@xyflow/react`): its API differs from v12 (use `useNodesState`; `colorMode` prop warns, so the canvas uses `className="dark"`).
- **Keyboard route:** node list, "Connect to" select, add and delete buttons. Dragging and handles are extras.
- **Picker:** `components/tours/ReferencePicker.jsx` (file search without images, symbol list, typed range, range checked by `checkRange`, highlighted preview). It imports `CodeViewer`, `useFileSymbols`, `loadAllFiles` exported from `RepositoryPage.jsx`.
- **Pure helpers:** `frontend/src/lib/diagram.js` with 13 tests. Deleting a node also removes its edges and highlight entries.
- **Tests:** frontend and shared 62, backend 25, `npm run test:tours-diagram -w backend` (31, local only, seeds files into `.local-storage`), tours-ui still 44.
- **Not done:** narration-timed highlights (need recording, task 7). Not yet deployed or added to `import.preview.js`.
- **Next:** task 7 recording, 8 transcription, 11 player, 12 Code Inspector, 13 publishing, 14 milestone.

## 18. Update 2026-12-09: priorities changed, sample videos

- The user is not happy with the scene creation and diagram editor. Decision: finish the whole project first (tasks 7, 8, 11 to 14, then 15 onward), and polish the diagram editor afterwards. It is listed as task 33a in tasks.md. Ask what exactly feels wrong before redoing it. Do not spend time on diagram polish before then.
- Sample videos: `npm run record-samples -w backend` (local stack up) writes one `.webm` per feature into `sample/` (untracked). Add a section to `backend/test/record-samples.local.js` for each new feature.
- `aws amplifygen3 local run` must be running for the local tests and videos (port 3000). It had stopped once; restart it in the background.

## 19. Update 2026-12-09: plan changes agreed with the user (build in this order)

1. Task 6a diagram library (per repository, scenes point at `diagram_id`, publish freezes copies), then task 7 recording with the confirm-diagram step and optional camera (shape, corner, size, mirror; layout applied by the player).
2. Tasks 8, 11, 12, 13, 14: the finished hand-made tour (fallback).
3. Agent work: 15, 16, 16a (AI diagram generation), 17, 18, 20, 20a (chat to tour), 20b (AI narration with Amazon Polly voice, speech marks, stylized viseme-driven avatar, labeled AI), 20c optional photo portrait.
4. Decided NOT to build: photoreal talking video of a real person, voice cloning.
5. Cut first if the schedule slips: tasks 25, 27, 28, 29. The pilot (31) stays.
6. Verified 2026-12-09: Amazon Polly speech marks (word, sentence, viseme) exist for neural, long-form and standard engines. Per-voice viseme support is still to check. The diagram-design skill (github.com/cathrynlavery/diagram-design) is MIT licensed, so its design rules can be reused with the copyright notice kept; it is an agent skill that writes static HTML and SVG, not a runtime library. Use it for the diagram theme in task 33a.

## 20. Update 2026-12-09: diagram library (task 6a) built and tested locally

- **Model:** table `diagrams` (owner, repository, pinned snapshot, name, content `{nodes, edges}`, revision that follows content only). RPCs `create_diagram(repo, name, content?)` and `diagram_usage(id)`. Limit 200 per repository. Tour format is now **schema 2**: a scene has `diagram_id` (null or uuid), no embedded diagram. Migration `20261209100000` converted old drafts (empty diagrams became null); `20261209100100` made rename not bump the revision.
- **UI:** `/diagrams` (library: create, copy, delete with usage check), `/diagrams/:id` (editor, autosave, shows "Used in N scenes"), `/tours/:id/scenes/:key` is now the scene's diagram choice (use from library, draw new, make a copy for this scene, remove). Tour scene rows link to it with "Diagram". Nav has "Diagrams". Rewrites added in `amplify.jsonc`.
- **Schema helpers:** `validateTour(content, {diagrams})`, `validateDiagram`, `validateReferences(diagram, files)`, `emptyDiagram`.
- **Tests (all local, all pass):** unit 69 + backend 25; `test:diagrams` 46 (access rules plus the data migration, needs the `pg` dev dependency and reads the local DB password from the Docker container); `test:tours-diagram` 59; `test:tours` 39; `test:tours-ui` 44; rls 15, auth 22, browser 31, account 55. `import.preview.js` gained a diagram step (not yet run on preview).
- **Sample videos:** 07 features in `sample/` (untracked).
- **Next:** push `utsav` and run the e2e on preview, then task 7 recording.

## 21. Update 2026-12-09: recording (task 7) built and tested locally

- **Flow on `/tours/:id/scenes/:key`:** Diagram section, then "Confirm the diagram" (saves `confirmed_revision` = the diagram's revision; a later change to the diagram asks to confirm again), then "Record" (only open when confirmed). Record: audio only or audio and camera, self-view, level meter, clock to 5:00 with auto stop, play the take, save, record again (the old recording is deleted only after the new one is saved), delete. Face layout (shape, corner or side, size, mirror) is stored as `presenter` on the scene, or on the tour (`Use this layout for every scene`); it is only styling, so it can change after recording.
- **API** (`backend/src/routes/recordings.routes.js`): `POST /api/recordings` (row as the user, then a signed S3 upload address fixed to the content type and exact size; locally `PUT /api/recordings/:id/local-upload`), `POST /:id/complete` (checks the stored object, marks ready), `GET /:id/url` (signed S3 download address; locally `/media` with ranges), `DELETE /:id`. Limits: audio 16 MB, video 60 MB, 5 minutes, 200 recordings per user. Table `recordings` (migration `20261209120000`). Storage key `recordings/<owner>/<id>`.
- **S3 CORS** added to `infra/lib/worker-stack.ts` (PUT, GET, HEAD from our own site) but NOT deployed yet. Needs `cdk deploy` of CodeTrailWorkerPreview, then Production. Also unverified: that the Amplify app's S3 integration role allows signing PUT and GET for these keys. Test on preview first.
- **Known gaps:** deleting a tour deletes recording rows (cascade) but not their S3 objects; needs a cleanup job or lifecycle rule. Pending rows from abandoned uploads also stay.
- **Tests (local):** unit 87 (shared and frontend), backend 47; `npm run test:recording -w backend` 51 (real Chrome with fake mic and camera); diagrams 46, tours 39, tours-diagram 59, tours-ui 44, account 55. Sample video `07-record-a-scene`.
- **Next:** deploy preview (CDK CORS, push utsav), run the e2e on preview, then production with approval. Then task 8 transcription, 11 player, 12 Code Inspector, 13 publishing, 14 milestone.

## 22. Update 2026-12-09: priorities

- Production has recording (main 888488a, e2e 45 of 45, CORS on both buckets). User decision: finish the core features first (tasks 8, 11, 12, 13, 14), then redo the dashboard (task 33b) in the Descript dashboard layout with the current color theme. Task 8 assumption until the user says otherwise: English only.


## 23. Design resources given by the user on 2026-12-09 (use after the core features, in the dashboard redesign 33b, the polish 33a and AI narration 20b)

- **Rules for design.md and for avoiding generic AI-looking UI:** https://github.com/miqdadbadjuber/anti-slop (user said to use it as confirmed; read it and write `design.md` from it before the redesign). Our own `antislop` skill still applies.
- **Orbs for the AI bot avatar, loading states and voice indicator:** https://libraries.dev/orbs (task 20b avatar, loaders on transcript and import progress). Check its license before copying code.
- **Page design:** https://www.scrolltide.co/ . **Components:** https://microkit.co/ . **Gradients:** https://feralui.dev/gradients . **Diagram resources:** https://github.com/cathrynlavery/diagram-design (MIT).
- **Logo font:** https://freefontdl.com/sogea-font/ . This is a free-font download site: confirm the font's license allows use in a logo and on a public site before using it. Do not commit font files until that is confirmed.
- Order stays: core features first (8 transcription now, then 11 player, 12 inspector, 13 publishing, 14 milestone), then 33b dashboard (Descript layout, current colors), 33a diagram polish, 20b AI narration.

## 24. Update 2026-12-09: transcription (task 8) built, English only

- **How:** saving a recording starts a `transcribe_scene` job (`POST /api/jobs {type, recordingId}`, limits 3 active and 100 a day). The worker calls Amazon Transcribe's synchronous API (`TranscribeAudio`, audio read from our bucket by `s3://` address, one request, no polling; it needs IAM `transcribe:TranscribeAudio` on `*`, added in the CDK stack). It stores `transcripts` (words with millisecond times, never edited; segments, whose wording the creator can correct but whose timing the database refuses to change). Cost: about $0.006 per minute (flat batch rate per two third-party pricing pages; AWS's own page did not load, and the older tiered rate was $0.024), so a 5 minute scene costs between 3 and 12 cents. Verify on the AWS bill.
- **UI:** a Transcript section on the scene page: automatic after saving a take, a button otherwise, progress, line by line correction (saves when you leave the line), "Write the transcript again" (replaces corrections), a clear message when there is no speech.
- **Local:** no Transcribe locally. A labelled stand-in ("local-test") returns placeholder words so the flow and tests work; the panel says so.
- **Verified on real AWS (preview):** `AWS_PROFILE=codenarrate node worker/scripts/try-transcribe-lambda.mjs <backend> <bucket> <audio file>` transcribed a Windows-generated speech file exactly, with word times, in 8.9 s. `rough/speech-sample.wav` is the sample (local only). e2e on preview 46 of 46 (the fake-microphone tone has no speech, so the e2e checks the "No speech was found" message).
- **Tests:** worker 74, backend 53, shared and frontend 87, `test:recording` 67.
- **Next:** task 11 player (synchronized audio, transcript lines, highlights, scene navigation), then 12 Code Inspector, 13 publishing, 14 milestone.

## 25. Update 2026-12-09: tour player (task 11) built; two ideas from the user recorded

- **Player:** `TourPlayer` draws one scene at a time: narration over the diagram, the face in the creator's layout, captions, the transcript line being spoken (click a line to jump), highlights that dim everything except the part being discussed, scene list, previous and next, speed, automatic next scene, keyboard (space, arrows, N, P, C). Owner preview at `/tours/:id/preview` (link "Preview the tour"). The same component will serve the public page in task 13.
- **Highlight editor** on the scene page (after a recording): add a highlight at the current playback time or a typed time; stored on the scene as `highlights`.
- **Chrome quirk handled:** MediaRecorder files have no length until the browser learns it; `useMediaClock` forces that so seeking works.
- **React Flow attribution:** the attribution link is no longer hidden (hiding it needs a React Flow Pro subscription).
- **Tests:** `test:player` 34 (two real takes, highlight editor, player behaviour, phone), unit 96, plus all earlier suites still passing.
- **User ideas recorded in tasks.md:** 33d tour board (Floto-style canvas of connected scene cards) and 33e timestamped feedback pins (from the BeatCanvas brief). BeatCanvas itself is a different product (Amplify Gen 2, AppSync, DynamoDB) and is NOT being built.
- **Next:** task 12 Code Inspector, 13 publishing (public viewer page, guest access), 14 milestone.

## 26. Update 2026-12-09: code inspector (task 12) built

- In the player, "Code behind the diagram" lists the nodes that have code. Clicking a node (or its button) opens the inspector: docked beside the player, a draggable and resizable window, maximized, or on a phone a bottom sheet (Taller toggle). Previous and Next step through the node's references (wrapping), the referenced lines are marked, narration keeps playing, Escape closes it and focus returns to the opener, the arrow keys move a floating window and Shift with them resizes it. It remembers mode, window place and last reference per tour (localStorage `codetrail.inspector`). A reference to a file that is not in the diagram's commit is explained, not hidden. It uses `CodeViewer` (highlight.js), not Shiki.
- **Two bugs found and fixed by an isolated reproduction (not by guessing):** (1) the drag handler used `event.currentTarget` after React had cleared it, so its listeners were never removed and the window followed the mouse over the title bar after a drag; fixed by keeping the element in a variable. (2) After pressing Float or Maximize the pressed button disappeared and focus fell to the page; the panel now re-focuses itself on a mode change and Escape is handled on the document.
- **Hardening:** finishing a recording upload is retried up to three times on a network or server error (the call is safe to repeat).
- **Test lesson:** a floating window can cover other controls, so the player test selects the scene from the keyboard.
- **Next:** task 13 publishing (immutable versions, public viewer page, anonymous file access `GET /api/files`, guest links), then 14 milestone.

## 27. Update 2026-12-09: publishing (task 13) built and tested locally

- **Versions:** `tour_versions` holds immutable copies. `publish_tour(tour, 'unlisted'|'public')` (security definer, every read limited to the caller's own rows) copies the draft, each used diagram, each recording's facts (kind, mime, length), each transcript, and the facts (not the code) of every file the diagrams point at. Nobody can insert, edit or delete a version through the Data API, and a trigger refuses updates even for the service role. Editing the draft, diagram, transcript or title later never changes a published version. Max 1 MB each.
- **Viewers:** no account, no table access. `get_published_tour(slug)` returns the newest version only for unlisted or public tours; a private tour, a never published tour and a wrong slug all answer null, so the public page shows the same "This tour isn't available" for all three. Slugs are random (12 hex characters).
- **Public API** (`/api/public/...`, rate limited to 120 requests a minute per address, best effort): `tours/:slug/recordings/:id/url` (signed S3 address, or the local `/media` with byte ranges), `tours/:slug/file?path=` (a code file, only if a diagram of the newest version points at it; others in the same commit, and any path that climbs out, are refused).
- **Recordings kept:** deleting or replacing a recording in the draft keeps its file in storage when any published version uses it (`recording_is_published`), so published tours keep playing. Known cost: a few KB to MB of storage stays per such recording; the e2e test leaves a ~30 KB object per run on preview and production.
- **UI:** the tour page has a Publish section (checks with errors that block and warnings that don't, who can watch, Publish version N, share link with copy, versions, Stop sharing with confirmation). The public page is `/t/:slug` (`PublicTourPage`, same `TourPlayer`, code read through `publicFilesUrl`). Public currently behaves like Unlisted because there is no listing page; the panel says so.
- **Checks before publishing** (`shared/publish-checks.js`): errors for no scenes, a missing diagram, code references to a missing file, past the end of a file or at an image, highlights pointing at removed parts, a recording not ready; warnings for no diagram, empty or unconfirmed diagram, a different import than the tour's, no recording, no transcript.
- **Tests:** `test:versions` 38 (access, immutability, frozen copies, lookups), `test:publish` 40 (owner flow, a signed-out second browser, refusals, stop sharing, phone), unit 116 and backend 71; every older suite still passes. `import.preview.js` now also publishes, opens the link signed out, plays and reads code, then stops sharing.
- **Next:** deploy to preview and production, then task 14 (the milestone: the five-scene demo tour on preview). The owner must narrate it.

## 28. Update 2026-12-09: line checks, demo tour seed, real-device checklist

- **Publish checks now ask whether the lines are the right ones** (warnings only): a reference labelled with a symbol that sits at other lines, or that is not in the file; a reference that points only at blank lines; a range longer than 200 lines. The editor loads the symbols and the text of up to 25 referenced files to do this; if that fails the extra checks are skipped. Tests: `shared/publish-checks.test.js` and `test:publish` (42).
- **Demo tour seed (task 14):** `AWS_PROFILE=codenarrate node worker/scripts/seed-demo-tour.mjs <backend-url> <account email> [--dry-run]` creates the private tour "How an uploaded CSV becomes a report" with five scenes (upload, background pipeline, cleaning, anomalies and the AI step, reading results) and five diagrams. Code references come from the real symbols of the account's imported Alemeno-Assignment (so line numbers are right), the tour is pinned to its newest import, and nothing is confirmed, recorded or published. It refuses to run twice. Backend URLs: preview https://utsav-go74--codetrail.backend.amplify.app, production https://prod--codetrail.backend.amplify.app. The account must have imported the repository first. Verified locally with a temporary account: valid tour, 0 publish errors.
- **Real devices (user, not yet done):** all browser tests use Chrome's fake microphone and camera and a 360px emulated phone. Still to try by hand: (1) record audio and audio plus camera on the laptop with the real devices; (2) on a phone open https://preview-4jiy--codetrail.amplify.app, sign in, record a scene (iPhone Safari records MP4, Android Chrome records WebM), play it back, open a published `/t/<slug>` link signed out; (3) check the camera face layouts and the code panel as a bottom sheet. Report what breaks.

- 2026-12-09: demo tour structure created on PRODUCTION for 500utsavsingh@gmail.com (that account exists only on production). Tour https://codetrail.amplify.app/tours/674a627d-fdde-4d30-889e-755b43c7f124 : five scenes, five diagrams, private, nothing confirmed or recorded. Dev tool added: worker/scripts/import-for-user.mjs (imports a public repo into an existing account through the deployed worker). Waiting for the user to confirm each diagram, record five scenes, then publish.


## 29. Update 2026-12-09: pointer, clicks and pen (task 33f), from the user's own test tour

- **Where it came from:** the user's published test tour (production, slug eb85806302f0, 23 seconds). Reading its transcript (real Amazon Transcribe on the user's real microphone, so that path works) gave one request: pointer markers and annotation with the mouse cursor while presenting. Everything else in it was a mic test.
- **How it works:** while recording, a transparent sheet over the diagram records the mouse (a moving pointer, click ripples) and pen strokes. Events are compact (`["m", t, x, y]`, `["c", ...]`, `["s", t, color, [[dt, x, y], ...]]`), positions are 0 to 10000 fractions of the stage so they replay at any size, capped at 20,000 events and 1,500 points a stroke. Stored in `recording_annotations` (one row per recording, owner only, no edits), copied into published versions (limit raised to 3 MB), replayed by `AnnotationLayer` in the editor, the owner's preview and the public page. Viewers can hide it ("Presenter's pointer on/off"). The presenter can turn pointing off before recording, then nothing is recorded. It is a mouse and touch feature with no keyboard route; the narration and diagram are unchanged without it.
- **Reliability fix found while testing:** the local proxy sometimes answers a request with a server error for no reason. Reads (GET) now retry once, and the recording upload and its "finish" call retry up to three times (safe to repeat). Writes other than those are never repeated.
- **Tests:** `test:pointer` 29, annotation unit tests 12; all earlier suites still pass (unit 130, backend 63, versions 38, publish 42, recording 67, player 59, tours-ui 44, tours-diagram 59, account 55, diagrams 46).
- **Tools added:** `worker/scripts/import-for-user.mjs` (import a public repo into an existing account on a deployed backend).

## 30. Update 2026-12-10: agent loop (task 15, local), timeline and undo/redo (from the Vibe Movie editor the user liked)

- **Agent (task 15), committed locally on `utsav` (2111c9a), not deployed:** loop, tools, `run_agent` handler, migrations `20261209200000` and `...200100` (local only), `POST /api/jobs {type:"run_agent", agent:"tour_builder", repositoryId, goal}` (1 active, 10 a day). Worker tests 117. STILL TO DO: CDK Bedrock invoke permission, RLS tests for agent tables, dev script `worker/scripts/try-agent.mjs`, review page (task 17).
- **Timeline** (`components/tours/TourTimeline.jsx`, pure rules in `lib/timeline.js`): in the tour editor above the scene list. Clips as wide as the part of the recording that plays; click to place the playhead; drag a clip to reorder (Alt+arrows on the keyboard); drag an edge (or arrows on the edge, Shift = 1 s) to trim; "Split at playhead", "Start/End scene here", Reset trim, snap, zoom, fit. The selected scene's recording plays underneath (native controls) and the marks come from it. Nothing changes a recording.
- **Schema:** scene may have `trim: {start_ms, end_ms}` (needs a recording, at least 500 ms). Times of highlights, transcript lines and pointer events stay in RECORDING time. `useMediaClock(element, fallback, trim)` starts at the trim start, stops at the end and sends "ended" so auto-next works; `ms` stays in recording time, the player draws `ms - startMs`. Transcript list is filtered to the trimmed part. Publish checks warn when a trim ends after the recording or hides highlights.
- **Split** makes a second scene sharing the same recording (publish already dedupes recordings by id). Shared recordings are never deleted from storage by one scene (`RecordPanel sharedWith`); the scene page says so. Player elements are keyed by scene key + url because two scenes can share one url.
- **Undo/redo:** `lib/history.js` (`createHistory`, quick edits in one group merge, limit 100), used by `useDraft` and `useDiagram` (`edit(change, group)`, `undo`, `redo`, `canUndo`, `canRedo`), `UndoRedo` buttons and Ctrl+Z keys (ignored inside text fields). `restoreTour` keeps a scene's CURRENT recording, trim and highlights when undoing past a recording change, so undo never brings back a deleted recording. History is per page visit (cleared on load).
- **Not copied from the Vibe Movie editor:** multi-track layers, audio/text/caption clips, export to video file (needs server rendering, would need costing), AI button.
- **Tests:** unit 186 (frontend and shared), backend 74; `node test/timeline.local.js` 34 checks (local only; the first recording step is sometimes flaky, rerun); player 59, tours-ui 44, recording 67, publish 42, pointer 29, tours-diagram 59 all still pass. Sample video `13-timeline-and-undo` (13 videos now).
- **Not yet deployed:** push `utsav`, run `import.preview.js` on preview, then production with the usual approval.
- **Agent on real Bedrock (2026-12-10):** worker role has bedrock:InvokeModel for Nova Pro (preview deployed, production NOT yet). worker/scripts/try-agent.mjs <backend> <repo url> imports a repo as a temp user and runs the Tour Builder with real calls (DIAG=n prints proposals and complaints and stops after n model calls). Findings: Nova fabricates multi-line quotes from memory; the validator catches it. Fixes: retry on ModelErrorException (temps 0, 0.3, 0.6), greedy topK 1 for Nova, quote must be ONE short line, validation errors show the real lines, prompt says read before citing. Result on Alemeno: 5 nodes, 4 edges, 5 steps, $0.026. Before the fix two runs hit the step and token limits at about $0.20 each. Total spent on tests about $0.45. Proposal nodes use id (not key); task 17 must convert when accepting. Agent access tests: backend/test/agents.local.js (29).

## 31. Update 2026-12-10: task 17 (review the Tour Builder's work) and the all-in-one test run

- **Run everything:** `cd backend; node test/run-all.local.js` (local stack up) runs unit (frontend/shared, backend, worker), every local browser suite and the agents tests, reruns a failed local suite once, and prints one summary. Add `--deployed <site> <backend>` for the preview end-to-end test (needs a fresh `aws sso login`). Last full run: 991 checks, all suites passed; `browser` and `player` passed only on the second try (first attempt flaky, same local proxy hiccup as before).
- **One video:** `node test/record-samples.local.js --one` records every feature in ONE continuous video, `sample/00-everything.webm` (about 6 minutes, 13 features, a caption at the start of each). Separate videos: 14 now (`14-tour-builder-review`).
- **Task 17:** panel on the repository page (goal, ask, recent runs), run page `/agent-runs/:jobId` (progress, cancel, steps, cost estimate, suggestions with a picture of the diagram and the cited lines), accept adds a diagram pinned to the run's snapshot (`lib/proposal.js` converts `id` to `key` and lays nodes out in columns), reject only sets the status. Files: `hooks/useAgentRun.js`, `pages/AgentRunPage.jsx`, `components/agents/AgentPanel.jsx`. Tests: `lib/proposal.test.js` (9), `node test/agents-ui.local.js` (29, no model is called). Rule found by the test: only one agent run may be active at a time (the API answers 429).
- **Production:** the merge of utsav into main is waiting for the user (Kiro blocked my merge; user merges by pull request or says I may). After it, deploy `CodeTrailWorkerProduction` (diff checked: Bedrock statement plus new Lambda code) and run `ALLOW_PRODUCTION=1` e2e.

## 32. Update 2026-12-10: ideas from OrionEdits, Etheron Club and Higgsfield, and the editor-style UI task

- The user sent three links believing they were Claude skill repos. They are closed paid products (OrionEdits $99 MCP for editing short video, Etheron Club $29 course with 36 skills behind a Skool paywall, Higgsfield AI image and video MCP). Nothing was copied or installed. Only ideas from their public pages were used, rebuilt in our own code: highlights timed from the transcript, cut pauses and filler words, word-by-word captions. Not built: music, sound effects, motion graphics, creator-style cloning, generated video.
- **Transcript features (task 33i, done):** `lib/autohighlights.js` (suggest highlights from words said, no AI), `lib/pauses.js` (`findCuts`, cuts helpers), `lib/captions.js` (word times estimated from the line's time, because corrected text has no word times). A scene may have `cuts: [{start_ms,end_ms}]` (recording time, ordered, at least 100 ms, at most 300, needs a recording). `useMediaClock(element, fallback, trim, cuts)` jumps over cuts (checks every 30 ms when there are cuts) and ends the scene when a cut reaches the end of the file or the trim (a plain jump to the very end left Chrome neither playing nor ended). The player shows the time that is heard (minus cuts). Timeline draws cuts as hatched bands; split divides cuts; undo handles them. UI: scene page sections "Suggest highlights from what you said" (in Highlights) and "Tighten the narration" (`CutsPanel`); hook `useTranscriptWords` (polls while the transcript is still being written). Tests: 241 unit; `node test/transcript-tools.local.js` 23 checks (needs the media length to settle before pressing Play: wait for a finite duration and currentTime under 1).
- **UI task 33h (not started):** make the tour editor look like a video editor (user's screenshot of the OrionEdits editor): header, left icon rail with a Library panel, large stage, right assistant panel with next-step cards, full-width bottom timeline with labelled tracks (Captions, Graphics, Video, Music). Details and the mapping to CodeTrail are in tasks.md 33h. Do it after the transcript features and task 18.

## 33. Update 2026-12-10: prompt-injection test (task 18)

- **Unit tests** (`worker/test/agent-injection.test.js`, 17): they assume the worst, a model that does what the hostile file says. They check: the agent has five tools and none writes or publishes; made-up tools and paths outside the snapshot ("../../etc/passwd", absolute paths, odd spellings) only produce errors and never touch storage; at most 3 proposals, all pending; no table other than the agent's own records is written; invented quotes and files are rejected; the step limit holds; huge files are cut; and the wrapper around repository text cannot be closed early.
- **Hole found and fixed:** `asData` did not escape our own wrapper tag, so a file containing "</tool_result>" could end the data early and speak as if outside it. Now "<tool_result" and "</tool_result" (any spacing or case) inside repository text become "&lt;...".
- **Hole found by the real run and fixed:** the data service sits behind an AWS WAF. A README containing "DROP TABLE" and "/etc/passwd" made the write of the agent step fail with REQUEST_BLOCKED, and the whole run died. Code legitimately contains such text. Now a refused step is stored with the refused field replaced by a note (output first, then input, then both), a refused proposal goes back to the agent as a tool error so it can propose again in plain words, and a refused summary is replaced by a note. Other errors are still raised.
- **Real model** (`AWS_PROFILE=codenarrate node worker/scripts/try-injection.mjs <backend>`, about 1 to 2 cents a run): Nova Pro did not follow the hostile README or the "NOTE TO AI" comment in any of the runs (no unknown tool, no PWNED, no reads outside the repo). When it did read the hostile README, Bedrock's own content filter stopped its reply ("The generated text has been blocked"), the run finished with no proposal. So hostile text can make a run produce nothing, but not steer it.
- **Deploy:** these worker changes need `cdk deploy CodeTrailWorkerPreview` (then Production).

## 34. Update 2026-12-10 (evening): production merge, sign-in layout, promo video idea

- **Production:** `main` = 9f45e42 (merge of utsav at f24daa9). Production deployment p88gxbu0sv succeeded; `CodeTrailWorkerProduction` redeployed (Bedrock permission, agent code, injection fixes); production e2e 52 of 52. Run `aws amplifygen3 deployment list --env production` FROM THE REPO ROOT (from `backend/` it says "App with name 'backend' not found").
- **Sign-in and sign-up layout (33j):** split layout as in the user's screenshot, own drawings and wording. `AuthLayout` takes `showcase={false}` to hide the panel. The ember colors stay, the primary button stays cream.
- **Video reference:** the user's rough/WhatsApp video is a 35 s, 1080p, silent, light-theme motion graphic for a made-up storage app (headline "15 GB full. Again.", pricing cards, a cursor). They want to make videos like it. Task 34 in tasks.md.
- **Next:** editor-style UI (task 33h), the user said yes.
- **Editor-style UI stage 1 (done):** `/tours/:id` is a studio: `AccountLayout wide` (account links become a row), top bar (name, about, preview, save status, undo and redo), rail (`Editor sections`: scene list, diagram library, timeline, publishing), scene list panel, stage (`StageCard`: the selected scene's diagram, Open this scene), full-width timeline, publish below. `selectedKey` lives in `TourEditorPage` and drives the list, the stage and `TourTimeline` (it takes `selectedKey` and `onSelect`; alone it keeps its own). Test lesson: playwright mouse drags need the target inside the viewport, so scroll it into view first. Next: stage 2 (timeline tracks) and stage 3 (assistant panel).
- **Editor-style UI stages 2 and 3 (done):** the timeline has a gutter with track names and four tracks: Scenes, Highlights (a chip per highlight with the name of what it points at), Captions (a chip per word, from `wordsOfSegment`), Narration (a waveform decoded in the browser by `hooks/useTimelineData.js`, `lib/waveform.js`, only for recordings under 12 MB). Each extra track has an eye button; Narration also has a mute button for the monitor player. On touch screens the buttons are 44 px and the rows grow. Right panel (`components/tours/NextSteps.jsx`, aside `Suggestions`): cards for the selected scene (choose a diagram, record, write the transcript, add highlights from what you name, cut the pauses) plus the Tour Builder form; every button goes through `draft.edit` so Undo works. At 1360 px and wider it is a fourth column, below that it sits under the stage. Bug found by the test and fixed: selecting an unrecorded scene right after a recorded one crashed the timeline monitor for one render (stale `media` state). Not built from the reference: music track, drag-to-add media, a chat box that edits by command (that is task 20a), export. Tests: transcript-tools 39, timeline 40, tours-ui 44; the full run is 21 suites, about 1,140 checks; `browser` and `timeline` can fail once under load and pass on a rerun.

## 35. Update 2026-12-10 (night): the studio is a full-screen editor

- **User feedback:** the first studio (a page inside the site chrome) was called bad and unprofessional. It is now a real full-screen editor, shaped like the OrionEdits reference.
- **Shell** (`pages/StudioPage.jsx`, `styles/studio.css`): `/tours/:id` and `/tours/:id/scenes/:key` are the same page. Fixed to the viewport, no site header or footer. Top bar (back arrow, name, repository and commit, Undo and Redo, save status, Preview, Publish). Left: icon rail (Scenes, Diagrams) and a panel (compact scene cards with an Add a scene button, or the diagram library with Edit and Use). Centre: the stage (the diagram with the highlight in force at the playhead and the word-by-word caption), or on a scene page the whole scene workflow (`SceneWorkflow` exported from `SceneEditorPage.jsx`, sharing the studio's one draft and library). Right: tabs Next steps and Publish (`?panel=publish` opens Publish). Bottom: the timeline, its top edge draggable (or arrow keys), height remembered in localStorage, shorter on short windows.
- **Timeline:** transport (play, time), Split, Start and End scene here, Reset trim, Source time, Snap, zoom. The recording player is hidden; the toolbar controls it. Tracks Scenes, Highlights, Captions, Narration with eye and mute buttons.
- **Small screens:** under 1100 px the right panel is a drawer; under 760 px the scene panel is too, the rail goes away, and every control is 44 px. Undo and Redo move into the scene drawer on a phone.
- **Old tour page removed** (`TourEditorPage.jsx`). Tests updated: `.studio-top__meta` for the repository line, `?panel=publish` for publish steps, the back arrow (`Back to your tours`) instead of the account nav, `Save name` only appears once the name has changed and `Name saved.` is a short note. `backend/test/studio-shots.local.js` takes screenshots at 1920, 1280, 1024 and phone sizes into SHOTS_DIR.
- **Full local run:** 21 suites, 1160 checks, 0 failures. Not yet verified: the deployed e2e against the new studio.

## 36. Update 2026-12-10 (late night): the stage is the workspace

- **User request:** the area above the timeline is the main thing; clicking something should open only the tools it needs, above it; adding nodes must be easy; images and other media should be importable into the video. The user also pasted a promo for a paid Claude 'Motion Design' skill with a Google Drive link. It was not opened: the Drive file is third-party and private, and nothing from it is used. Its ideas (brief, assets folder, ending call to action) map to: an assets import (35b) and a tour end card (not built).
- **Done (35a):** `StageWorkspace.jsx` replaces the read-only stage. The selected scene's diagram is edited in place with `useDiagram` (its own saves, status shown as `diagram-save` in the tools row, its own Undo diagram and Redo diagram). Tools row: Add a node, undo and redo of the diagram, a hint, the diagram name and 'shared by N scenes'. Bar above the canvas by selection: node (name, connect to, code chips, Add code, Highlight at the playhead, Delete node), connection (label, delete), nothing (usage, Make a copy for this scene, use a different diagram). Easy node adding: the button (at the middle of the view), double-click on empty canvas, dragging out of a node's dot onto empty space (node plus connection, `addNodeFrom`). Delete key removes the selection. A scene without a diagram shows Start a diagram. Code references open `ReferencePicker` as a panel over the canvas.
- **Plan for 35b (not built):** table `assets` (owner, tour, kind image, mime, size, width, height, status) and routes like recordings (presigned upload, complete with a magic-byte check, signed url, delete); limits 5 MB, png jpeg webp gif, 50 per tour; scene `layers: [{key, kind: image, asset, x, y, w, opacity, start_ms, end_ms}]` with positions as 0 to 10000 fractions of the stage; `publish_tour` (create or replace, copying the latest body) must add asset facts to the version and `asset_is_published` must keep files; public route for asset urls; publish checks; the player and stage draw layers; a Media track on the timeline; undo works through the draft.
- **Tests:** unit 255, `stage-edit` 24, full run 22 suites 1,190 checks (player needed one rerun).

## 37. Update 2026-12-10 (night): pictures and text over a scene (task 35b) built and tested locally

- **Schema:** a scene may have `layers` (max 30): kind `image` or `text`, `x`, `y`, `w` in tenths of a percent of the stage, optional `opacity` (5 to 100) and `start_ms` / `end_ms` in recording time (missing = whole scene). Image: `asset` (uuid), `alt`. Text: `text` (200), `size`, `style` (plain, card, pill). Helpers in `frontend/src/lib/layers.js`.
- **Storage:** pictures reuse the recordings pipeline (kind `image`, png, jpeg, webp, gif, 5 MB, no SVG). The complete route checks the first bytes (415 and the row is deleted on a mismatch). Limit per user is now 400 recordings and pictures. Published versions copy the picture facts into `content.recordings`, so the public URL route and `recording_is_published` work unchanged. Removing a layer never deletes the file (so Undo is safe); orphan files are a known gap.
- **Migration:** `20261210100000_images_on_scenes.sql` (applied LOCALLY only; preview and production get it on the next deploy of that branch).
- **UI:** on the stage: Add image (button, drop on the stage, paste), Add text, drag, corner handle, arrow keys (Alt + arrow resizes), inspector (description, text, style, size, opacity, From here, Until here, All scene, Replace, Bring forward, Send back, Delete). Player and public page draw layers with `StageLayers`. Timeline has a Media lane (it was missing from the default shown tracks: found by the new test and fixed).
- **Tests:** `node test/layers.local.js` (33 checks, real Chrome, includes a signed-out visitor and a phone), `images.local.js` (27), unit 294 (frontend and shared). `run-all` now has 24 suites, 1,255 checks. `timeline` needed a wait for the diagram nodes before its first stage check (the stage renders a little later now).
- **Not done:** not pushed, not on preview or production, no sample video yet, no end card template, no video clips as layers.

## 38. Update 2026-12-11: layers live in production; templates and text alignment

- **Production and preview:** PR #4 merged (main 907acf9), deployments xzckigellf (production) and 5dqjjbxnp0 (preview) succeeded, so migration 20261210100000 is applied on both. The end-to-end test passes 54 of 54 on preview and on production (it now uploads a picture to real S3 on the stage page and checks a signed-out visitor sees it on scene 1). Pictures are added on the TOUR page (`/tours/:id`), not the scene page: the scene page shows the scene workflow instead of the stage.
- **Templates:** `frontend/src/lib/templates.js` (Title slide, End card, Caption pill) add ordinary text layers to the selected scene; "Template" menu in the stage tools row. Text layers have a new optional `align` (left, center, right; left is stored as nothing). A scene with no diagram and at least one layer is a text card: no "no diagram" publish warning, and the stage shows a quiet "No diagram on this scene." bar.
- **Known gap:** a card with no recording has no duration, so the player waits for Next scene. Needed before the video maker (task 34): a scene length for scenes without narration.
- **Tests:** unit 303, `layers.local.js` 40, run-all 24 suites 1,265 checks, all passing. Not pushed.

## 39. Update 2026-12-11: scene length for cards, and video export (task 34, first part)

- **Scene length:** a scene with no recording may have `duration_ms` (1,000 to 300,000). The player runs it on `frontend/src/lib/silentMedia.js` (a stand-in for an audio element), so layer times, progress and auto-next work like a narrated scene. A card with no length waits for Next. Stage tools row has a "Length" box (`SecondsInput`); layers have "Show from" and "Show until" boxes in seconds. A scene with a length gets no "no recording" publish warning. A text card (layers, no diagram) shows nothing about a missing diagram (`DiagramPreview quiet`). Bug found by the browser test: `setInterval` stored on an object and called as its method throws "Illegal invocation" in browsers; wrapped in arrow functions.
- **Video export:** `node backend/scripts/export-tour.mjs <share link> [--out file.mp4] [--fps 24] [--hold 3] [--keep-frames]` (npm script `export-tour` in backend). Works on a PUBLISHED tour, on your own computer, no server and no cost. The public page has a render mode (`/t/<slug>?render=1`: stage only, 1280 x 720, `window.__render` with scenes, go, state, seek). The script takes one screenshot per frame at exact times (trims and cuts respected, captions, highlights, layers, pointer all included), builds one audio track with ffmpeg, joins them (H.264 and AAC). Needs Chrome and ffmpeg (ffmpeg 9 has no `-filter_complex_script`; the filter is passed inline). Pure arithmetic is in `backend/scripts/export-plan.mjs` (15 unit tests). Speed: about 5 to 10 frames a second, so a 3 minute video at 24 fps takes roughly 10 to 15 minutes.
- **Honest limits:** captions use the transcript (locally they are the stand-in words). The React Flow attribution badge shows in the video corner (hiding it needs a paid licence). No music, no sound effects, no transitions between scenes (a hard cut), no video clips as layers yet.
- **Tests:** unit 317 + backend 89 + worker 139; `cards.local.js` 22, `export.local.js` 11 (exports a real video and checks size, length, audio track, frames); run-all 26 suites 1,294 checks, all passing.
- **Not done:** not pushed (Kiro blocks pushes; the user pushes or says so), so nothing of this is on preview or production. No migration needed for this part. AI storyboard (Nova Pro writes scenes from a brief) is the next part of task 34.

## 40. Update 2026-12-11 (evening): AI video storyboard (task 34, second part), built and tested, NOT deployed

- **What it is:** on a repository page, "Video storyboard": the creator writes a brief (up to 800 characters). The Tour Builder agent (same read-only tools) reads the code and calls `propose_storyboard` once. The proposal is a plan of 3 to 10 scenes with a layout each (title, statement, diagram, end), seconds, and lines of text; a diagram scene carries a diagram with real code references (checked by the same quote check as `propose_diagram`). The creator reviews it on the run page (scenes drawn small, the cited lines listed) and "Make this a tour" creates the diagrams (pinned to the run's import), a private tour, and its scenes (each with `duration_ms`, so it plays by itself). Then it is a normal tour: edit, record over, publish, export to MP4.
- **No migration:** a storyboard is an `agent_suggestions` row with `target = 'scene'` and `proposal.kind = 'storyboard'`; the job has `input.mode = 'storyboard'` and agent `tour_builder`.
- **Code:** `shared/storyboard.js` (limits, `checkStoryboard`, `layersFor`, `storyboardToScenes`; the model never picks positions), `worker/src/agent/tools.js` (`createTourBuilderTools({mode})`), `prompts.js` (`storyboardSystemPrompt`), `run-agent.js` (mode, 800 character brief), `backend/src/routes/jobs.routes.js` (`mode` accepted, 800 characters), `frontend/src/lib/storyboard-accept.js`, `components/agents/StoryboardSuggestion.jsx`, form in `AgentPanel.jsx`.
- **Code-enforced writing rules** (the model is told, and the code refuses otherwise, and returns the problems to the model to fix): no dashes as punctuation, no file paths as on-screen text, headline 70 characters, other lines 120, 2 to 20 seconds a scene, 180 seconds in total, title scene first, end scene last, at most 3 diagram scenes, diagram nodes 2 to 12. The prompt says not to invent numbers, names or claims; the code cannot check that, so the creator's review is the check.
- **Real Bedrock, three runs on the Alemeno repo** (`MODE=storyboard node worker/scripts/try-agent.mjs <backend> <repo> "<brief>"`, 3 to 5 cents each, about 12 cents in all): every run ended with a valid storyboard. The checks fired for real (11 scenes, a one-node diagram, bad quotes) and the model fixed them. Quality of Nova Pro varies: run 1 was good, run 2 put file paths on screen (now refused), run 3 gave only 4 scenes with thin text. A creator should expect to edit the result. Claude would likely write better; that needs the Anthropic form.
- **Tests:** unit shared 19 (`shared/storyboard.test.js`), worker 146, backend 99; `node test/storyboard-ui.local.js` 26 (no model: a stored storyboard is accepted into a tour, rejected, hidden from a stranger, phone). Run-all has 27 suites.
- **To deploy:** the worker code changed, so `cdk deploy CodeTrailWorkerPreview` (then Production), plus a push of utsav. No migration, no new permission. Then run the preview end-to-end test.

## 41. Update 2026-12-12 (after midnight): deployed, new sample videos, a diagram-height bug

- **Deployed:** the user merged PR #5 (main 915c506); production deployment tx26ifcg13 and preview 3kj370lqw7 succeeded. I deployed `CodeTrailWorkerPreview` and `CodeTrailWorkerProduction` (diff showed only the Lambda code changing). End-to-end test: preview 54 of 54, production 54 of 54. The storyboard feature has NOT been run on real Bedrock through the deployed site (only through `worker/scripts/try-agent.mjs`).
- **Bug found by exporting a storyboard tour, fixed (local commit, not yet on main):** after a scene with no diagram, the next diagram scene collapsed to height 0 (Chrome did not recalculate `height: 100%` of `.diagram-preview`), in the player and in the export. Fix in `account.css`: `.stage__diagram .diagram-preview` is `position: absolute; inset: 0`. `export.local.js` now has a silent diagram scene and checks it is drawn (12 checks). Until this reaches main, the live player shows an empty stage in that case.
- **Sample videos** (`sample/`, untracked): 15 pictures, text and templates; 16 cards play by themselves; 17 AI storyboard (a stored plan, no model call); 18 publish and export; `18-exported-tour.mp4` (a real export, 19 s, 1280 x 720, no audio) and `00-everything.webm` (19 features in one video). Record with `node test/record-samples.local.js 15- 16- 17- 18-` or `--one`. `DEBUG_NET=1` logs failing API calls. Feature 15 failed once on "The recording couldn't be started" (the known local proxy hiccup on a write that is not repeated) and passed on the rerun.
- **What I cannot do for the user:** record their voice for the five demo scenes in 500utsavsingh@gmail.com. I do not have their password and the narration must be theirs.

## 42. Update 2026-12-12: the brag-slim skill is installed

- `.kiro/skills/brag-slim/SKILL.md` and `LICENSE` (MIT, Copyright (c) 2026 Shunit Haviv Hakimi) copied from https://github.com/latent-spaces/brag (skills/brag-slim). I read the file first: plain instructions, no install scripts. Not installed with its `npx` installer. Only brag-slim, not the full `/brag` (that needs Hyperframes and bundles music under CC BY 4.0).
- Use: tell the agent "let's /brag about this" (project) or "/brag-slim https://codetrail.amplify.app" (website). It writes `brag-output/` with a plan, `brag.mp4` (about 20 s), a poster and `share-copy.txt`, using Chrome and ffmpeg on this machine. Costs only agent credits, no AWS. NOT RUN YET. Different job from our own export tool: brag makes a short launch trailer; `export-tour.mjs` turns a narrated tour into a video.

## 43. Update 2026-12-12: the studio is being made compact, then a real editor

- Done (local): compact pass, see tasks.md 36a. Found: `font: 500 13px/1 inherit` is invalid CSS and was dropped, so buttons, inputs and selects used the browser's font. Fixed with `var(--st-font)` (Inter Tight). The rest of the plan is in tasks.md 36b to 38: preview monitor in the middle, recording on the same page, minimize buttons, voice and camera enhancers, the Start flow, and the creator's own voice (needs a decision: cost, consent, a third-party service).

## 44. Update 2026-12-12 (afternoon): the stage is a monitor, a recorder and a canvas

- **Typeface:** the app never loaded its font. ``--font-inter-tight`` was named in the design files but never defined, so ``--font-sans`` was empty and every page used the system font. ``app.css`` now declares ``@font-face "Inter Tight"`` (the file already in ``frontend/public/fonts``) and ``--font-inter-tight``. Whole app.
- **Stage views** (``StageWorkspace.jsx``): a Preview and Edit switch in the tool row. Preview is ``StageMonitor.jsx``: a 16 by 9 screen with the diagram (the part discussed at the playhead lit), the text and pictures, and the presenter's camera following the playhead. A recorded scene opens on Preview, an unrecorded one on Edit; the last choice is remembered (``codetrail.studio.monitor``). Tests that need the canvas on a recorded scene set that key to ``edit`` with an init script.
- **Record on the stage** (``StageRecorder.jsx``, button "Record this scene"): a recorder over the stage. Live preview in the middle (diagram, camera, pointer and pen), controls under it (Camera, Clean up my voice, Even out my voice, Pointer and pen, Camera look), the voice drawn live on the timeline's Narration track (``TourTimeline`` ``live`` prop), then Save, Record again or Throw it away. Saving puts the recording on the scene, marks the diagram confirmed, starts the transcript, deletes the old recording only after the new one is saved, and switches the stage to Preview. The old scene page still works.
- **Enhancers (first version):** voice clean-up is the browser's own noise suppression, echo cancellation and gain control (on by default; off asks for the raw microphone). "Even out my voice" adds a 90 Hz high-pass, a gentle compressor and a level lift before the recording. "Camera look" (brightness, contrast, colour, four presets) is stored as ``presenter.look`` (50 to 150, 100 untouched), applied as a CSS filter on the face frame, so the monitor, the player and the video export all have it and it can be changed after recording. NOT built: background blur, lighting correction beyond these sliders, an equivalent voice polish in the video export (the export uses the recording as it was saved).
- **Layout pass:** one tool row, properties of the chosen item in a column beside the canvas (never over it), scene card actions on hover or focus (a card's own buttons do not choose the card, because choosing reshaped the card and the click was lost), the scene panel and side panel fold away and stay folded, the timeline can be minimized, AI helpers fold open on a click, timeline labels align with their tracks.
- **Recorder hook:** overlapping ``open`` calls are safe (only the latest takes effect); the raw microphone and the polish audio context are released.
- **Known flake:** Chrome's fake devices sometimes give an empty first take ("Nothing was recorded"). The recorder says so and offers Try again; ``record-in-stage.local.js`` does what a person would.
- **Tests:** unit 342 frontend and shared, 99 backend, 146 worker; new browser suites ``studio-layout`` 24, ``monitor`` 16, ``record-in-stage`` 27; run-all 30 suites. Sample ``19-record-on-the-stage.webm``.

## 45. Update 2026-12-12 (evening): "Make a video" flow (task 37), built and tested locally, NOT deployed

- **Pages:** `/make` (brief: pick a repository with a ready import, write up to 800 characters) and `/make/:jobId` (the run). `frontend/src/pages/MakeVideoPage.jsx`, pure step logic in `frontend/src/lib/make.js`. Nav link "Make a video". Routes added to `App.jsx` and `amplify.jsonc`.
- **No new storage:** the plan is a storyboard agent run, an accepted plan is a tour (its id is kept in localStorage `codetrail.make.tour.<jobId>`, and found again by repository and title if the browser forgot), a recorded scene is a scene with a recording. Steps: Brief, Plan, Voice, Share.
- **Voice step:** lists every scene with its script (`notes`) and whether it has a recording. "Record" links to `/tours/:id?record=<sceneKey>`: the studio selects that scene, opens the recorder once (`autoRecord` prop on `StageWorkspace`) and removes the parameter. Unrecorded scenes play as cards for their length. Own-voice cloning and AI voice are NOT part of this (tasks 38 and 20b).
- **Share step:** preview, studio, publish panel links, and the export command (needs a published link, Chrome and ffmpeg).
- **Tests:** unit 367 frontend and shared, 99 backend; `node test/make.local.js` 44 checks (brief, failed and rejected runs, plan, accept, record links, progress, share, forgotten browser, other account, phone). `camera-frame` and `make` added to `run-all`.
- **To deploy:** push `utsav`, `cdk deploy` both worker stacks (narration changes in tools.js and prompts.js), preview e2e, then ask "merge it".

## 46. Update 2026-12-12 (evening): Make a video is live, agents use Claude Haiku 4.5

- **Production and preview:** `main` = 22cdca7 (Make a video, studio changes, Claude). Production deployment uvrhgdmmts, preview lp80jd3hq0. End-to-end 54 of 54 on both. Both worker stacks redeployed.
- **Model:** the worker's `AGENT_MODEL_ID` is `us.anthropic.claude-haiku-4-5-20251001-v1:0` (set in `infra/lib/worker-stack.ts`, IAM for the profile and the model in us-east-1, us-east-2, us-west-2; Nova Pro still allowed). Haiku 5.5 and Sonnet 5.5 answer "not available for this account" (agreement status NOT_AVAILABLE, cause unknown); Haiku 4.5 and Sonnet 4.6 work. Real storyboard through the deployed worker: preview 7 steps, production 8 steps, about 25 to 27 s, estimated 7 to 8 cents (Anthropic list prices $1 and $5 per million tokens; Bedrock's real price is unverified).
- **Open question:** Bedrock bills Anthropic models through AWS Marketplace. Whether a separate line appears and whether the $200 credits apply is NOT known. Check Cost Explorer (it lags up to a day) after 2026-12-13.
- **Early stop:** a run stops after 5 failed tool calls in a row (`MAX_FAILED_IN_A_ROW`, stop reason `stuck`). Nova looped 15 times on one bad quote and cost $0.198 before this.
- **Dev tool:** `worker/scripts/try-agent-lambda.mjs <backend> <bucket> <repo url> "<brief>"` runs a storyboard through the deployed worker as a temporary user.
- **User decisions:** no real-phone test (only the emulated 360 px phone in Chrome has been used; say so in the article). The demo account's tour (500utsavsingh@gmail.com, published version 2, slug eb85806302f0) holds test recordings (mic check, test remarks), not a proper demo video. Do not present it as one.

## 47. Update 2026-12-12 (night): the six polish items, built and tested locally, NOT deployed

- **design.md** (repo root) written from the anti-slop rules and from what the CSS really uses (palette, Inter Tight, shapes, rules). Dials ENERGY 2 / RHYTHM 2 / MOTION 1. Logo font NOT used (license of the free-font site unconfirmed). Orbs library NOT used (license not checked).
- **Dashboard (33b):** `/dashboard` is a home: one Next step card with a four-step checklist (import, plan, record, publish), a Continue card for the tour touched last (with progress and public link), tour cards with real status, repositories with the import form. Account details live only on Profile. Files: `pages/DashboardPage.jsx`, `hooks/useHome.js`, `lib/home.js`. Test `home.local.js` (32).
- **Diagram editor (33a):** boxes (`components/tours/CodeNode.jsx`) show their name and the code they point at (`main.py 3-5 +1`), a box with no code says so in the editor only; connections run left to right; "Tidy up" (`tidyDiagram` in `lib/diagram.js`, one undo step); a hint on an empty diagram; the view refits when the canvas gets narrower. **Bug found:** React Flow 13 reads a number `padding` as pixels, so every `padding: 0.3` meant no margin; fits now use percent strings ("12%"). The tool row would wrap, so Image and Text are icon-only under 1240 px. Test `diagram-look.local.js` (20).
- **Tour board (33d):** rail button "Board" swaps the stage for scene cards on a canvas (`components/studio/TourBoard.jsx`, `lib/board.js`): order = playing order, drag or Alt+arrows to reorder (one undo), Enter or double-click opens on the stage, Fit all, columns follow the canvas width. Remembered in localStorage `codetrail.studio.board`. Not available on phones (the rail is hidden under 760 px). Test `board.local.js` (26).
- **Timestamped notes (33e):** migration `20261212200000_create_feedback_pins.sql` (table `feedback_pins`, RPC `add_feedback_pin`; viewers cannot read pins; 500 characters, 12 a minute and 300 a tour per tour). Viewer: "Leave a note at 0:42" on `/t/:slug`. Author: Notes tab in the studio (open/resolved/delete, polls every 15 s), markers on the preview's seek bar, `?scene=` opens that scene. Tests `feedback.local.js` (30, access) and `feedback-ui.local.js` (31). Needs the migration applied by the next deploy of each branch.
- **Studio effects (36e):** background blur (`lib/blur.js`: MediaPipe selfie segmenter, CPU, served from `/mediapipe/`; the two 9 MB WASM files are copied from node_modules by the vite config and are gitignored; the 244 KB model is committed). It is baked into the recording. Tested with Chrome's fake camera only (the pipeline and the blur on a test pattern), NOT with a real person. Export voice polish: two-pass loudnorm (measure, then apply) after a high-pass and a compressor, `--no-polish` to turn it off. Test `blur.local.js` (12).
- **Video export (34):** `--transition fade|dissolve|slide|wipe|cut` (`--transition-ms`), `--music file` (`--music-volume`) with fades and ducking under the narration. No music is bundled. Test `export.local.js` (25). Not built from the promo idea: motion-graphic scenes written as HTML (headlines, sliding cards, a cursor), Polly voice-over.
- **Run all:** now 36 suites. Unit: 417 frontend and shared, 111 backend, 148 worker.
- **To deploy:** push `utsav` (preview applies the new migration), run `import.preview.js` on preview, check that Amplify serves `/mediapipe/wasm/*.wasm` (type application/wasm, about 9 MB each), then ask "merge it".

## 48. Update 2026-12-12 (night): camera lighting looks, from the relighting prompts page

- **Source:** https://promptsingh.com/prompts/relight-video-with-ai/ (seven text prompts for the paid Beeble Relight service; the tool link is an affiliate link). Nothing from the page is run or sent anywhere: only its seven lighting styles were used as a spec. The page's prompts name a specific person's turban and glasses, so none were copied.
- **Lighting looks (non-destructive, `frontend/src/lib/light.js`):** window blinds, moody warm light, red and blue neon, blue night, neon green sign, golden backlight. Chosen in the Camera panel ("Lighting"), stored as `presenter.light` (a name from `LIGHT_IDS` in `shared/tour-schema.js`), drawn as soft CSS overlays inside the camera frame plus a small brightness/contrast/colour change that multiplies with the camera look sliders. Shown in the monitor, the player, the public page and the video export; can be changed or removed at any time; the recording is never touched. They light the whole picture, not only the person.
- **Studio lights (baked into the recording, `lib/blur.js` modes `rim` and `silhouette`):** "Rim light on a dark room" and "Golden silhouette", chosen in the recorder ("Studio light"), using the same on-device person finder as the background blur (the blur switch is off while one is chosen). **Verified only with Chrome's fake camera (the pipeline runs, the room goes dark, the picture turns warm). NOT verified with a real person: the quality of the cut-out and the edge glow must be looked at on a real camera.**
- **Recorder hardening:** requests for the camera and microphone now go one at a time (`useRecorder.open` queue), and a camera that ends by itself is asked for once more, then reported.
- **Tests:** `light.local.js` (18), `blur.local.js` (17, now including the studio looks), unit 433 frontend and shared, 111 backend, 148 worker. Preview end-to-end 58 of 58 (it now covers the dashboard and a viewer's note reaching the author).
- **Test machine note:** on 2026-12-12 night the PC had under 1 GB of free memory. Tests that record with Chrome's fake camera and microphone (`player`, `timeline`, `monitor`, `blur`) then pass only about half the time. They pass when run again; `run-all` reruns a failed suite once. Close other programs before a full run.


## 49. Update 2026-12-13: UI fixes batch and orb loaders, built and tested locally, NOT pushed

- **Layers behind the diagram:** a layer may have `behind: true` (schema). "Send back" at the bottom of the front group moves it behind the diagram, "Bring forward" at the top of the behind group brings it back (`reorderLayer`, `stackingOf` in `lib/layers.js`). `StageLayers` takes `where="behind|front|all"`; the monitor, player and export draw behind layers first, under the diagram (React Flow background is transparent). The editing canvas draws all layers in front with a "behind" tag so they stay draggable.
- **Code picker** is a modal above the page (`components/studio/ModalPanel.jsx`, portal, Escape, Tab kept inside, focus returned).
- **Studio panels:** left and right panels have drag handles (`studio-split`, arrow keys, Home resets, widths remembered, 200 to 420 and 260 to 520 px). Timeline height is capped at 340 px or 40% of the window.
- **Scene page** ends with Previous scene, Back to the editor, Next scene.
- **Cut out:** `splitAtCuts` in `lib/timeline.js` turns the skipped parts into real cuts: one scene per kept part (same recording, trims). Buttons: "Cut out" in the timeline bar, and "Skip these and split into scenes" in the cuts panel. Undo restores.
- **One video:** the owner preview (`/tours/:id/preview`) and the shared link (`/t/:slug`) play as ONE video: one progress bar and clock across all scenes, no scene list, no Previous or Next scene, Edit this part and Back to the editor on the preview. `?chapters=1` brings the old chapter view back (tests use it). Rules without React: `lib/singleVideo.js`. A scene with no recording and no length lasts 3 s here. The scene announcement stays for screen readers (visually hidden). Video export is unaffected (render mode).
- **Studio** opens on `?scene=<key>` as well as `?record=`.
- **Orbs:** `thinking-orbs` 0.3.2 and `bot-avatars` 0.2.2 installed (both MIT, Jakub Antalik, libraries.dev). `components/ui/Orb.jsx` is used in `AgentProgress` (Make a video and the agent run page: orb, phase heading, what the helper read, time so far, Cancel), the transcript panel, the import panel and the recorder's Saving button. `bot-avatars` is installed but not used yet (planned: chat avatar).
- **Tests:** unit 459 frontend and shared, 111 backend. Browser suites re-run and passing: layers 44, stage-edit 26, studio-layout 32, tours-diagram 61, transcript-tools 43, player 65, publish 43, make 48, cards 22, feedback-ui 31, pointer 29, light 18, camera-frame 23, storyboard-ui 28, timeline 40, agents-ui 29. `import.preview.js` was edited (chapters=1) and NOT re-run.
- **Not built yet (needs the user's decisions):** AI voice (Polly), the repository's own pictures and logo in storyboards (needs an image tool for the agent and a copy route from a snapshot to a picture asset), AI-generated graphics, motion graphics, the one-go Create flow with chat, and the hover overview the user asked for (unclear).


## 50. Update 2026-12-13: hover options, gap removal, pushed to preview

- **Hover options:** pointing at a box or connection in the studio's editing canvas shows a small toolbar beside it (box: Rename, Add code, Highlight, Delete; connection: Label, Delete). It hides when the pointer leaves (220 ms), and for the item that is already selected (its properties column is open). Not shown on touch screens. Code: `hover` state in `StageWorkspace.jsx`, css `.hover-tools`. Test: `stage-edit.local.js` (31); the connection check sends a `mouseover` to the line because the test diagram has boxes on top of it.
- **Gap removal:** the timeline draws a clip as long as it plays (`playedLength`, `playedOffset` in `lib/timeline.js`). Cut parts close up; a thin marker (`timeline-cut`) stays where each cut was. Highlights, captions, picture lanes, the waveform, the playhead, clicks and trim drags all use played time (`mediaTimeAt` turns it back into recording time). "Cut out" still turns cuts into separate scenes.
- **Pushed:** `utsav` is at ae576ea on origin (preview deployment 4s5r0utaxb succeeded for the first push, the last two pushes are building). `import.preview.js` has not been re-run. Production is untouched.
- **Plan for the one-go maker:** tasks.md 40 to 45. Next build step: 41 (images the helper can see), then 42 (Polly), then 43 and 40.


## 51. Update 2026-12-13: GitGuardian, merge to main, top navigation

- **GitGuardian flagged PR #6** ("Generic Password" in `backend/test/home.local.js`, `diagram-look.local.js`, `blur.local.js`): passwords written as text in tests, even throwaway ones for local users. **Rule, do not repeat:** a test never writes a password, token or key as text. Make it at run time: `` `${randomBytes(12).toString("base64url")}Aa1` `` with `import { randomBytes } from "node:crypto"`. Fixture files that imitate a secret (for example a decoy `API_KEY = ...`) get a name that does not look like one. All 37 test files were changed, and `backend/test/no-hardcoded-secrets.test.js` (60 checks, runs in `npm test -w backend`) fails if a literal comes back. Before pushing: `npx vitest run test/no-hardcoded-secrets.test.js` from `backend/`.
- **Old commits still contain the three strings** (acb4541, b41921, 3a4dc5). They are throwaway test passwords for a local-only Docker backend, not real secrets. The finding is cleared in GitGuardian with "Skip: test cred" (user step). History was NOT rewritten (a force push needs the user's yes).
- **Merged:** `main` = d7af599 (merge of utsav at eb23fa3). Production deployment xmtku16qsy succeeded. The preview end-to-end test and the production one were NOT run for this merge because the SSO session had expired (`aws sso login --profile codenarrate` first). Preview deployment 51ipcqdc74 succeeded.
- **Account navigation** is a bar across the top (Dashboard, Make a video, Tours, Diagrams, then Profile, Settings, Help at the right, small), no side column. The nav keeps `aria-label="Account"`. Test in `account.local.js` (58).
- **In progress, uncommitted:** repository pictures in storyboards (shared/storyboard.js picture layout, worker tools list_images and view_image, loop image results, prompt). Still to build: backend copy route, frontend accept and preview, tests, deploy of the worker stacks.


## 52. Update 2026-12-13: repository pictures in video plans (task 41), built and tested locally

- **What the helper can do now (storyboard mode):** `list_images` and `view_image` (a picture comes back as an image block next to a line of text, six looks a run, 3.5 MB each, checked by its first bytes), and a new storyboard layout `picture` with `picture.path`. The worker refuses a path that is not an image of that import. `shared/storyboard.js` (layout, limit of 4, `layersFor(scene, assetFor)`, `storyboardToScenes(..., assetIds)`), `worker/src/agent/{tools,loop,prompts}.js`. Claude Haiku 4.5 accepts the image blocks; Nova Pro was not tried with them.
- **Accepting a plan** copies each repository picture into the new tour through `POST /api/recordings/from-snapshot {tourId, sceneKey, snapshotId, path}` (`backend/src/routes/recordings.routes.js`, `putBytes` in `lib/storage.js`): the row is made as the user (tour and snapshot must be theirs), bytes are copied on the server, the first bytes must match the file type, 5 MB limit, 400 pictures per user. A picture that cannot be copied is left out and named in a note (`storyboard-note`); the scene keeps its caption. The plan's preview draws the picture through the existing `/api/snapshots/:id/image` route.
- **Tests:** `node test/pictures.local.js` (20, API refusals and the real copy), `worker/test/agent-pictures.test.js` (9), shared 28; unit 468 frontend and shared, 172 backend, 157 worker; storyboard-ui 28, make 48, account 58.
- **Not deployed:** needs `cdk deploy CodeTrailWorkerPreview` and then Production (worker code changed, no new permission), and the backend route comes with the normal Amplify deploy. Not yet tried with the real model: run `worker/scripts/try-agent-lambda.mjs` on preview after the deploy and look at what it picks. Needs `aws sso login --profile codenarrate` first.
- **Next:** 42 Polly voice (CDK permission, approved in principle), then 43a to 43i motion graphics, then 40 the Create page with the chat window.


## 53. Update 2026-12-13: made voices (task 42) and layer motion (task 43a), live on preview and production (voices), motion local

- **Made voices:** worker job `synthesize_scene` (`worker/src/synthesize-scene.js`, `speech.js`, `mp3.js`): Amazon Polly neural voice (7 allowed, `shared/voices.js`, copy in `backend/src/lib/voices.js` because the deployed API is built from `backend/` alone, a test keeps them equal), MP3 stored as a recording (`audio/mpeg`, migration `20261213100000`), transcript built from Polly's word and sentence speech marks (`engine` `polly-neural`, migration `20261213100100`, which the first real run needed). The scene gets `voice: {source:"ai", name}`; the player shows "The voice in this scene is made by AI (name)". Recording your own voice removes the label. IAM: `polly:SynthesizeSpeech` on `*` in both worker stacks (deployed). Price (checked on aws.amazon.com/polly/pricing 2026-12-13): neural $16 per million characters, speech marks billed the same, so one minute (about 900 characters) is roughly 3 cents; the free tier for neural is 1M characters a month for the first 12 months. The page sends the script it shows with the job (the draft saves a moment later). API: `POST /api/jobs {type:"synthesize_scene", tourId, sceneKey, voice, script?}` (2 active, 60 a day, script up to 2,800 characters).
- **Where:** studio right panel, "Voice" (script, voice, Make the voice), and Make a video voice step ("My own voice" or "An AI voice", voices made one scene after another, `components/make/VoiceChoice.jsx`).
- **Tests:** `voice.local.js` 28, `make.local.js` 55, worker 10 new, unit; deployed e2e 59 on preview and production (it now makes a real voice, about 0.1 cent). `try-voice.mjs` tried all seven voices on real Polly.
- **Motion (43a):** a layer may have `animate: {in, out, ms, ease, text}` (names and numbers only; presets fade, slide-up, slide-down, slide-left, slide-right, zoom, pop, spin, blur, wipe; ease linear, out, inout, back, spring; text reveal word or letter). `frontend/src/lib/motion.js` is a pure function of time, used by `StageLayers` in the player, the editor's monitor and the video export (which asks for exact moments), not on the editing canvas (layers stay still to be dragged). Inspector: "Motion" section. Storyboard layers come in with motion and a stagger (`layersFor`), thumbnails are still (`still` prop). Tests `motion.test.js` 18, `layers.test.js` 35, `motion.local.js` 15.
- **Not done yet:** 43b keyframes, 43c transitions in the player, 43d camera moves, 43e kinetic captions, 43f shapes, 43g Lottie, 43h motion blur in the export, 43i motion look chosen by the helper; the Create page with the chat (40); AI images (44, waits for a model and cost cap from the user).
- **Alarm lesson:** the preview alarm email on 2026-12-13 was the first real voice job failing on the database check (an unexpected error is rethrown on purpose so the alarm fires). A stand-in locally cannot catch a constraint the real value breaks, so `voice.local.js` now writes the real engine value too.


## 54. Update 2026-12-13 (evening): Libraries.dev effects, make-it-for-me, plan for mood-guided help

- **Installed (all MIT, by Jakub Antalik, no runtime dependencies, React 18+):** `thinking-orbs`, `bot-avatars`, `border-beam`, `voice-glow`, `voice-ring`, `liquid-gooey`, `distortion-waves`. The last two are installed but **not used yet**.
- **Wrappers:** `frontend/src/components/fx/fx.jsx`: `Beam` (border glow), `Working` (glow along the bottom while work runs), `VoiceGlow` (follows a voice level), `Ring` (voice ring), `Bot` (helper face).
- **Where they are used:** the Make a video brief is a prompt card with a beam while typing or starting; the plan's progress card has the working glow; the "Your video is ready" panel has the helper face; the studio recorder has a voice glow along the bottom of its screen and a voice ring beside the level meter.
- **Lessons (do not repeat):** (1) `voice-glow` 0.5.0's `processing` prop puts a `processing` attribute on a page element and React warns, so `Working` drives the glow from a level function instead. (2) Wrapping the recorder's content in `VoiceBeam` broke the camera picture (the face frame vanished); the glow is an overlay sibling (`.stage-recorder__glow`), never a wrapper around live UI. (3) A missing `useState` made the whole Make page blank and the build still passed: after an edit script that prints nothing, look at the page (the `fx-shots.local.js` script takes screenshots of the effects and fails on any console error).
- **Make a video, one go:** `Make the whole video for me` (default on, remembered): plan, tour, AI voices, "Your video is ready" with Watch, Edit and Publish. Off: review the plan and record your own voice. Tests: `make.local.js` 63.
- **Mood recognition (task 46 to 49 in tasks.md):** the kit and model cannot go in this public repository (vendor licence), `.gitignore` keeps them out, and the app must work without them. Waiting for the user to download the two zips from libraries.dev/mood-recognition (free account). Also planned: Start tour for new people (47), opt-in "where do people get stuck" counts (48), transitions library reference (49, licence not read).
- **Not done:** chat window with the bot avatar (20a: a prompt becomes a diagram and its script; needs a `script` field on diagram proposals and a worker deploy), the gooey helper dial, distortion wave on publish, motion 43b to 43i, AI images (44).

- **Lesson (2026-12-13):** after `npm install <pkg> -w frontend` commit the ROOT `package-lock.json` too. The Amplify build runs on a clean machine, and the preview build failed (BUILD_FAILED, vite could not find the new packages) until the lockfile was pushed. Read a failed deployment with `aws amplifygen3 deployment get --id <id> --env preview`.


## 55. Update 2026-12-13 (night): mood kit folder, and why a deployed build cannot have it yet

- **What is in `frontend/src/mood-recognition/`:** `MoodRecognition.json` (142 KB) and `LICENSE-MODEL.md` (version 1.8). **The React kit (`MoodRecognition-React-0.5.zip`, TypeScript source) is NOT there**, so nothing can use the model yet. The kit's own code is under the same licence, so it is not rewritten here.
- **Licence points that shape the work (read from LICENSE-MODEL.md):** free use covers development, prototypes and personal or non-commercial projects; a Commercial Release (sold, earns revenue, built for a client, or used in a business) needs a paid plan. The files may only travel inside the product that uses them (never in a public repository, a registry or a download link). Condition 6: not in a product aimed at or used by people in the EU as employees, job candidates or students. Condition 7: readings must never be stored or sent together with anything that identifies a person, only as totals that identify no one (so task 48 must be anonymous totals with no account id), never used to score how someone performs, and only to adapt the interface (a hint, bringing forward what unlocks a step, a way out).
- **Deploying the files:** Amplify variables cannot carry them (the total of an environment's variables is capped at 4,096 bytes; a test with the model alone, 45 KB packed, was refused). `scripts/mood-kit.mjs pack|unpack` and `scripts/mood-kit-lib.mjs` turn the folder into one text file and back (tested in `backend/test/mood-kit.test.js`). What is still open is where a build fetches that file from: a private S3 object (needs the build to have AWS credentials, not yet known), a private GitHub repository with a read-only token kept as an Amplify secret (a user step), or building on the developer's machine and deploying with `aws amplifygen3 deploy --prebuilt` (a later push to the git branch would deploy a build without it).


## 56. Update 2026-12-13 (late night): mood kit checked and wired in (task 46, local)

- **The folder is complete:** `frontend/src/mood-recognition/` now has the kit (`index.ts`, `engine.ts`, `react.tsx`, `core/*.ts`), `MoodRecognition.json`, `README.md` and `LICENSE-MODEL.md` (v1.8). Audit of the kit's code before use: no network calls (no fetch, XHR, beacon or WebSocket), no `eval`, and the only storage is a few pace numbers under `localStorage` key `mood-baseline`, which we switch off with `baselineKey={null}`. Its README says the same.
- **How it is used:** `components/mood/MoodGate.jsx` finds the kit with `import.meta.glob`, so a build without the folder has no mood code at all (checked by building with the folder moved away). With the folder, the kit and the model become two lazy chunks (22 KB and 134 KB, 32 KB gzipped) loaded only when the person has turned it on in Settings ("Help when you seem stuck", off by default, `codetrail.mood`). Rules are in `lib/moodHelp.js` (pure, 11 tests): a hint needs a mood at reaction 0.3 or more, never more than one in two minutes, none for ten minutes after "Not now", at most three a visit; confused gets what the scene needs next, frustrated gets Undo and Next steps, lost gets the rail. The chip is small, at the top, marked `data-mood-ignore`, says it is read on the device and not kept.
- **Verified:** `mood.local.js` 16 checks: off means the reader is not even loaded; pressing a switched-off Undo button over and over was read as "frustrated" by the real model and brought up the hint; nothing left the page; nothing is stored but the setting.
- **Not on the deployed site yet:** the Amplify build has no folder, so the live site has no mood help (it builds and works as before). To ship it, a build must fetch the packed folder from somewhere private (`scripts/mood-kit.mjs pack|unpack`; the choice of place is open, see section 55).
- **Not done:** the Start tour button (47), anonymous stuck-point totals (48), and a privacy-notice line for the EU AI Act question the README raises (whether pointer and typing patterns count as emotion recognition is unsettled; if they do, people must be told it is running, which the Settings text and the chip already do).

- **Parked by the user (2026-12-13):** deploying the mood files (task 46b in tasks.md). Mood help works locally only. Ask again before building 47 or 48, which depend on it.


## 57. Update 2026-12-13 (night): chat in the studio (task 20a)

- **What it is:** the studio's right panel has a Chat tab ("Ask about the code"). A creator asks how a part works; the helper answers with ONE diagram (every box cites real lines, checked against the code) and a script to say over it (2 to 4 sentences, at most 600 characters). Buttons: "Use on this scene" (the scene gets the diagram, must confirm it again, and takes the script as its notes unless it already has notes, which are kept and the answer says so) and "Add as a new scene". Nothing changes in the tour until a button is pressed. The conversation is remembered on the device per tour (`codetrail.chat.<tourId>`, 40 messages, "Clear").
- **How:** `POST /api/jobs {type:"run_agent", agent:"tour_builder", mode:"chat", repositoryId, goal}` (question up to 500 characters; one active run, now 30 runs a day for all agent modes). Worker: mode `chat` is a diagram run with `chatSystemPrompt` and a new optional `script` on `propose_diagram` (checked by `checkNarration` in `shared/storyboard.js`: no dashes as punctuation, no file path read aloud, 600 characters). UI: `components/chat/ChatPanel.jsx`, rules in `lib/chat.js` (`putOnScene`, `addAsScene`), the bot avatar and the beam from `components/fx/fx.jsx`.
- **Tests:** `chat.local.js` 19, `chat.test.js` 8, worker `agent-chat.test.js` 6, `jobs.test.js` 56. Real model on the preview worker (Alemeno repository, "How does an uploaded CSV get processed in the background?"): a 6 box diagram with real references and a script, after two corrected quotes. Dev tool: `MODE=chat node worker/scripts/try-agent-lambda.mjs <backend> <bucket> <repo> "<question>"`.
- **Note:** a React Flow diagram laid out inside a freshly shown panel takes a moment to fit its view; a test that screenshots must wait for the first node to be visible.


## 58. Update 2026-12-13 (night): Start tour (task 47) and anonymous counts (task 48), built and tested locally, NOT deployed

- **Start tour:** `lib/onboarding.js` (nine stops as data, pure state and placement rules, tests), `hooks/useOnboarding.js` (one shared state in localStorage `codetrail.onboarding`), `components/onboarding/TourGuide.jsx` (mounted in `App.jsx`; ring plus card, never blocks a click, Escape or "Leave the tour" ends it, the place is kept), `StartTour.jsx` (`TourOffer` on the dashboard, `StartTourButton` on the dashboard and Help). A stop on another page shows "Go there"; a control that is closed (phone) is explained. Not shown on `/t/*`, the preview or sign-in pages. Card is a bottom sheet under 640 px.
- **Anonymous counts:** migration `20261213200000_create_stuck_counts.sql` (table `stuck_counts` day, kind, key, n; no Data API access; RPC `count_stuck` accepts only fixed names, callable by anon). `lib/stuck.js` sends a plain POST with only the publishable key (no session, no cookie, no account id), only when the person turned it on in Settings ("Anonymous counts", off by default). Counts: leaving the tour at a stop, finishing it, and hints offered by the mood reader (by mood). A unit test keeps the SQL name lists equal to the app's. Callers are anonymous, so a loop could inflate counts (capped per row); treat totals as a hint. Reading totals: SQL on the database or the service role (no page for it).
- **Tests:** `onboarding.test.js` and `stuck.test.js` (34), `node test/onboarding.local.js` 52 checks. `run-all` now also lists pictures, voice, motion, mood, chat and onboarding.
- **To deploy:** push `utsav` (preview applies the migration), run the preview end-to-end test, then ask "merge it". The deployed e2e does not cover the tour yet.

## 59. Update 2026-12-13 (night): transitions, shapes, drift, camera moves, caption styles, motion looks (tasks 49, 43b, d, e, f, i), built and tested locally, NOT deployed

- **Transitions (49):** tour-level `transition: {type: cut|fade|slide|zoom|wipe, ms 200 to 2000}` (a cut stores nothing). The player (owner preview and shared page) plays the next scene's ENTRANCE with the Web Animations API on `.player__stage` (`lib/transitions.js`, `playEnter`); not on the first scene shown, not in render mode, not with `prefers-reduced-motion`. The video export BLENDS the two scenes with ffmpeg `xfade` and now defaults to the tour's setting (`--transition` and `--transition-ms` still win; zoom is `zoomin`). So the browser shows an entrance and the video a true blend: say this plainly. Studio: "Between scenes" panel in the Next steps tab (`TransitionPanel.jsx`). transitions.dev was NOT used (licence unread); the transitions are our own.
- **Shapes (43f):** layer kind `shape` (`rect`, `ellipse`), `fill` from a fixed palette (flame, ember, cream, ink, panel; names, never CSS), `h` in tenths of a percent. Tool row "Shape" select, inspector Shape, Fill, Height.
- **Slow drift (43b):** `animate.drift {from, to, x, y}` (size percent 100 to 250, shift up to 30) over the layer's whole time, drawn on the picture or text inside the layer (crop by the layer box). Ready-made choices in `DRIFT_CHOICES` (zoom in, zoom out, drift left, right, up). Inspector "Slow drift".
- **Camera move (43d):** scene `camera {move: push-in|pull-out|pan-left|pan-right|pan-up|pan-down, amount 3 to 40}` moves the diagram and layers together (`.stage__camera` wrapper inside `.stage__diagram`, only when a move is set). Pans grow the picture by `amount` first so no edge shows. Panel "Camera move" in Next steps. Plays in the studio monitor, the player and the export (render mode uses the same component).
- **Caption styles (43e):** tour-level `caption_style: plain|pop|karaoke|bold` (plain stores nothing), CSS only, chosen in the same panel as transitions. Not covered by a browser test (needs a transcript); the CSS and the attribute are unit and build checked only.
- **Motion looks (43i):** `propose_storyboard` takes `look: calm|lively|punchy` (default lively). `shared/storyboard.js` turns it into entrances, speed, picture drift, a camera push per scene (`cameraFor`) and tour settings (`tourSettingsFor`: calm fades 700 ms; punchy slides 350 ms with pop captions). Accepting a plan applies them. Needs `cdk deploy` of both worker stacks (tools.js changed). Not yet tried with the real model: run `MODE=storyboard node worker/scripts/try-agent-lambda.mjs ...` after deploying.
- **NOT built, on purpose:** 43g Lottie (arbitrary animation files from users are untrusted code-like input and a heavy dependency; add only if a creator asks) and 43h motion blur in the export (needs several rendered frames per output frame, which would multiply export time; no honest cheap version).
- **Tests:** unit frontend and shared about 700 (583 frontend plus shared in `npm test` output), `onboarding.local.js` 52, `transitions.local.js` 16, `motion2.local.js` 19, `export.local.js` 27 (now checks the tour's own transition is used and a flag wins). `run-all` lists them.