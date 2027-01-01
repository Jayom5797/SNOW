# Film engine progress

Read `docs/FILM_ENGINE_PLAN.md` first (sections 9, 10, 15, 16). This file records where the work stands, so a new session can resume.

## Current state (2 Jan 2027)

- **Snow makes a narrated film end to end on the deployment**: repo and live site, then kit, then choices, then director (Kiro script and Polly voice), then parallel render, then join. Verified on ReAmplify (180 s) and Master Planner (90 s).
- Phases 0 to 3: done. Phase 4 (render) and Phase 5 (director, voice): first working version, see results below.
- Branch `jayom`. Pushing to `jayom` deploys snow-v2 production. Nothing heavy runs locally; local checks only use stand-ins (see "Local checks").
- AWS: stack `snow-film-engine` in account 700640308663 (us-east-1), tagged `project=snow-v2`, `component=film-engine`.
- Control script: `node scripts/film-infra.mjs secrets | deploy | build | link-amplify <email> | probe | collect <repo> [live] | film <repo> [live] | kit <collectJobId> | direct <kitJobId> [--duration 180] [--voice Matthew] | render <timeline.json> --read <jobIds> | scan-logs | status | destroy --yes`.
- Kiro credits on the Snow key, whole project so far: 25.2 (ledger `films/usage/2027-01.json`, 46 runs).

## How a film runs

| Step | Where | Job kind | Task definition |
|---|---|---|---|
| Read repo, capture site | Fargate | `collect` | `snow-film-capture` (no secrets) |
| Components, story questions | Fargate | `kit` | `snow-film-worker` (Kiro key) |
| User chooses on `/film/new`, presses "Make the film" | Amplify | `POST /api/film/kit/<id>` with `make: true` | |
| Script (Kiro), voice (Polly neural, word times), timeline | Fargate | `film` | `snow-film-worker` (Kiro key, task role allows only `polly:SynthesizeSpeech`) |
| Segments of 20 s, all at once (up to 9) | Fargate | `render` | `snow-film-render` (2 vCPU, no secrets) |
| Join segments and narration, contact sheet | Fargate | `mux` | `snow-film-render` |

The server moves the film on from worker reports (`src/lib/film/render.ts`). A segment that fails is tried once more. When all 12 task slots are taken, a job waits in `films/queue.json` and starts when a task ends or when the watchdog (every minute) calls `/api/film/worker/drain`.

## Results

| Film | Length | Director | Render (parallel) | Join | Total after choices |
|---|---|---|---|---|---|
| ReAmplify, hand-written timeline | 180 s | none | 9 segments, 31 to 91 ms a frame | 13 s | 184 s |
| ReAmplify `film-mydjp7sy-0376bf` | 184.7 s | script 100 s, voice 4 s | 9 segments, about 2 min with task start | 86 s | 375 s |
| Master Planner `film-mydk32w6-08a5b8` | 90 s | script 65 s, voice 2 s | 5 segments | | 290 s |
| ReAmplify and Master Planner at the same time | | | 14 segments over a 12-task limit: queue used, both finished | | 375 s and 313 s |

- ReAmplify from pasting the link: collect about 9 min, kit about 1.5 min, film about 6 min, so about 17 min plus the time the user takes to choose. Target was 15 to 20 min.
- Script call: 2.05 credits for ReAmplify (one Sonnet 5.5 call), so about 3 to 4 credits per ReAmplify film with the kit. The per-film cap is 3 for the director.
- Polly neural Matthew speaks 2.8 words a second (396 words in 141 s).

## Known weaknesses (next iterations)

- Screens show the whole 1280 px page inside a panel, so text is small. Next: zoom into measured element boxes, and ring them.
- Facts hold still for 10 to 12 s. Next: more motion in fact shots.
- The kit's vision check failed once on Master Planner (screens rated from text only). The answer is now kept in `kit.json` `debug.check`.
- Long table-row quotes are cut at 24 words.
- Voice is neural Matthew: generative voices have no word times. The owner should pick a voice by ear.
- A task stopped by the watchdog (30 min limit) never reports, so its film stays "running" for good. Not handled yet.

## Local checks (no browser, no AWS)

- `node film-infra/worker/engine-check.mjs [timeline]`: engine runs every frame on a stand-in canvas, text inside the safe area.
- `node film-infra/worker/director-check.mjs <kit folder> <kitJobId> [out]`: script checks catch made-up numbers, unknown ids, missing must-say lines; builds a timeline.
- `node film-infra/worker/mermaid-check.mjs`, `page-check.mjs`, `decode-check.mjs`, `svg-check.mjs`.
- `film-infra/worker/node_modules` is for these checks only and is ignored by git and by the build.

## Not checked

- The `/film/new` "Make the film" button and video player in a browser (needs the owner signed in). The same server function was exercised through the CLI, not the button.
- Dollar value of a Kiro credit; Fargate and Polly cost from billing data.
- Watchdog stopping an old task, `destroy` command.

## Needs the owner

- Watch and listen to the films: `%TEMP%\film-film-mydjp7sy-0376bf\final.mp4` (ReAmplify) and `%TEMP%\film-film-mydk32w6-08a5b8\final.mp4` (Master Planner) on this PC, or through `/api/film/jobs/<id>`.
- Voice choice by ear; the editor concept; cap values before Snow is opened to everyone.
