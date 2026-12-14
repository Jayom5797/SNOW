import { App } from "aws-cdk-lib";
import { BudgetStack } from "../lib/budget-stack";
import { WorkerStack } from "../lib/worker-stack";

const app = new App();
const env = { account: "025066242516", region: "us-east-1" };
const alertEmail = "utsavsingh3529@gmail.com";

new BudgetStack(app, "SnowBudget", { env, monthlyLimitUsd: 50, alertEmail, excludeServices: ["Kiro"] });

// Preview worker: writes to the backend that the `utsav` branch deploys.
new WorkerStack(app, "SnowWorkerPreview", {
  env,
  environmentName: "preview",
  backendUrl: "https://utsav-3vam--snow.backend.amplify.app",
  backendBranchArn: "arn:aws:amplifygen3:us-east-1:025066242516:app/snow/environment/preview/branch/utsav",
  alertEmail,
  disposable: true,
  allowedOrigins: ["https://preview-z73y--snow.amplify.app"],
  siteUrl: "https://preview-z73y--snow.amplify.app",
});

// Production worker: writes to the backend that `main` deploys. Its bucket and logs are
// kept when the stack is deleted, because they hold users' imported code.
new WorkerStack(app, "SnowWorkerProduction", {
  env,
  environmentName: "production",
  backendUrl: "https://snow.backend.amplify.app",
  backendBranchArn: "arn:aws:amplifygen3:us-east-1:025066242516:app/snow/environment/production/branch/production",
  alertEmail,
  disposable: false,
  allowedOrigins: ["https://snow.amplify.app"],
  siteUrl: "https://snow.amplify.app",
  terminationProtection: true,
});
