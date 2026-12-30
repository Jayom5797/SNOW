# Deploying the worker stacks without Docker on your PC

The exporter and the scene checker are container-image Lambdas, so `cdk deploy` needs a container engine. GitHub's runners have one, so the
workflow `.github/workflows/deploy-workers.yml` deploys from there. GitHub proves who it is to AWS with a short-lived OIDC token; no AWS key is
stored in GitHub.

## One-time setup

1. Deploy the `SnowCi` stack once (needs only AWS access, no Docker):
   `cd infra; $env:AWS_PROFILE='snow'; npx cdk deploy SnowCi`
   It creates the GitHub OIDC provider, the role `SnowGithubDeploy` (only workflows of `Utsav-Singh-35/SNOW` on `utsav` or `main` can assume it, and it can
   do nothing except assume the CDK bootstrap roles and read the inputs bucket) and a private inputs bucket. The outputs are `RoleArn` and `InputsBucket`.
2. Upload the skill packs (they are not in git: `resources/` is ignored). From the repository root:
   `tar -czf skills.tgz resources/SNOW-Skills resources/Snow-Styles`
   `aws s3 cp skills.tgz s3://<InputsBucket>/skills.tgz --profile snow`
   Upload again whenever the packs change. Without them a deployed worker has no skills at all, so the workflow stops if they are missing.
3. In GitHub: Settings > Secrets and variables > Actions > Variables, add `AWS_DEPLOY_ROLE_ARN` (the RoleArn) and `SNOW_INPUTS_BUCKET` (the InputsBucket).

## Each deploy

Nothing to click. A push to utsav that changes worker, exporter, video, shared or infra code deploys PREVIEW; a merge to main that changes them deploys PRODUCTION. Both run the unit tests first. About 5 to 15 minutes. Watch it in GitHub > Actions. By hand: Actions > Deploy workers > Run workflow. After a deploy, run the end-to-end test as usual (ackend/test/import.preview.js).

## Status

First run 2026-12-30: the first attempt failed with "Not authorized to perform sts:AssumeRoleWithWebIdentity" because GitHub puts the numeric owner and repository ids in the token's subject (epo:Utsav-Singh-35@176262007/SNOW@1486949219:ref:refs/heads/utsav); the role now trusts that form (and the plain name). The second run (a push that edited the workflow) signed in, built the images on GitHub's runner, and updated SnowWorkerPreview to UPDATE_COMPLETE. The deployed worker package still has its skill packs (406 files under skills/). Production has not been deployed this way yet.
