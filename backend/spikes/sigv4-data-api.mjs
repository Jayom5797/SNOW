// Spike 1.3: can an AWS identity sign Data API calls to a deployed backend branch?
// Read-only: it counts rows in `repositories` as service_role. It never writes.
// Usage: node spikes/sigv4-data-api.mjs <backend-url> [profile]
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { fromIni } from "@aws-sdk/credential-providers";

const [url, profile = "codenarrate"] = process.argv.slice(2);
if (!url?.startsWith("https://")) throw new Error("Pass a deployed backend URL.");
process.env.AWS_REGION ??= "us-east-1";

const client = createClient(url, undefined, {
  awsCredentialsProvider: fromIni({ profile }),
});

const health = await fetch(`${url}/health`);
console.log("health", health.status);

const started = Date.now();
const { count, error, status } = await client
  .from("repositories")
  .select("id", { count: "exact", head: true });
console.log(JSON.stringify({ url, status, count, error: error?.message ?? null, ms: Date.now() - started }));
