# SNOW — Code-Rendered Video Studio

**SNOW** turns prompts, code, and uploaded resources into editable **30s to 90s** narrated videos with live component editing, timelines, a public gallery, and MP4 export.

- **Production:** https://snow.amplify.app
- **Preview (`utsav` branch):** https://preview-z73y--snow.amplify.app
- **Repository:** https://github.com/Utsav-Singh-35/SNOW
- **Legacy v1 Snapshot Tag:** `legacy-snow-v1` (original pre-Studio commit `0f680cd`)

---

## Key Features

- **Legacy SNOW UI + Snow Studio Editor:** Warm obsidian (`#10100f`), flame-cyan shimmer (`#80f4ff`), `Inter Tight`, WebGL2 depth-reactive clouds hero, split-screen `AuthLayout` + rotating SVG `AuthShowcase`, and a 4-pane Remotion-style component editor at `/snow-studio`.
- **Component-Level Editing:** Preview vs Edit mode, click & drag layers on the canvas (`PirateShip`, `OceanWaves`, `Moon`, `Lighthouse`, `CompassRose`, `Stars`, `TitleText`, `Captions`, `Background`), lock styles, right-click context actions, apply edits across all scenes, and export standalone Remotion TSX.
- **561 Indexed Snow Skills + 250 Motion References:** 266 Visual Styles, 295 Production Skills, and 250 attributed `prompt-motion.com` video preview references searchable at `/library`.
- **Dual-Mode Storage (Local + Amazon S3):** Uses Amazon S3 automatically when `BUCKET_NAME` is set (`S3_PREFIX=snow-studio/` isolates keys from legacy UUID jobs), with HTTP `Range` streaming for MP4/WAV scrubbing, and falls back to `./generated/` locally.
- **Auth & Verification:** Salted `scrypt` email/password signup with **6-digit Amazon SES v2 OTP** (sandbox-safe fallback) + **GitHub OAuth login**.
- **Public Gallery & YouTube-Style Watch Page:** Share public videos at `/gallery` and `/export/[id]` with chapters, likes, views, comments, visibility toggle, and MP4 download.

---

## AWS Services Used

Generation is two steps: **Amazon Nova 2 Lite (Bedrock)** picks the skills and drafts a plan from `skill-index.json`, then **Gemini** writes the storyboard from the selected skill guides. Without `BEDROCK_MODEL_ID`, skills are matched by keywords.

Publish the skills to a bucket with `node scripts/build-skill-index.mjs` then `node scripts/upload-skills.mjs` (needs `BUCKET_NAME`, `S3_PREFIX` and AWS credentials).

