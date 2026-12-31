import * as cdk from 'aws-cdk-lib';
import { SnowStudioWorkerStack } from '../lib/snow-studio-worker-stack';

const app = new cdk.App();

const account = process.env.CDK_DEFAULT_ACCOUNT || '025066242516';
const region = process.env.CDK_DEFAULT_REGION || 'us-east-1';
const bucketName =
  process.env.SNOW_STUDIO_BUCKET || 'snow-studio-storage-025066242516-us-east-1';
const alertEmail = process.env.SNOW_ALERT_EMAIL || undefined;
const githubRepo = process.env.SNOW_GITHUB_REPO || 'Utsav-Singh-35/snow-studio';

// Completely separate stack names from existing SnowWorkerPreview / SnowWorkerProduction
new SnowStudioWorkerStack(app, 'SnowStudioWorkerPreview', {
  env: { account, region },
  stage: 'preview',
  bucketName,
  alertEmail,
  githubRepo,
  createGithubDeployRole: true,
  description:
    'Snow Studio preview worker stack (S3, Lambda Worker, ECR Exporter, Isolated-VPC SceneChecker, EventBridge cleanup, CloudWatch/SNS, GitHub OIDC). No Bedrock.',
});

new SnowStudioWorkerStack(app, 'SnowStudioWorkerProduction', {
  env: { account, region },
  stage: 'production',
  bucketName,
  alertEmail,
  githubRepo,
  createGithubDeployRole: false,
  description:
    'Snow Studio production worker stack (S3, Lambda Worker, ECR Exporter, Isolated-VPC SceneChecker, EventBridge cleanup, CloudWatch/SNS). No Bedrock.',
});
