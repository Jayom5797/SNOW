// The worker's Data API client. It signs requests with the environment's AWS identity,
// which the backend treats as service_role: row-level security does not apply, so every
// write sets owner_id itself from the job row, never from job input.
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";

const isLoopback = (url) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url);

export function createDataClient(backendUrl = process.env.BACKEND_URL) {
  if (!backendUrl) throw new Error("BACKEND_URL is not set.");
  // The local stack only checks that a request is signed, so placeholder credentials do.
  const awsCredentialsProvider = isLoopback(backendUrl)
    ? async () => ({ accessKeyId: "local", secretAccessKey: "local" })
    : fromNodeProviderChain();
  return createClient(backendUrl, undefined, { awsCredentialsProvider });
}

/** Throws a readable error when a Data API call failed. */
export function must(result, what) {
  if (result.error) throw new Error(`${what}: ${result.error.message ?? result.error.code ?? "request failed"}`);
  return result.data;
}

/** Inserts rows in batches and returns every returned row. */
export async function insertInBatches(client, table, rows, { size, select } = {}) {
  const returned = [];
  for (let start = 0; start < rows.length; start += size) {
    const batch = rows.slice(start, start + size);
    const query = client.from(table).insert(batch);
    const data = must(await (select ? query.select(select) : query), `insert into ${table}`);
    if (select) returned.push(...data);
  }
  return returned;
}
