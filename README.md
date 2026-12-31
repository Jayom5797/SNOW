# SNOW

**You built it. Now tell the story.** SNOW turns your project and your own words into a short video where you are the hero.

- A story chat asks one question at a time. Nothing about you is made up: every line of the script names the answer or the code it came from, a code check refuses additions, and you approve each line.
- You choose who it is for (family, recruiter, developers) and a vibe (colours, pacing, music made by SNOW itself).
- "Tell it yourself" records your voice; an AI voice is the fallback. The ending is signed with your name, photo, line and link.
- Claims about code are quoted from your repository and link to the exact lines.

SNOW turns a public GitHub repository into a narrated explainer video. A helper reads the code and plans the video, the creator reads and changes the plan, each scene is built from what the code and the repository's own pictures really say, and the result is a video that can be edited, voiced, published as a link and exported as an MP4.

Live: https://snow.amplify.app

Built for the AWS Builder Center hackathon "Amplify Your Ideas" (category `#personal-expression`) by **Utsav Singh**.

## What it does

1. **Import.** Paste a public GitHub repository address. A worker reads it (no token, public repositories only), keeps the text files and pictures, and finds the functions, classes and calls (Python in depth, eleven other languages by name).
2. **Plan.** On `/create` the creator writes a brief. The helper reads the README, the code and the pictures and proposes an outline: a title scene, diagrams, a code scene, pictures, result and statistic cards, an end scene. It says what the brief asked for and the repository cannot show. The creator edits the outline and confirms it.
3. **Build.** Each scene is built on its own from the outline. Every number on screen has to appear in a file the helper read. Every box in a diagram points at real lines. A picture is chosen by looking at it. The checks are code, not a prompt, and a scene that fails them is sent back.
4. **Design (optional).** A figure scene can be laid out by a model as its own designed scene, written as code and run in a sandbox with no network.
5. **Voice.** An AI voice (Amazon Polly) reads each scene's script and is labelled as AI, or the creator records their own voice in the editor with a pointer, pen and camera.
6. **Edit.** A full studio: timeline, diagram editor, layers (text, pictures, shapes), motion, transitions, captions that follow the spoken words, undo and redo.
7. **Share and export.** Publishing makes an immutable version with a link that needs no account. Export makes an MP4 (H.264 and AAC) through a Lambda that renders the same scenes frame by frame.

Nothing the helper makes is published or exported without the creator pressing a button.

## Architecture

```mermaid
flowchart LR
  Browser["Browser<br/>React, Remotion player, studio"]
  subgraph Amplify["AWS Amplify Gen 3 (one app)"]
    Static["React build from the CDN"]
    API["Express /api<br/>presigned URLs, start jobs"]
    Backend["Amplify backend<br/>Better Auth, Data API,<br/>PostgreSQL with row level security"]
  end
  S3[("S3<br/>code snapshots, recordings,<br/>pictures, exports")]
  Worker["Worker Lambda<br/>import, agents, voices,<br/>transcripts, designs"]
  Checker["SceneChecker Lambda<br/>isolated VPC, no route out"]
  Exporter["Exporter Lambda<br/>Remotion, Chromium, ffmpeg"]
  AI["Amazon Bedrock<br/>Claude, Nova, Kimi"]
  Voices["Amazon Polly<br/>Amazon Transcribe"]

  Browser --> Static
  Browser --> Backend
  Browser --> API
  API -->|job file| S3
  S3 -->|event| Worker
  Worker --> Backend
  Worker --> AI
  Worker --> Voices
  Worker --> Checker
  API --> Exporter
  Exporter --> S3
  Worker --> S3
```

- Long work (imports, agent runs, voices, designs, exports) runs in Lambda functions started through a job file in S3, because Amplify server code stops after 60 seconds.
- The database, sign-in and data access stay on Amplify. Every table has row level security. Viewers of a published link have no account and no table access.
- Code written by a model (designed scenes) is never run in the page: it runs in a sandboxed frame with no network, and a checker Lambda in an isolated VPC draws it and measures it first.
- The infrastructure beyond Amplify is in `infra/` (AWS CDK, TypeScript): the worker and exporter stacks for preview and production, alarms, and a monthly budget alert.

## Folders

| Folder | What is in it |
|---|---|
| `frontend/` | React 19 and Vite: the studio, the Create flow, the player, the dashboard and the Library |
| `backend/` | Express API on Amplify and the browser and access-rule tests |
| `worker/` | The worker Lambda: import, code analysis, agents, voices, designs |
| `exporter/` | The Lambda image that renders MP4 files and checks designed scenes |
| `video/` | The Remotion scenes and the kit used by the editor stage and the export |
| `shared/` | Code used by every part: the tour format, the checks, the voices |
| `infra/` | CDK stacks |
| `migrations/` | Database migrations |
| `.kiro/` | The project notes: requirements, design, tasks and the current state |

## Development

Install dependencies:

```bash
npm install
```

Start Docker Desktop, then start the local Amplify backend (database and sign-in) together with the React frontend and Express API:

```bash
aws amplifygen3 local run
```

- App: http://localhost:3000 (the backend only trusts this origin)
- Local Amplify console: http://localhost:54323
- Mail catcher for verification emails: http://localhost:8025

`aws amplifygen3 local stop` stops the backend and keeps its data. Plain `npm run dev` starts the frontend on http://localhost:5173 and the API on port 5000, without the backend.

### Tests

```bash
npm test                                        # unit tests of every package
npx vitest run shared worker --exclude "**/cdk.out/**"   # shared and worker
node backend/test/run-all.local.js              # every browser suite (needs `local run`)
```

The browser suites drive the installed Chrome through `playwright-core`, create temporary users and delete them. The deployed checks create a temporary user on a real environment and refuse production unless `ALLOW_PRODUCTION=1`:

```bash
node backend/test/import.preview.js <site> <backend>               # import, tour, recording, publish
node backend/test/create.preview.js <site> <backend> <out dir>     # the Create flow with real model calls
```

A test never contains a password, token or key as text: they are made at run time, and a test fails if one comes back.

## Deployment

SNOW deploys to AWS Amplify Gen 3 as one app. `amplify.jsonc` holds the build settings.

- A push to `main` deploys production.
- A push to any other branch deploys preview.
- The worker and exporter are CDK stacks (`SnowWorkerPreview`, `SnowWorkerProduction`). After a change to `worker/`, `shared/` or `video/`, deploy them from `infra/`:

```bash
aws sso login --profile snow
cd infra
$env:AWS_PROFILE = "snow"
npx cdk deploy SnowWorkerPreview --require-approval never
```

A new client-side route needs a rewrite in the `routes` block of `amplify.jsonc`.

## Branch workflow

- Develop on `utsav`. Pushing it deploys the preview environment.
- `utsav` goes into `main` as one squash commit, then `utsav` is realigned with `main`. Details are in `.kiro/steering/git-workflow.md`.

## Cost and limits

- Models are run through Amazon Bedrock and paid for with AWS credits. Each agent run is limited in steps and tokens, and each person is limited in runs per day.
- A scene build costs a few cents in the runs measured so far. The cost of a whole video (plan, scenes, designs, voices, export) is measured during the pilot and written in the notes.
- Public repositories only, 5,000 text files and 300 pictures per import.

## Project notes

For the current state, decisions and the list of what is left, read `.kiro/steering/snow-state.md` and `.kiro/specs/snow-v1/tasks.md`.
