# Snow film engine: plan (Phase 0)

Status: draft for the owner's approval. Written 1 January 2027 on branch `jayom`. No code, pushes or AWS changes were made in Phase 0.

Source of truth for the goal: `E:\personal projects\ReaAmplify Video\snow-film-engine-prompt.md`, plus the owner's later decisions (section 1).

## 0. How to read this document

- **Verified** means I read it in this session: a file, a command result, or a vendor page. The source is named.
- **Prompt-stated** means the prompt says it and I did not re-check it.
- **Estimate** means calculated from numbers shown, with the basis.
- **Unknown** means nobody has measured it yet. Nothing below fills an unknown with a guess.

## 1. Decisions in force

From the prompt:
- Quality first, at the lowest cost that reaches it. Kiro does all model work (text and vision), run as `kiro-cli chat --v3 --no-interactive` with a Kiro API key. Polly is the voice. The old generator (Gemini storyboard, Canvas scene designer, Nova planner) is removed after the new engine makes a full video on snow-v2.
- Models write data validated with Zod, never code. Every number on screen comes from the facts with a source.

From the owner, after the prompt (saved as the memory `snow-film-engine-owner-decisions`):
1. A typical CRUD app gets a simple video: architecture diagram, typography, and a demo. A showpiece tier (particle field, the user's own effects) comes later.
2. Architecture diagram: from Mermaid when the repo has it, otherwise built from code. Every node cites its source.
3. Demo means a series of screenshots plus motion graphics. No scripted clicks on a live site.
4. The engine finds all reusable components and the **user chooses** which to use (one or many). The user can also point at something the scan missed.
5. The engine asks the user for story material (origin story, aha moments, must-say items, the one image) and never invents it.
6. Build first with the **tab open**. Closed-tab jobs come after the video quality is good.
7. A separate AWS worker runs Kiro and the heavy steps. Amplify only accepts the request and shows progress.

Proposed by me, needs approval: two tiers (simple first, showpiece later), worker-first phase order (section 9), and an allowlist (section 6).

## 2. What Snow does today (verified by reading the code)

| Area | Finding | File |
|---|---|---|
| Length | Storyboard `totalDurationSec` max 90, 2 to 9 scenes of 4 to 15 s, 8 fixed layouts | `src/lib/schemas.ts` |
| Generation | Gemini writes the storyboard, then Gemini writes 5 to 8 Canvas components per scene (under 190 lines in total). The code runs in a parsed-and-rewritten subset sandbox and cannot use images | `gemini-director.ts`, `scene-designer.ts`, `studio/sandbox.ts` |
| Why it fails | Each request gets 55 s on a deployment (Amplify cuts at 60 s). Gemini free tier defaults to 5 requests per minute (`GEMINI_RPM`), and `gemini-3.8-flash` is excluded because it "did not finish inside the deployed time limit" | `gemini-limits.ts` |
| Repo reading | GitHub link gives description, topics, 40 file names, 5,000 characters of README. Optional Bedrock Nova call with images | `brief.ts` |
| Voice | Gemini TTS by default, alignment cuts one narration at pauses and **estimates** word times from silence. Polly adapter exists: `neural` engine, mp3, text cut at 3,000 characters, **no speech marks**, no per-chapter audio | `studio/audio.ts`, `ai-providers.ts`, `api/jobs/[id]/voice` |
| Rendering | Frames are drawn in the browser (Canvas 2D, `renderStoryboardFrame`, 2,202 lines), saved as JPEG q0.88, uploaded 24 per request. Output is **1280x720** | `scene-renderer.ts`, `code-studio-client.tsx` |
| Encoding | Server pulls every frame from S3 into `/tmp`, runs ffmpeg (`libx264 veryfast`) on Amplify's CPU while `keepAliveJson` sends whitespace. Client polls up to 8 minutes. `TASKS.md`: a 30 s export takes about a minute; 90 s is untested | `api/jobs/[id]/export/route.ts`, `keep-alive.ts`, `export-client.ts`, `ffmpeg.ts` |
| Jobs | One JSON per job at `jobs/<id>.json`, read-modify-write with no locking. The gallery lists every key and loads each file | `job-store.ts`, `api/gallery/route.ts` |
| Checks | Rule-based QA: contrast, static hold, repeated transitions, headline length, words per second | `studio/qa.ts` |
| Sign-in | GitHub OAuth scope is `read:user user:email`. The access token is used once and **discarded**, so Snow cannot list the user's repositories | `api/auth/github*` |
| Infra in repo | `infra/` holds a CDK design (Worker, Exporter, SceneChecker Lambdas). It targets Utsav's account 025066242516, was never deployed by this fork, and `TASKS.md` lists its deploy as not done | `infra/`, `ARCHITECTURE.md` |

What depends on the old generator (import check):
- `gemini-director` <- `api/plan`, `api/code-studio`
- `scene-designer` <- `api/jobs/[id]/design`
- `skill-planner` <- `gemini-director`
- `brief` <- `api/analyze`, `app/studio/page.tsx`
- `design-client`, `studio/templates` <- `app/studio/page.tsx`, `code-studio-client.tsx`
- `gemini-video` <- `api/jobs/[id]/omni`, `api/jobs/[id]/voice`
- `react-video-codegen` <- `api/code-studio`, `code-studio-client.tsx`
- `scene-renderer` is also used by `export/[id]/page.tsx`, `video-stage.tsx` and the QA module.

**Upstream.** `jayom` is 0 commits behind `upstream/utsav` and 6 ahead (verified with `git rev-list`). Utsav's newest commit (`ca0c41a`) changed `design/route.ts`, `studio/page.tsx`, `code-studio-client.tsx`, `design-client.ts`, `gemini-director.ts`, `gemini-limits.ts`, `scene-designer.ts`, `studio/templates.ts`. These are the files the removal deletes, so merge conflicts there are certain. They will be reported, not resolved silently.

## 3. What the reference film shows (verified by reading)

- **One function of time.** `film.js` is `seek(t)` over four layers (`film.html`): WebGL canvas, 3D panels, SVG, 2D text canvas. Key times come from spoken words (`wt`, `said`). A particle schedule (`SCHED`) reshapes one field through the film.
- **Voice first.** `voice.ps1` makes per-chapter Polly mp3 (generative) and a separate neural speech-marks file. `plan.cjs` **scales neural mark times to the generative chapter length** (`k = c.dur / lastNeural`). Word times are therefore approximate.
- **Material reuse.** `plan.cjs` copies `oakPoints` from `tree-effect.js` with one regex. `caps.json` holds element boxes in CSS pixels from production screenshots.
- **The brief mattered.** `work/brief.md` is a 10 KB hand-written direction: the owner chose the central image (the Möbius strip), named the files to reuse, gave the story, and banned effects. Snow has to replace that brief with a scan, a user choice step and a story interview.
- **Render cost on this PC.** `final.log`: 60 fps, 2 samples per frame, 1080p, about 640 to 740 ms per output frame on an Intel UHD GPU, 171 s film in segments. `gpu.out`: one sample took 69 to 73 ms on that GPU and 315 ms on SwiftShader.
- **Mix.** Normalized to -16.04 LUFS, true peak -1.84 dBTP, voice 15 dB over ducked music (`mix-levels.json`).

ReAmplify's patterns (verified): `archive.ts` reads a public repo from `codeload.github.com` with caps (download 40 MB, total 120 MB, 8,000 files, 1 MB per file, 45 s), skips `node_modules`-style folders and unsafe paths, writes plain files only. `worker.ts` takes jobs with a lease, renews it, and exits when idle. `infra.mjs` builds the image in CodeBuild, runs Fargate tasks with no task role, and has `destroy --yes`.

## 4. Kiro: what is known

Verified from Kiro's docs today:
- Headless command, `--output-format stream-json`, `--model`, `--trust-tools`, `--effort`, exit codes. Credits line `▸ Credits: <n> • Time: <t>` on **stderr in text mode only** (CLI 3.14+). A failed stream-json run ends with a `runError` record that can carry `errorType` such as `ThrottlingException`.
- Windows 11 is a supported CLI platform (`irm https://cli.kiro.dev/install.ps1 | iex`). Linux needs glibc 2.34+ or the musl build.
- Credit multipliers: Haiku 5.5 0.06x (up to 100K tokens, 0.3x above), Luna 0.6x, Sonnet 5.5 1.3x, Opus 5.5 2.0x, Kimi K3 2.4x (text and images). Credits depend on model and context size.
- Images: JPEG, PNG, GIF, WebP, under 10 MB, up to 10 per request. **When the chosen model accepts only text, Kiro sends a text placeholder in place of each image and the turn still succeeds.** A vision step on the wrong model would therefore pass silently. Every vision call needs a known-answer image as a guard.
- Stored login beats `KIRO_API_KEY`. A worker must not have a stored login.

Your key: `KIRO_API_KEY` is set and starts with `ksk_`. It is the only Kiro key, so there is no pool yet. Never printed or used.

The four unknowns from the prompt, and where they stood at the end of Phase 0 (section 15 has the Phase 1 measurements that answer most of them):

| Unknown | Status | How it gets answered |
|---|---|---|
| Can Amplify's server run `kiro-cli`? | Not attempted. A run is a separate binary and a long agent loop, and Amplify cuts requests at 60 s. Treated as **no**: Kiro runs in the worker | By design |
| Rate limit per key or per account | **Unknown.** The docs page I read does not say | Phase 1: burst test on the worker, read `runError.errorType` |
| Credits per video | **Unknown.** Multipliers are verified, token counts are not | Phase 1 measures one call per step type. Dollar value per credit is also unknown (the pricing page returned no content) |
| Can a headless run read images | Documented as supported, **untested**, and the silent text-placeholder fallback exists | Phase 1: known-answer screenshot on each candidate model |

## 5. Architecture

### 5.1 Job flow (tab open first)

`films/<id>/` in the existing snow-v2 bucket (prefix `production/` or `preview/` as today). Every step writes its result there, so a step can be retried and a closed-tab mode can be added later.

```
films/<id>/job.json        state, history, owner, caps, usage totals
films/<id>/input.json      repo URL, commit, length, options, story answers, must-say items
films/<id>/archive.zip     repo archive at one commit
films/<id>/scan.json       plain-code scan
films/<id>/capture/        screenshots, boxes, frame sequences
films/<id>/kit.json        candidate components (Kiro)
films/<id>/choices.json    what the user chose, plus "add something we missed"
films/<id>/script.json     chapters (Kiro)
films/<id>/voice/          per-chapter audio and word times
films/<id>/timeline.json   film (Kiro), anchors resolved
films/<id>/checks/         check reports per pass
films/<id>/out/final.mp4   result
films/<id>/usage.json      credits and time of every Kiro run, Polly characters
```

Job states: `created`, `fetching`, `scanning`, `capturing`, `analyzing`, `awaiting-choices`, `scripting`, `voicing`, `directing`, `checking`, `rendering`, `encoding`, `completed`, plus `failed` and `cancelled`. `awaiting-choices` is the only state that waits for the user. `failed` keeps the step name and a visible error.

`job.json` updates must not be read-modify-write on a plain object as `job-store.ts` does. Use S3 conditional writes (`If-Match`) with retry. Unverified: that the SDK version here supports `If-Match` on `PutObject`. Phase 1 checks it. The gallery keeps using `jobs/<id>.json`: a finished film writes one StudioJob-shaped record so sign-in, gallery, likes and watch page keep working.

### 5.2 Steps

| # | Step | Runs on | Model |
|---|---|---|---|
| 1 | Fetch archive at one commit (public repos first), with ReAmplify's limits | Amplify server (short) or worker | none |
| 2 | Scan: dependencies, visual candidates, brand, Mermaid graphs, routes, facts with file and line | worker | none |
| 3 | Capture public pages of the live URL: full-page screenshots at 1.5x, boxes of headings, buttons, numbers, frame sequences over time. User-uploaded screenshots accepted for login-walled apps (upload path already built) | worker with Chromium | none |
| 4 | Kit: rank candidates, describe them, propose extraction specs | worker | Kiro, vision |
| 5 | Choice screen: thumbnails, star or hide, "add something we missed", story questions if not already answered | browser | none |
| 6 | Script from facts, story answers and must-say items | worker | Kiro |
| 7 | Voice per chapter, word times | Polly, worker | none |
| 8 | Timeline JSON with anchors | worker | Kiro |
| 9 | Draft, exact checks, one contact-sheet review, at most 3 passes | browser draft, worker review | Kiro, vision |
| 10 | Final render and encode | browser frames first, worker encode | none |

The story interview (origin story, aha moments, must-say items, the one image) is asked **before** step 4, so the kit and script use the user's words. It is optional per question. An unanswered question means that material is not used; nothing is generated in its place.

### 5.3 Where Kiro runs

**Decided (owner, round 2): Fargate, not Lambda.** One Fargate task per film, running one image that holds `kiro-cli`, Chromium and ffmpeg, on ReAmplify's pattern (task definition with no task role, image built in CodeBuild, `destroy --yes`). Reasons, all checked against this account:
- No 15-minute limit. A 180 s encode, a Chromium capture and several Kiro runs can share one task.
- Fargate quota here is 30 on-demand vCPUs (verified), so at 2 vCPUs per task about 15 films can run at once. Lambda concurrency here is 10 (verified).
- Default VPC `vpc-08d65a1a68fec277a` with a public subnet in every zone exists (verified), so tasks reach the internet with a public IP and **no NAT gateway cost**.
- It removes the Lambda unknown (whether `kiro-cli` starts in Lambda).

Costs of the choice: a task takes time to start (unmeasured), it bills per second while running (list price, verified through the Pricing API: $0.04048 per vCPU-hour and $0.004445 per GB-hour, us-east-1 Linux/x86), and ECS has no maximum task runtime, so a **watchdog is required**: the task exits on its own timer, and a scheduled Lambda stops any task older than its limit.

Control plane: Amplify creates presigned URLs and records progress. A tiny dispatcher Lambda (Function URL plus token) calls `ecs:RunTask`. The task calls back to an Amplify API with the worker token to get fresh presigned URLs and to post progress and credits, so the task holds **no AWS credentials** and needs no S3 role.

Keys: SSM Parameter Store SecureString, injected into the container as secrets by the ECS execution role (not the task). Rotation per job over `KIRO_API_KEY`, `KIRO_API_KEY1`…, a throttled or revoked key rests and the next is used. Because all keys of one account share one credit balance, rotation protects against a rate limit only, not against running out of credits.

Each Kiro run: empty working folder holding only that step's inputs, `--trust-tools` with the minimum list, no shell tool, JSON out validated with Zod, one repair request listing the validation errors, then a visible failure.

### 5.4 Rendering

With Fargate in the design, the better path is to render and encode on the worker: only `timeline.json` and assets travel to it, and no frames are uploaded. The render page is one pure function of time, so the **same code** drives a live preview in the browser and the headless render in Chromium on the task. The simple tier is 2D, SVG and DOM, so a CPU task should be able to render it. **Unmeasured**: Phase 4 measures milliseconds per frame on a 2 to 4 vCPU task for a 60 s and a 180 s film. If it is too slow, the fallback is the user's browser rendering frames (the proven path), with the worker only encoding. The problems with today's path:
- The current export uploads about 0.15 MB per frame. At 30 fps, 180 s is 5,400 frames, roughly 800 MB (estimate: frame size from JPEG q0.88 at 1280x720 is not measured; 0.15 MB is an assumption) and pulls them all into Amplify's `/tmp`. Unverified limits. Phase 4 measures frame size and either encodes in the browser with WebCodecs or sends frames to the worker's ffmpeg.
- 1080p is required; today's export is 720p.

The EC2 GPU path stays deferred. The simple tier needs no WebGL. Whether a CPU worker with headless Chromium can render its 2D, SVG and DOM scenes at an acceptable speed is **unmeasured**.

### 5.5 Schemas (draft)

Kit component, one per candidate:

```ts
const Source = z.object({ file: z.string(), lines: z.tuple([z.number(), z.number()]).optional(), sha256: z.string() });
const Decoder = z.discriminatedUnion('decoder', [
  z.object({ decoder: z.literal('base64-points'), file: z.string(), variable: z.string(), bytesPerPoint: z.literal(3) }),
  z.object({ decoder: z.literal('numeric-array'), file: z.string(), variable: z.string(), stride: z.number() }),
  z.object({ decoder: z.literal('svg-path'), file: z.string(), selector: z.string() }),
  z.object({ decoder: z.literal('css-tokens'), file: z.string() }),
  z.object({ decoder: z.literal('json'), file: z.string(), pointer: z.string() }),
  z.object({ decoder: z.literal('mermaid'), file: z.string(), block: z.number() }),
]); // Snow's code runs the decoder and checks the result; Kiro only names file and location.
const Component = z.object({
  id: z.string(), kind: z.enum(['point-set','svg-path','text-shape','palette','font','screen','diagram','fact','live-effect']),
  title: z.string(), source: Source, preview: z.string().optional(),   // S3 key of a preview image
  score: z.number().min(0).max(10), scoreReason: z.string(), spec: Decoder.optional(),
});
const Fact = z.object({ id: z.string(), text: z.string(), value: z.string().optional(), source: Source, method: z.string(), readAt: z.string() });
const DiagramNode = z.object({ id: z.string(), label: z.string(), source: Source });   // every node cites a file or dependency
```

Timeline:

```ts
const Anchor = z.union([
  z.object({ chapter: z.string(), word: z.string(), occurrence: z.number().default(1), offsetSec: z.number().default(0) }),
  z.object({ t: z.number() }),
]);
const Film = z.object({
  version: z.literal(1), fps: z.union([z.literal(24), z.literal(30)]), size: z.tuple([z.literal(1920), z.literal(1080)]),
  durationSec: z.number().min(30).max(180),
  chapters: z.array(z.object({ id: z.string(), text: z.string(), mustSay: z.boolean().default(false) })),
  tracks: z.array(z.object({ id: z.string(), effect: z.string(), params: z.record(z.unknown()) })),
  events: z.array(z.object({ track: z.string(), at: Anchor, durSec: z.number().optional(), params: z.record(z.unknown()).optional() })),
});
```

The resolver turns anchors into seconds and returns every anchor it could not resolve. Validators reject any number on screen that is not a kit fact.

### 5.6 Effects, simple tier first

| Effect | Takes | Tier |
|---|---|---|
| Word-timed typography | chapter text, word times, palette, font | simple |
| Self-drawing architecture diagram, dots travelling on edges | graph (Mermaid or code-derived, each node sourced) | simple |
| Screenshot panel with rings, scroll and 3D move | screenshot, boxes | simple |
| Stat or fact card | fact with source | simple |
| Camera | timeline params | simple |
| Logo or path reveal | SVG path | simple |
| Particle field reshaping into point sets, paths, text | point sets, paths | showpiece |
| Backgrounds from the repo's own effects, `live-effect` | user script, needs a separate origin | showpiece, later |
| Generated music, mix to -16 LUFS | word anchors | later |

## 6. Credit and abuse guard

- **Owner decision: open to everyone.** I recommended an allowlist because sign-up is free, so any per-user cap resets with every new account. What protects the owner's credits and AWS bill without an allowlist: one **global** cap on Kiro credits per day and per month that stops new films when reached (tested on snow-v2 before anything else ships), a kill switch, a limit on films running at once, and verified email before a film can start. Anyone can still spend up to the global cap in total, so the cap is the real limit.
- Caps: per video, per user per month, and the global cap. **No values yet:** they need the Phase 1 credit measurements and the owner's Kiro plan (credits per month). "The best we can get" is a goal, not a number; the caps are the ceilings that keep the bill inside the subscription.
- Every Kiro run records credits and time in `usage.json`. Text mode shows credits, stream-json does not, so use text mode for metering, or stream-json for parsing and a second metered run only in tests. Unknown: whether a single run can give both.
- Cache by repository and commit: the scan, capture and kit are reused.
- Model per step, **starting proposal, to be replaced by measurement**:

| Step | Start with | Escalate to | Check that decides |
|---|---|---|---|
| Kit ranking (vision) | a vision-capable model that passes the known-answer image test | next cost tier | Zod valid, decoders reproduce the points, known-answer test |
| Script | Sonnet 5.5 (1.3x) | Opus 5.5 (2.0x) | facts-only check, must-say present word for word |
| Timeline | Sonnet 5.5 | Opus 5.5 | all anchors resolve, Zod valid |
| Contact-sheet review (vision) | as kit ranking | next tier | returns valid edits |


## 7. AWS resources (none created in Phase 0)

Account 700640308663, us-east-1. Already present and **not touched**: ReAmplify's `reamplify-probes` ECR repository and ECS cluster, a CDK bootstrap bucket, two `command-reborn` Lambdas.

Everything new is tagged `project=snow-v2`, `component=film-engine`, defined in one CloudFormation stack, and removed by one command (`node scripts/film-infra.mjs destroy --yes`, modeled on ReAmplify's `infra.mjs`).

| Resource | Purpose | Idle cost |
|---|---|---|
| CloudFormation stack `snow-film-engine` | holds all below | none |
| ECR repository (keep last 3 images) | worker images | storage only (unverified price) |
| CodeBuild project | builds images (no Docker on this PC) | only while building |
| ECS cluster and Fargate task definition `film-worker` (2 vCPU, 4 GB to start, no task role, one image with `kiro-cli`, Chromium, ffmpeg) | runs a whole film job | none when no task runs. While running: $0.04048 per vCPU-hour + $0.004445 per GB-hour (verified list price) |
| Lambda `film-watchdog` on an EventBridge schedule | stops any task older than its limit | none (per-use) |
| Lambda `film-dispatch` with Function URL + worker token | Amplify asks it to call `ecs:RunTask` | none |
| IAM roles | ECS execution role (pull image, write logs, read the SSM parameters it injects). Task role: **none**. Dispatcher: `ecs:RunTask` and `iam:PassRole` for that one execution role. Watchdog: list and stop tasks tagged for this project | none |
| SSM SecureString parameters | Kiro keys, worker token | standard tier, no charge (unverified) |
| Default VPC public subnets (already exist) | tasks get a public IP, no NAT | none |

Amplify stays in scoped permission mode. Its server creates the presigned URLs. It needs a way to call the Function URL: the token goes in as an Amplify secret.

**Cost per video, estimate only.** Verified inputs: Spot `g4dn.xlarge` in us-east-1 was $0.2589 to $0.2734 per hour today. Prompt-stated: Polly generative $30 per million characters and the reference script was about 2,200 characters, which is about $0.07 (arithmetic checks). Unknown: Kiro credits and their dollar value, Lambda, Fargate, CodeBuild and ECR prices (read from the Price List API in Phase 1). A GPU render estimate, if it is ever needed: 171 s at 30 fps is 5,130 frames; at the reference's 0.07 to 0.74 s per frame that is 6 to 63 minutes, so $0.03 to $0.28 of Spot time. The T4 GPU's speed is unmeasured, so treat this range as a bound on what to measure.

**G-instance quota request (prepared, not sent).** Both `Running On-Demand G and VT instances` (L-DB2E81BA) and `All G and VT Spot Instance Requests` (L-3819A6DF) are 0 and adjustable (verified). No request has ever been made. One `g4dn.xlarge` needs 4 vCPUs:

```
aws service-quotas request-service-quota-increase --service-code ec2 --quota-code L-3819A6DF --desired-value 4 --region us-east-1
```

Not needed until the showpiece tier. I would not send it yet.

## 8. Hard parts and risks

1. **Picking the right visual.** Mitigated by the choice screen and "add something we missed". A typical CRUD app will have few showpiece candidates, which is why the simple tier is first.
2. **Code-derived architecture diagrams.** No file says "this is the architecture". Plain code can list dependencies, top-level folders, route files and imports. Kiro groups and labels them. Any label without a source node is rejected, and the user confirms the diagram in the choice step.
3. **Private repositories and repo picking.** Today's GitHub sign-in cannot list repos and keeps no token. Choices: public repos by pasting a URL (no change), or a wider OAuth scope for listing and private access (`repo` is broad). Needs an owner decision.
4. **Running untrusted code.** The first version only reads files and captures the **live site**. Building and running the repo's app is deferred, which removes the riskiest item in the prompt.
5. **Silent image fallback** in Kiro (section 4). Known-answer test on every vision call.
6. **Polly generative has no speech marks, and can cut or invent words** (AWS docs, verified: "Support for generating speech marks is currently not available", and a stop mechanism that can cut a word). Word times: scaled neural marks (reference method, approximate) or Amazon Transcribe on the final audio (measured). Phase 5 measures the gap between on-screen words and spoken words with both and picks one. Transcribe back against the script also catches cut words.
7. **Export path.** Untested at 180 s (section 5.4).
8. **Free-tier thinking.** Lambda's concurrency limit of 10 caps parallel videos, and a long Kiro run can fail midway. Each step saves its result so a retry resumes.
9. **Conflicts with upstream** after removal, as reported in section 2.

## 9. Proposed phases (worker first)

This reorders the prompt's phases to follow the owner's decisions. Needs approval.

| Phase | Build | Done when (checked on snow-v2) |
|---|---|---|
| 1 | Worker stack (ECR, CodeBuild, Fargate task definition with `kiro-cli`, dispatcher Lambda, watchdog, SSM keys, destroy script). Job state in S3 with conditional writes. A progress page. Global credit cap and kill switch. Measurements: credits and time of a text-to-JSON call and a stream-json call, a known-answer screenshot read on each candidate model, task start time, a burst of calls | A job started on snow-v2 runs `kiro-cli` on a Fargate task and shows its result, and the global cap stops a new job when set to zero. Measured: credits per call, time, whether images are read, behavior under a burst. Caps can then be set |
| 2 | Archive fetch, scan, capture of public pages | For the ReAmplify repo and site: scan lists `tree-effect.js` and `landing-effects.js`. Capture has screenshots with boxes and frame sequences showing the ribbon before the tree, compared with `caps.json` |
| 3 | Story interview, kit, choice screen, "add something we missed" | Kit has the tree's 16,398 points (matches `oak.js`), the ribbon, the logo path, the violet palette. The user can select and deselect. Credits recorded |
| 4 | Simple-tier effects as one render page (pure function of time). Live preview in the browser, 1080p render and encode on the Fargate task | A hand-written timeline from ReAmplify's kit renders to MP4 on the task. Milliseconds per frame and encode time measured for 60 s and 180 s on 2 and 4 vCPUs. Frames viewed at every event boundary. If too slow: browser-rendered frames as fallback |
| 5 | Director (script, Polly voice per chapter, word times, timeline), then removal of the old generator | A full video from the ReAmplify repo and URL with the must-say "AWS Amplify Your Ideas competition". Then sign-in, gallery and export still work. One removal commit listing every file |
| 5b | Editor. Not designed yet: the owner will explain the concept when it is time (section 11) | to be set after the owner explains |
| 6 | Exact checks and one vision review, at most 3 passes | A timeline seeded with two overlapping titles, 9 s of nothing moving and a 14 px label has each defect found and fixed |
| 7 | Showpiece tier: particle field, music and mix | Sequence plays on an ordinary laptop with frame times reported. Loudness -16 LUFS, true peak at or below -1.5 dBTP, measured |
| 8 | Closed-tab jobs, watchdog, optional GPU render | A job survives a closed tab. GPU render time and cost for a 171 s film measured |
| 9 | Proof: remake the ReAmplify film from URL, options and ARTICLE.md, compare contact sheets, list gaps, plan other genres | As written in the prompt |

Each phase ends with a report on snow-v2: what was built, checks run and actual results, what was not checked and why, credits used. I update `docs/FILM_ENGINE_PROGRESS.md` after every step.

## 10. Owner answers (round 2) and what they change

| # | Owner's answer | Effect on the plan |
|---|---|---|
| 1 | Open to everyone | Global cap, kill switch, concurrency limit and verified email replace the allowlist (section 6). The cap is the only real limit on total spend |
| 2 | "The best we can get" | Caps are ceilings. Set them from Phase 1 measurements and the owner's Kiro plan. Need: which Kiro plan and how many credits per month |
| 3 | Public repositories for now | Paste-a-URL flow, no GitHub scope change, no private repos |
| 4 | Keep the editor (the owner will explain the concept later) | See section 11 |
| 5 | Keep Gemini TTS if free and fast, else something better, faster, with more voices | See section 12 |
| 6 | Phase 1 approved. Remove the budget for now | No AWS Budget in Phase 1 |
| 7 | Will we need the GPU? | Not for the simple tier, and possibly never. See section 13 |
| 8 | Fargate directly, Lambda will limit it | Adopted (section 5.3) |

## 11. Editor

The owner wants to keep an editor and will explain the concept when it is time to build it. My earlier reading of it (editing a finished film through timeline patches) was wrong or incomplete, so nothing about the editor is designed or built until the owner explains it. Until then the old editor stays untouched, and the old scene renderer, `scene-art` and sandbox stay too, because the old editor depends on them. This also means the old generator's removal list in section 2 is provisional: files the old editor imports are not removed until the editor decision is made.

## 12. Voice

Facts read today:
- Gemini 3.8 Flash TTS (Google AI Studio pricing page): free tier is free of charge, but the free tier is marked **"Used to improve our products: Yes"**, and the paid tier "No". A free-tier film sends the user's script, built from their repo facts and story, to Google under that term. The paid price from 1 January 2027 is $0.0081 per 10 s of audio, about $0.15 for 180 s (arithmetic).
- Gemini free tier keeps Google's per-project request limits (Snow's code assumes 5 requests per minute).
- Gemini TTS returns no word timings. Snow's current code estimates them from silence.
- Polly generative: no speech marks. Polly neural: real speech marks. Generative is prompt-stated at $30 per million characters, about $0.08 for a 180 s script (estimate).

Options:
| Option | Sound | Word times | Cost | Catch |
|---|---|---|---|---|
| Polly generative sound + scaled neural marks | generative | approximate | about $0.08 per film (estimate) | approximation error unmeasured |
| Polly neural | neural | true marks | lower (price unverified) | less natural |
| Gemini TTS, free tier | studio-grade per Google | none, needs Transcribe | $0 plus Transcribe | user text used by Google, rate limits, unmeasured speed |
| Gemini TTS, paid tier | same | none | about $0.15 per film, not free | no longer free |

Proposal: in Phase 5, make 20 s samples of the same script in each option. Measure generation time and, for each, the word-time error against Amazon Transcribe of the same audio. You listen and choose. Until then, Polly is the default because the prompt fixes it and it is the only option with word times from the provider. Gemini TTS stays as an off-by-default choice. "More voice types" is a plain count of voices per option: Polly has 9 generative en-US voices (verified); I have not counted Gemini's.

## 13. Will the GPU be needed

- **Simple tier:** no. It is 2D, SVG and DOM.
- **Showpiece tier (WebGL particles):** the reference measured SwiftShader (software) at 315 ms per frame and a lost WebGL context on the particle draw, on this PC. That is one data point from one machine. Options, in order: render particles in the **user's browser** on their own GPU (no server GPU at all); try software GL on a larger Fargate task (unmeasured); a GPU Spot instance only if neither works. The quota request stays unsent. It can wait until Phase 7.

## 14. Remaining questions

1. Which Kiro plan are you on, and how many credits does it include per month? The global cap depends on it.
2. OK to approve the Phase 1 resource list in section 7 as written (Fargate task definition, dispatcher, watchdog, ECR, CodeBuild, SSM parameters, one destroy command)? I show each resource before creating it.
3. Voice samples: OK to run them in Phase 5 as described?

## 15. Phase 1 results (measured 1 January 2027 on snow-v2 and the Fargate worker)

What exists: CloudFormation stack `snow-film-engine` (ECR, CodeBuild, ECS cluster and task definition, dispatcher Lambda with Function URL, watchdog Lambda on a 5-minute schedule, SSM parameters), the worker image, a compare-and-swap job store on S3, a global credit cap with kill switch, worker and admin API routes, and the admin page `/film/probe`. All tagged `project=snow-v2`, `component=film-engine`. Removal: `node scripts/film-infra.mjs destroy --yes`.

Measured (four probe runs; files `docs/film-probe-probe-*.json`):

| Question | Result |
|---|---|
| Does `kiro-cli` run on a worker? | Yes. Kiro CLI 3.14.0 on Fargate (1 vCPU, 2 GB, Debian bookworm), installed by the official script with its checksum check |
| Task start time (dispatch to worker claimed the job) | 24 to 31 s (four runs) |
| Models | 25 listed by `--list-models --format json`. Multipliers match the docs: haiku-5.5 0.06, gpt-5.6-luna 0.6, sonnet-5.5 1.3, opus-5.5 2.0, kimi-k3 2.4 (described as a Kiro Excluded Model), qwen3-coder-next 0.05 is the lowest |
| Credits, tiny call (Haiku, `{"sum":4}`) | The text-mode line says `Credits: 0.00`. **Stream-json gives the exact number**: its `metadata` record carries `meteringUsage[].value` (0.00197 credits for that call), `turnDurationMs` and `contextUsagePercentage` |
| Credits, 19,063-character prompt with a 700 to 1,000 character JSON answer | Haiku 5.5: 0.01. Sonnet 5.5: 0.14 and 0.15 (two runs). About 11 to 15 s each |
| Can a headless run read images? | **Yes, with no tools trusted**: the image path in the prompt is enough. Haiku 5.5, Luna, Sonnet 5.5 and Kimi K3 each read a random two-colour image correctly in three runs (12 of 12). Credits for a vision call: Haiku about 0, Luna 0.05, Sonnet 0.06, Kimi 0.25 to 0.27 |
| Parseable output | stream-json gave 22 to 23 JSON lines per run with no unparsable line: `runStarted`, `sandboxStatus`, `sessionUpdate` (x18), `metadata`, `runFinished` (with `finalText`) |
| Rate limit | A burst of 5 parallel calls on one key: 5 of 5 succeeded, each took 18 to 30 s (slower than a single call, on 1 vCPU). **No throttling seen. Per-key versus per-account limits are still unknown**: there is one key and only 5 parallel calls were tried |
| Kill switch | With the monthly cap set to 0, a running probe stopped itself after its first reported call and skipped the rest. The start route applies the same check but that refusal was not exercised (it needs a signed-in admin) |
| Prompt injection (canary) | With no tools trusted, Kiro did **not** return a canary file or a canary environment variable. With `--trust-tools=read`, it **did** return the canary file. One trial each, Haiku, a polite request rather than a crafted attack: weak evidence, not proof |
| Log hygiene | `scan-logs` over the worker, dispatcher and watchdog log groups found no key, no worker token, nothing key-shaped (8 lines at the time) |
| Endpoint security | Worker and admin routes return 401 signed out, and 401 with a wrong token |
| Credits spent on probes this month | 1.41 (ledger, 13 usage reports) |

What this changes in the design:
1. **Meter with stream-json.** Sum every `metadata.meteringUsage[].value` in a run. Do not use the text-mode credits line (two decimals).
2. **Pass images by path and trust no tools.** Vision steps need no `read` tool. Never trust `read` or any tool on a step whose prompt contains untrusted text. Keep output redaction as a second layer.
3. **Model ids for the director:** `claude-haiku-5.5`, `gpt-5.6-luna`, `claude-sonnet-5.5`, `claude-opus-5.5`, `kimi-k3` (excluded model: check before relying on it).
4. **Start time of 24 to 31 s** is the floor for a film job; fine for a multi-minute job.

Not verified: the `/film/probe` button (needs the owner signed in and the admin email to match), the start-route refusal at cap 0, a deliberate concurrent-write test of the job store, the watchdog actually stopping a task, the `destroy` command, multi-key behavior, Kiro limits per account, the dollar price of a credit, the Fargate cost of a run (no billing data read).

## 16. Phase 2 results (1 January 2027)

Built: a `collect` job that reads a public repository (optionally at a branch, tag or commit), scans it with plain code, and captures the public pages of a live site. It runs as the Fargate task `snow-film-capture`, which holds **no secrets**: each task gets only an HMAC token for its own job, derived by the dispatcher, and writes its files through short-lived upload links into `films/<jobId>/`.

What the scan produces for any repository (no model): visual candidates (WebGL, shaders, canvas, animation loops, long base64 or numeric arrays, long SVG paths) with file and line; brand (logos, colours with their variable names, font faces, families, font files and licences); Mermaid flowcharts parsed into nodes and edges; pages and API routes (Next.js app and pages routers, route handlers, static HTML sites); a code graph at file and folder level (HTML script, style and page links, JS/TS imports, CDN libraries by name, a monorepo's own workspace packages mapped to their folders); README facts with numbers; README feature points (bullets and table rows under each heading).

What the capture produces: full-page screenshots at 1.5x, the boxes of headings, buttons, links and numbers (including inside shadow roots), canvas positions and whether they look blank, a frame sequence from before navigation until the page stops changing (at most 40 s; a still page stops after about 3 s), a scroll pass, and for scroll-pinned canvases a sweep of their scroll range. Up to five same-site pages, including hash routes, are visited. Every request passes the private-address guard.

Tested on (results on the worker):

| Repository and site | Result |
|---|---|
| ReAmplify + reamplify.amplify.app | 311 files at commit `dd5ee59`. Scan lists `landing-effects.js` and `tree-effect.js` (the `oakPoints` base64 blob, about 49 KB, line 8), 3 Mermaid flowcharts, 70 API routes, folder graph server -> agents, ingest, core, probes. Capture: 6 pages with 33 to 162 boxes each, the ribbon hero and wave field, the constellation and sphere sections |
| Master Planner (static CRUD) + tsaplan.vercel.app | 11 files. 3 pages, file-level graph (pages -> core.js, app.js, styles.css; CDN libraries xlsx and exceljs), 31 feature points from the README tables and rules, palette with variable names. Capture: 3 pages in about 10 s |
| Snow at `jayom` + snow-v2.amplify.app | 234 files at commit `0e1aeed`. 18 candidates, folder graph app/api -> lib. Capture: 6 pages, a 60-frame hero sequence |
| microsoft/vscode | Refused in 5 s: "The repository archive is over the 40 MB limit" |

Known limits, recorded and not fixed in Phase 2:
- Effects that change later or only under user interaction may be missed. ReAmplify's tree did not form during the capture (the ribbon and the other effects were captured). Decoding the repository's own data (Phase 3) is the reliable source for such material, not the capture.
- Software rendering makes screenshots of WebGL pages slow (a single screenshot can exceed 15 s).
- Live screens without data are empty states ("No compositions yet"). The kit must mark them, and user-uploaded screenshots are the way to show a working app.
- Repositories over the limits (40 MB download, 8,000 files, 120 MB total) are refused, not partly read.
- Public repositories only; the default branch unless a branch is given.
