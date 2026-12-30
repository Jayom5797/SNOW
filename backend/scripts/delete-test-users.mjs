// Deletes the temporary accounts that the real-run test scripts keep (create-<number>@example.com and describe-<number>@example.com), with their data.
//
//   AWS_PROFILE=snow node backend/scripts/delete-test-users.mjs <backend url> [--yes]
//
// Without --yes it only lists them. Only addresses of exactly those two shapes are ever touched: a real person cannot sign up with an
// example.com address on a deployed backend, so nothing else can match.
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromIni } from "@aws-sdk/credential-providers";

const [backendUrl, flag] = process.argv.slice(2);
if (!backendUrl?.startsWith("https://")) throw new Error("Usage: node backend/scripts/delete-test-users.mjs <backend url> [--yes]");
process.env.AWS_REGION ??= "us-east-1";
const SHAPE = /^(?:create|describe)-\d{6,}@example\.com$/;
const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, awsCredentialsProvider: fromIni({ profile: process.env.AWS_PROFILE ?? "snow" }) });
const found = [];
for (let offset = 0; offset < 5000; offset += 100) {
  const page = await admin.listUsers({ query: { limit: 100, offset } });
  if (page?.error) throw new Error(`Could not list the accounts: ${String(page.error.message ?? page.error).slice(0, 200)}`);
  const users = page?.data?.users ?? page?.users ?? [];
  found.push(...users);
  if (users.length < 100) break;
}
const targets = found.filter((user) => SHAPE.test(String(user.email ?? "")));
console.log(`${found.length} accounts in all, ${targets.length} are test accounts.`);
if (flag !== "--yes") {
  for (const user of targets.slice(0, 10)) console.log(`  ${user.email}`);
  console.log("Nothing deleted. Run again with --yes to delete them.");
  process.exit(0);
}
let deleted = 0;
for (const user of targets) {
  const result = await admin.deleteUser({ userId: user.id }).catch((error) => ({ error }));
  if (result?.error) console.log(`  could not delete ${user.email}: ${String(result.error?.message ?? result.error).slice(0, 120)}`);
  else deleted += 1;
}
console.log(`Deleted ${deleted} of ${targets.length}.`);