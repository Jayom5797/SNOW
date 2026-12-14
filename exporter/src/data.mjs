// The exporter's Data API client. It signs requests with the environment's AWS identity, which the backend treats as service_role, so
// row-level security does not apply: every write names the job it belongs to and reads the owner from the job row, never from input.
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";

const isLoopback = (url) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url);

export function createDataClient(backendUrl = process.env.BACKEND_URL) {
  if (!backendUrl) throw new Error("BACKEND_URL is not set.");
  // The local stack only checks that a request is signed, so placeholder credentials do.
  const awsCredentialsProvider = isLoopback(backendUrl) ? async () => ({ accessKeyId: "local", secretAccessKey: "local" }) : fromNodeProviderChain();
  return createClient(backendUrl, undefined, { awsCredentialsProvider });
}

/** Throws a readable error when a Data API call failed. */
export function must(result, what) {
  if (result.error) throw new Error(`${what}: ${result.error.message ?? result.error.code ?? "request failed"}`);
  return result.data;
}