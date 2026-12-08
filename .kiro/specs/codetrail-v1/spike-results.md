# Week 1 spike results

Each entry says what was run, what was seen, and what was not tested.

## 1.3 Signing Data API calls to deployed backend branches (2026-12-08)

**Run:** `backend/spikes/sigv4-data-api.mjs` signs a read-only count of `repositories` with AWS SigV4 (`createClient` plus `awsCredentialsProvider`, which gives the `service_role` role) against each deployed backend. The signer was the `codenarrate` SSO identity (`AdministratorAccess`).

| Backend | `/health` | Signed read | Result |
|---|---|---|---|
| Preview, branch `utsav` (`utsav-go74--codetrail`) | 200 | HTTP 200, count 0 | works, first call 4.1 s |
| Production (`prod--codetrail`) | 200 | HTTP 200, count 0 | works, first call 3.1 s |

**Also confirmed:** the migration ran on both backends, because the `repositories` table exists on each.

**What a Lambda needs (from the Amplify skill docs, not yet tested with a Lambda):**
- The backend treats any principal in the backend's own AWS account with `amplifygen3:Connect` as `service_role`. No key is involved.
- The SDK signs for the region in `AWS_REGION`, which Lambda sets by default.
- The Lambda's execution role therefore needs `amplifygen3:Connect`, scoped to the backend it calls.
- The Express app on Amplify gets `amplifygen3:Connect` through its deployment session policy in the default `scoped` mode. Switching to `full` role permissions is not needed.

**Not tested:** a call from a real Lambda role. That is verified in task 3.1, when the worker role exists. The exact resource ARN for the `amplifygen3:Connect` statement is also still to be confirmed then.

**Design effect:** the first request after idle took 3 to 4 seconds. Data API limits are 3 seconds for anonymous and 8 seconds for signed-in requests, so the first read after a quiet period can time out. The UI needs a retry on its first load, and the worker should retry its first call.

## 1.1 Bedrock model comparison

Not run yet. Needs approval because it costs a few cents.

## 1.2 How Amplify counts compute for a request that waits on I/O

Not run yet.
