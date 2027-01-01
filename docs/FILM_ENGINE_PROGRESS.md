# Film engine progress

Read `docs/FILM_ENGINE_PLAN.md` first. This file records where the work stands, so a new session can resume.

## Current state

- Phase: **0, read and plan**. Status: plan written, **waiting for the owner's approval**.
- Branch `jayom`, 0 behind and 6 ahead of `upstream/utsav` (checked 1 January 2027).
- Nothing built, pushed or created in AWS for the film engine.
- These docs are uncommitted on purpose (Phase 0 makes no commits).

## Decisions

| Date | Decision | By |
|---|---|---|
| 1 Jan 2027 | Rewritten prompt replaces the earlier one. Kiro does all model work. Polly is the voice | owner |
| 1 Jan 2027 | Typical CRUD app gets a simple video (diagram, typography, screenshot demo). Showpiece tier later | owner |
| 1 Jan 2027 | Diagram from Mermaid, else from code, every node with a source | owner |
| 1 Jan 2027 | Demo = screenshot series plus motion graphics, no live clicking | owner |
| 1 Jan 2027 | User chooses which found components to use, and can add one the scan missed | owner |
| 1 Jan 2027 | Ask the user for story material, never invent it | owner |
| 1 Jan 2027 | Build with the tab open first, closed tab later | owner |
| 1 Jan 2027 | Separate AWS worker for Kiro and heavy steps, Amplify only dispatches and shows progress | owner |
| 1 Jan 2027 | No local Kiro install. Kiro is measured in the worker in Phase 1 | owner |
| 1 Jan 2027 | Open to everyone (no allowlist). Global credit cap, kill switch, concurrency limit, verified email replace it | owner |
| 1 Jan 2027 | Public repositories only for now | owner |
| 1 Jan 2027 | Keep the editor. Concept not yet explained by the owner, so nothing is designed or built for it. My earlier reading was wrong | owner
| 1 Jan 2027 | Voice: keep Gemini TTS only if free and fast, otherwise something better with more voices. Samples in Phase 5 (plan section 12) | owner |
| 1 Jan 2027 | Fargate directly, not Lambda. One image with kiro-cli, Chromium, ffmpeg. Task has no AWS role | owner |
| 1 Jan 2027 | GPU quota request stays unsent. GPU may never be needed | owner asked, plan answers
| 1 Jan 2027 | No AWS Budget for now | owner |

## Phase 0 checks run

| Check | Result |
|---|---|
| `aws sts get-caller-identity` | 700640308663 |
| `jayom` vs `upstream/utsav` | 0 behind, 6 ahead |
| Kiro docs: headless, auth, install, models, images | read, facts in plan section 4 |
| Kiro install script (Windows) | downloaded, read, **not run**, deleted |
| EC2 G quotas (us-east-1) | both 0, adjustable, no request ever made |
| Fargate vCPU quota | 30 on-demand, 30 spot |
| Lambda concurrent executions | 10 |
| Spot `g4dn.xlarge` price | $0.2589 to $0.2734 per hour |
| Polly generative en-US voices | 9 (Danielle, Joanna, Ruth, Salli, Matthew, Stephen, Kenneth, Nate, Tiffany) |
| Polly generative speech marks | not supported (AWS docs) |
| Default VPC with public subnets in all 6 zones | exists, so Fargate tasks need no NAT |
| Fargate list price | $0.04048 per vCPU-hour, $0.004445 per GB-hour (Pricing API) |
| Gemini 3.8 Flash TTS | free tier free of charge but "used to improve our products: Yes", paid $0.0081 per 10 s from 1 Jan 2027 |
| Existing resources in the account | ReAmplify ECR repo and ECS cluster, two `command-reborn` Lambdas, an unrelated budget `FindMyDeal-monthly` |

## Not checked

- Kiro credits per call, rate limits, image reading in a headless run.
- Whether `kiro-cli` runs in Lambda. Whether Chromium runs in Lambda.
- Export at 180 s, frame sizes at 1080p, render speed on any GPU or on CPU.
- Kiro credit to dollar conversion (pricing page returned no content).
- Lambda, Fargate, CodeBuild, ECR prices.

## Next

Owner answers the questions in plan section 14 (Kiro plan and credits, voice samples). Then Phase 1 (worker and first Kiro measurements). Phase 1 creates AWS resources, so each is shown before it is created.
