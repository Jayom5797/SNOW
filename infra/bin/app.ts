import { App } from "aws-cdk-lib";
import { BudgetStack } from "../lib/budget-stack";
import { WorkerStack } from "../lib/worker-stack";

const app = new App();
const env = { account: "025066242516", region: "us-east-1" };
const alertEmail = "utsavsingh3529@gmail.com";

new BudgetStack(app, "CodeTrailBudget", { env, monthlyLimitUsd: 50, alertEmail, excludeServices: ["Kiro"] });

// Preview worker: writes to the backend that the `utsav` branch deploys.
new WorkerStack(app, "CodeTrailWorkerPreview", {
  env,
  environmentName: "preview",
  backendUrl: "https://utsav-go74--codetrail.backend.amplify.app",
  backendBranchArn: "arn:aws:amplifygen3:us-east-1:025066242516:app/codetrail/environment/preview/branch/utsav",
  alertEmail,
  disposable: true,
  allowedOrigins: ["https://preview-4jiy--codetrail.amplify.app"],
  siteUrl: "https://preview-4jiy--codetrail.amplify.app",
});

// Production worker: writes to the backend that `main` deploys. Its bucket and logs are
// kept when the stack is deleted, because they hold users' imported code.
new WorkerStack(app, "CodeTrailWorkerProduction", {
  env,
  environmentName: "production",
  backendUrl: "https://prod--codetrail.backend.amplify.app",
  backendBranchArn: "arn:aws:amplifygen3:us-east-1:025066242516:app/codetrail/environment/production/branch/production",
  alertEmail,
  disposable: false,
  allowedOrigins: ["https://codetrail.amplify.app"],
  siteUrl: "https://codetrail.amplify.app",
  terminationProtection: true,
});
