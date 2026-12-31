# Snow Studio — AWS Architecture (SNOW Reference Model)

This document aligns **Snow Studio** with the **SNOW** AWS architecture while keeping **Google AI Studio Free Tier (`gemini-3.8-flash` + `gemini-3.8-flash-tts`)** for generation right now. **Amazon Bedrock is intentionally disabled** in the current state and reserved for future evaluation (planning, voice, modification, or suggestions).

---

## 1. Service Map

| Service | What SNOW / Snow Studio Uses It For | Current State in `snow-studio` |
| --- | --- | --- |
| **AWS Amplify (Gen 3)** | Hosts the Next.js site and API routes; provides sign-in, PostgreSQL database, and Data API | **Live (`preview`)** — hosting + API deployed at `https://preview-ijrh--snow-studio.amplify.app` (`vxgcphf2e4`). Ready to enable `backend` (Postgres + Auth + Data API). |
| **Amazon S3** | Imported code, pictures, recordings, exported videos, job JSONs, skills catalog, and accounts | **Live** — `snow-studio-storage-025066242516-us-east-1` (Block Public Access ON, SSE-S3 `AES256`, HTTPS-only policy, connected via `snow_storage`). |
| **AWS Lambda** | Background `Worker` (imports, jobs, clean-up), `Exporter` (FFmpeg MP4), and `SceneChecker` (sandboxed QA) | **Scaffolded in CDK** (`infra/lib/snow-studio-worker-stack.ts`, isolated from existing `SnowWorker*` stacks). |
| **Amazon Bedrock** | Optional future model provider (e.g., Kimi K3.1 / Nova Pro / Nova 2 Lite) for planning, voice, modification, or suggestions | **Disabled (Not Used)** — Google AI Studio Free Tier (`gemini-3.8-flash` + `gemini-3.8-flash-tts`) handles all generation right now. Zero Bedrock IAM permissions attached. |
| **Amazon Polly** | AI narration voices (optional alternative to Gemini TTS) | **Adapter ready** (`src/lib/ai-providers.ts`; enable with `TTS_PROVIDER=polly`). Default remains Gemini TTS (`Charon`). |
| **Amazon Transcribe** | Transcripts of uploaded user recordings | **Adapter + API ready** (`src/app/api/transcribe/route.ts`; uses S3 media keys). |
| **Amazon EventBridge** | Daily clean-up of unused temporary files (`uploads/`, `clips/`) | **Scaffolded in CDK** (`DailyCleanup` rule invoking `Worker`). |
| **Amazon VPC** | Isolated network (`PRIVATE_ISOLATED`, **no internet**, **no NAT Gateway**) for `SceneChecker` | **Scaffolded in CDK**. |
| **Amazon ECR** | Stores container images for `Exporter` (FFmpeg) and `SceneChecker` | **Scaffolded in CDK** (Docker image assets). |
| **Amazon CloudWatch** | Logs, error alarms, and near-timeout alarms for all 3 Lambdas | **Scaffolded in CDK** (14-day retention). |
| **Amazon SNS** | Emails operational alarms | **Scaffolded in CDK** (optional email subscription parameter). |
| **AWS Budgets** | Monthly spending alert | **Active at account level** (`snow-monthly-50-usd`, \$50/month limit, excluding Kiro). |
| **AWS IAM** | Least-privilege execution roles + GitHub Actions OIDC deploy role (no stored AWS keys) | **Existing OIDC provider reused** (`token.actions.githubusercontent.com`); dedicated `snow-studio` role defined in CDK. |
| **AWS CDK & CloudFormation** | Define and deploy the worker, exporter, scene-checker, VPC, alarms, and cleanup stacks | **Ready to synthesize** (`infra/` — `SnowStudioWorkerPreview` & `SnowStudioWorkerProduction`). |

---

## 2. Two Costs to Keep Separate (for Articles & Hackathon Submission)

1. **Amplify Gen 3 Basic Plan (Free)**
   - Web hosting (Next.js SSR + static assets + TLS/CloudFront)
   - Managed Sign-in (when `backend` is enabled)
   - Managed PostgreSQL database & Data API (when `backend` is enabled)
2. **Outside the Free Plan (Pay-Per-Use / Promotional Credits)**
   - **Compute & Media:** AWS Lambda (`Worker`, `Exporter`, `SceneChecker`), Amazon ECR container storage
   - **Storage & Networking:** Amazon S3 (`snow-studio-storage-025066242516-us-east-1`), Amazon VPC (isolated subnets — **\$0 NAT Gateway cost** because `natGateways: 0`)
   - **Voice & Transcription (optional):** Amazon Polly, Amazon Transcribe (only billed when used)
   - **Observability:** Amazon CloudWatch Logs/Alarms, Amazon SNS
   - **AI Generation (current):** Google AI Studio Free Tier (`gemini-3.8-flash` + `gemini-3.8-flash-tts`) = **\$0** (no Bedrock cost)

---

## 3. Architecture Diagram (Current + CDK Worker Stack)

```mermaid
flowchart TD
    User["User Browser (Snow Studio Editor)"] --> Amp["AWS Amplify Gen 3 (Free Basic Plan: Site + API + Future Auth/Postgres/Data API)"]
    Amp -->|"Primary AI ($0 Free Tier, No Bedrock)"| Gemini["Google AI Studio (gemini-3.8-flash + gemini-3.8-flash-tts)"]
    Amp -->|"Optional Voice / Transcripts"| MediaAI["Amazon Polly / Amazon Transcribe"]
    Amp -->|"Read/Write (IAM Scoped)"| S3["Amazon S3 (Private, SSE-S3, TLS-only)"]
    User -->|"OAuth 2.0"| GH["GitHub OAuth"]
    Amp -->|"Optional OTP"| SES["Amazon SES v2"]

    subgraph CDK["CDK Worker Stacks (Outside Basic Plan, No Bedrock IAM)"]
        EB["EventBridge (Daily Cleanup)"] --> Worker["Lambda: Worker (Imports / Jobs / Cleanup)"]
        Exporter["Lambda Container: Exporter (ECR + FFmpeg)"] --> S3
        Worker --> S3
        VPC["Amazon VPC (PRIVATE_ISOLATED, No Internet)"] --- Checker["Lambda Container: SceneChecker (ECR)"]
        CW["CloudWatch Logs & Alarms"] --> SNS["Amazon SNS Alerts Email"]
    end

    GHA["GitHub Actions (OIDC, No Stored Keys)"] -->|"Deploy"| Amp
    Budget["AWS Budgets (snow-monthly-50-usd)"] -.->|"Monthly Alert"| SNS
```

---

## 4. Existing Account Resources Reused (Not Overwritten)

- **Existing Amplify App:** `snow` (untouched)
- **Existing Worker Stacks:** `SnowWorkerPreview`, `SnowWorkerProduction` (untouched)
- **Existing OIDC Provider:** `arn:aws:iam::025066242516:oidc-provider/token.actions.githubusercontent.com` (reused)
- **Existing Monthly Budget:** `snow-monthly-50-usd` (\$50/mo limit, excluding Kiro)

---

## 5. Future Optional Evaluation: Amazon Bedrock

Bedrock is **not** wired into generation right now. If needed later, add a single behind-flag adapter in `src/lib/ai-providers.ts` for:
- Story planning / beat sheets
- Script & scene code modification / repair suggestions
- Alternative voice/model fallback when Google AI Studio Free Tier rate-limits