| AWS Service | What SNOW Uses It For | Status |
| --- | --- | --- |
| **AWS Amplify (Gen 3)** | Hosts the Next.js 16 app + API routes, provides managed sign-in, PostgreSQL database (23 preserved migrations), and Data API | **Active** (`snow.amplify.app` + `preview-z73y--snow.amplify.app`) |
| **Amazon S3** | Skills catalog, accounts, storyboards, TSX code, audio WAVs, exported MP4s, and uploaded resources (`snow-studio/` prefix isolation) | **Active** (`snow_production_data` / `snow_preview_data`) |
| **Amazon SES v2** | Sends 6-digit email verification OTP codes on signup/login (graceful sandbox fallback while unverified) | **Configured** (`us-east-1`) |
| **Amazon Polly** | Optional neural AI narration voices (`TTS_PROVIDER=polly`) | Adapter ready (`src/lib/ai-providers.ts`) |
| **Amazon Transcribe** | Optional transcripts for uploaded user recordings (`TRANSCRIBE_ENABLED=true`) | API ready (`/api/transcribe`) |
| **AWS Lambda** | Background `Worker` (imports, jobs, clean-up), `Exporter` (FFmpeg container), and `SceneChecker` (sandboxed QA container) | Defined in CDK (`infra/`), legacy stacks active |
| **Amazon EventBridge** | Daily cleanup of stale temporary files (`clips/`, `tmp/`) | Defined in CDK (`DailyCleanup`) |
| **Amazon VPC** | Isolated `PRIVATE_ISOLATED` network (`natGateways: 0`, no internet egress) for `SceneChecker` | Defined in CDK |
| **Amazon ECR** | Container image storage for `Exporter` and `SceneChecker` | Defined in CDK |
| **Amazon CloudWatch** | Application & Lambda logs, error alarms, and near-timeout alarms | Active / defined in CDK |
| **Amazon SNS** | Emails CloudWatch alarm notifications | Active / defined in CDK |
| **AWS Budgets** | Monthly spending alert (`snow-monthly-50-usd`, \$50/mo limit, excluding Kiro) | **Active** |
| **AWS IAM (OIDC)** | Least-privilege execution roles + keyless GitHub Actions OIDC deploy role (`SnowGithubDeploy`, zero stored AWS keys) | **Active** |
| **AWS CDK & CloudFormation** | Defines and deploys the worker, exporter, scene-checker, VPC, alarms, and cleanup stacks | Active (`infra/`, `SnowCi`, `SnowBudget`, `CDKToolkit`) |
| **Amazon Bedrock** | Nova 2 Lite selects skills and plans each video | Enabled where the `snow_nova` integration is connected (`BEDROCK_MODEL_ID`) |

### Cost Separation (for Hackathon Submission)
1. **Amplify Gen 3 Basic Plan (Free):** site hosting, sign-in, managed PostgreSQL database, Data API.
2. **Outside the Free Plan (Pay-Per-Use / Promotional Credits):** S3 storage, Lambdas, ECR, isolated VPC (\$0 NAT Gateway cost), optional Polly/Transcribe, CloudWatch/SNS.
3. **AI Generation (Current):** Google AI Studio Free Tier (`gemini-3.8-flash` + `gemini-3.8-flash-tts`) = **\$0**.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the full architecture diagram and upgrade path.

---

## Branching & GitHub Actions CI/CD Workflow

All development follows a two-stage pipeline:

1. **Commit & push to `utsav`** → runs `npm ci`, `npx tsc --noEmit`, `npm run build`, and deploys **`preview`** (`https://preview-z73y--snow.amplify.app`).
2. **Verify `preview`**, then **merge `utsav` → `main`** (PR runs build & typecheck checks first!) → deploys **`production`** (`https://snow.amplify.app`).

Workflow file: [`.github/workflows/deploy-amplify.yml`](./.github/workflows/deploy-amplify.yml) (uses GitHub OIDC `id-token: write` with secret `AWS_DEPLOY_ROLE_ARN` = `arn:aws:iam::025066242516:role/SnowGithubDeploy`).

---

## Local Development

```bash
npm install
# Create .env.local and add GEMINI_API_KEY (or GEMINI_API_KEYS=key1,key2,...)
npm run dev
```

Open `http://localhost:3000`. Without `BUCKET_NAME`, SNOW automatically reads and writes inside `./generated/` and bundled `./src/data/*.json`.

### Key Environment Variables
Set these in `.env.local`:
- `GEMINI_API_KEY`, `GEMINI_TEXT_MODEL`, `GEMINI_TTS_MODEL`, `GEMINI_TTS_VOICE`
- `SNOW_SESSION_SECRET`, `APP_URL`
- `BUCKET_NAME`, `BUCKET_REGION`, `S3_PREFIX` (auto-injected by Amplify Gen 3 S3 integration)
- `SES_FROM_EMAIL`, `SES_REGION`
- `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`
- `TTS_PROVIDER` (`gemini` default | `polly`), `POLLY_VOICE_ID`, `TRANSCRIBE_ENABLED`

---

## Verification

```bash
npx tsc --noEmit
npm run build
```

Built for the **AWS Builder Center "Amplify Your Ideas" Hackathon** by Utsav Singh.
