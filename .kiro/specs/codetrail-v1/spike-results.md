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

## 1.1 Bedrock model comparison (2026-12-08, partial)

**Run:** `backend/spikes/bedrock-tool-eval.mjs`. One goal on the demo repository ("explain how an uploaded transactions CSV becomes a processed result"). Tools: `list_files`, `read_file`, `search_code`, `submit_draft`. The agent must submit 5 to 10 diagram nodes and their edges, each with evidence (file, line range, quote). Every quote is checked against the real file. Limits per run: 14 model calls, 120k input tokens, 8k output tokens. Temperature 0.

**Nova Pro (`us.amazon.nova-pro-v1:0`): 6 runs over three sessions**
- Used the tools correctly: no tool errors in any run, 5 to 14 model calls, 7.9k to 52k input tokens, 18 to 32 seconds.
- Cost per run: $0.011 to $0.046 at the listed price (`$0.0008` per 1k input, `$0.0032` per 1k output, from the AWS Price List API).
- Evidence quality when it submitted: 14 of 16 evidence items valid (87.5%). The invalid ones were quotes that were not in the cited lines.
- Draft quality was poor: one run hit the call limit with no draft, and the other five submitted 1 to 2 nodes, not the 5 to 10 asked for. Several edges pointed to node ids that were not in the draft (one run: 7 of 9 entries).
- Reading: Nova Pro finds and quotes real code reliably enough, but it does not build a complete, consistent graph with this prompt. Part of that may be my prompt and schema, so this is not a verdict on the model.

**Claude: not measured.** Claude Sonnet 5.5 returned "not available for this account". Sonnet 4.6 and Haiku 4.5 answered a 5-token probe once, then refused with "Model use case details have not been submitted for this account". The Anthropic use-case form in the Bedrock console must be submitted first. Then the same script reruns with a Claude model.

**Cost so far:** about $0.12 in total across all runs, from token counts. Claude prices are not in the AWS price list, so any Claude cost figure will be an estimate.

**Decision (user, 2026-12-08):** use Nova Pro (`us.amazon.nova-pro-v1:0`), the model available now, and change later. Keep the model id in one setting so it can change. Revisit after the Anthropic form is submitted: rerun this script with a Claude model and try a stricter prompt (ids first, then edges). Expect to validate every draft in code before showing it, as the requirements already say.

## 1.2 How Amplify counts compute for a request that waits on I/O

Not run yet.
