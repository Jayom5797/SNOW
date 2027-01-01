# Film engine progress

Read `docs/FILM_ENGINE_PLAN.md` first (sections 9, 10, 15). This file records where the work stands, so a new session can resume.

## Current state

- Phase 0: done, approved by the owner.
- Phase 1: built and measured (the `/film/probe` button still unchecked by the owner).
- **Phase 2: done** (plan section 16). Collect job tested on ReAmplify, Master Planner, Snow and a too-large repo.
- Next: Phase 3, the component kit, story questions and the choice screen.
- Branch `jayom`. Pushing to `jayom` deploys snow-v2 production. Nothing is run locally.
- AWS: stack `snow-film-engine` is live in account 700640308663 (us-east-1), tagged `project=snow-v2`, `component=film-engine`. Idle cost is nothing; a task costs about a cent while it runs (unmeasured, list prices in plan section 5.3).
- Control script: `node scripts/film-infra.mjs secrets | deploy | build | link-amplify <email> | probe | scan-logs | status | destroy --yes`.
- Amplify variables set on snow-v2 production: `FILM_WORKER_TOKEN` (secret), `FILM_DISPATCH_URL`, `FILM_ADMIN_EMAILS` (jayom5797@gmail.com; if the owner's sign-in email differs the page says "Only film admins", fix with `var set FILM_ADMIN_EMAILS`).
- Kiro keys: 1 key (`KIRO_API_KEY`) in SSM `/snow-film/kiro-keys`. The app's `APP_URL` is set on production only, so the preview environment cannot dispatch jobs.

## Decisions

| Date | Decision | By |
|---|---|---|
| 1 Jan 2027 | Kiro does all model work, Polly is the voice | owner |
| 1 Jan 2027 | Simple video first (diagram, typography, screenshot demo), showpiece later | owner |
| 1 Jan 2027 | Diagram from Mermaid, else from code, every node with a source | owner |
| 1 Jan 2027 | Demo = screenshot series plus motion graphics, no live clicking | owner |
| 1 Jan 2027 | User chooses which found components to use, can add one the scan missed | owner |
| 1 Jan 2027 | Ask the user for story material, never invent it | owner |
| 1 Jan 2027 | Tab open first, closed tab later | owner |
| 1 Jan 2027 | No local Kiro install. Kiro measured on the worker | owner |
| 1 Jan 2027 | Open to everyone. Global credit cap and kill switch replace the allowlist | owner |
| 1 Jan 2027 | Public repositories only for now | owner |
| 1 Jan 2027 | Keep the editor. Concept not yet explained, so nothing is designed or built for it | owner |
| 1 Jan 2027 | Voice: Gemini TTS only if free and fast, samples in Phase 5 | owner |
| 1 Jan 2027 | Fargate directly, one image, no task role | owner |
| 1 Jan 2027 | GPU quota request stays unsent | owner asked, plan answers |
| 1 Jan 2027 | No AWS Budget for now | owner |
| 1 Jan 2027 | Phase 1 approved. I set the probe's own ceiling at 3 credits per run (no global cap value is set) | owner approved Phase 1, I chose the probe ceiling |

## Phase 1 checks run

| Check | Result |
|---|---|
| Stack deploys | yes, including the two Function URL permissions |
| Image builds in CodeBuild, Kiro CLI installs | yes (kiro-cli 3.14.0) |
| Job started by the CLI runs on a Fargate task and reports back to snow-v2 | yes, 4 runs |
| Worker and admin routes refuse without a token or session | yes, 401 |
| Kill switch (monthly cap 0) stops a running job | yes, job stopped after its first report |
| Start-route refusal at cap 0 | **not tested** (needs a signed-in admin) |
| Worker logs contain no key or token | yes (`scan-logs`) |
| Kiro measurements | see plan section 15 |
| `/film/probe` page and `POST /api/film/probe` | **not tested** (needs the owner signed in) |
| Watchdog stops an old task, `destroy` command | **not tested** |

## Not checked

- Dollar value of a Kiro credit, the owner's plan and monthly credits.
- Rate limits per key versus per account (one key, 5 parallel calls only).
- Fargate task cost from billing data.
- CPU render speed, Chromium on Fargate, 180 s export path (later phases).

## Next

1. Owner opens https://snow-v2.amplify.app/film/probe signed in and presses the button; reports what it shows.
2. Owner tells me their Kiro plan and monthly credits, so the global cap can be set from the measurements.
3. Phase 2: fetch the repo archive, scan it, capture public pages of the live site (Chromium and ffmpeg added to the image). Creates no new AWS resource types, only a larger image.
