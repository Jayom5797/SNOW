# Snow Studio — AWS CDK Worker Infrastructure

Separate from existing `SnowWorkerPreview` / `SnowWorkerProduction` stacks.
**Zero Amazon Bedrock permissions or calls** — generation stays on Google AI Studio Free Tier.

## Resources Defined
- **Amazon S3**: imports existing `snow-studio-storage-025066242516-us-east-1`
- **AWS Lambda `Worker`**: imports, jobs, EventBridge daily cleanup (`clips/`, `tmp/`)
- **AWS Lambda `Exporter` (ECR Container)**: FFmpeg MP4 muxing & `ffprobe` validation
- **AWS Lambda `SceneChecker` (ECR Container in Isolated VPC)**: no-internet scene validation (`natGateways: 0`)
- **Amazon EventBridge**: `DailyCleanup` schedule
- **Amazon CloudWatch**: 14-day log groups + error/timeout alarms
- **Amazon SNS**: `AlertsTopic` (set `SNOW_ALERT_EMAIL` for email notifications)
- **AWS IAM**: `SnowStudioGithubActionsDeployRole` reusing existing `token.actions.githubusercontent.com` OIDC provider

## Commands
```bash
cd infra
npm install
npm run build
npm run synth
# Deploy only after review & explicit confirmation:
npx cdk deploy SnowStudioWorkerPreview --profile snow
```
