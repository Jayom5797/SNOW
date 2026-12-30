// The delete_account job: removes everything a person owns, then their sign-in account.
//
//   1. The stored files: recordings and pictures, imported code, published link videos, exported videos.
//   2. The rows: repositories (their snapshots, files and symbols go with them), tours (drafts, published versions, notes, counts), diagrams,
//      recordings, agent runs and every other job. The row of this job stays until the very end so the page can follow it.
//   3. The sign-in account itself.
// Every step can be repeated, so a run that stopped halfway is finished by running the job again. Nothing outside the owner's own rows and
// their own file prefixes is ever touched: every query names the owner, and a prefix always ends in an id that came from the owner's rows.
import { DeleteObjectsCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { must } from "./data.js";

const MAX_PAGES = 400;
/** Deletes every object under a prefix. Returns how many went. */
export async function deletePrefix(s3, bucket, prefix) {
  if (!prefix || !prefix.endsWith("/") || prefix.length < 12) throw new Error(`Refusing to delete the prefix "${prefix}"`);
  let removed = 0;
  let token;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const listed = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token, MaxKeys: 1000 }));
    const keys = (listed.Contents ?? []).map((item) => item.Key);
    if (keys.length) {
      const answer = await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true } }));
      if ((answer.Errors ?? []).length) throw new Error(`Could not delete ${answer.Errors.length} stored files under ${prefix}`);
      removed += keys.length;
    }
    if (!listed.IsTruncated) break;
    token = listed.NextContinuationToken;
  }
  return removed;
}

/** Deletes the files named by exact keys (a key must be under one of the allowed prefixes). */
async function deleteKeys(s3, bucket, keys, allowed) {
  const safe = keys.filter((key) => typeof key === "string" && allowed.some((prefix) => key.startsWith(prefix)));
  for (let i = 0; i < safe.length; i += 500) {
    const answer = await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: safe.slice(i, i + 500).map((Key) => ({ Key })), Quiet: true } }));
    if ((answer.Errors ?? []).length) throw new Error("Could not delete some exported videos");
  }
  return safe.length;
}

/**
 * @param {object} options
 * @param {object} options.client data client (service role)
 * @param {{id: string, owner_id: string}} options.job
 * @param {(percent: number, message: string) => Promise<void>} options.report
 * @param {{s3: object, bucket: string, admin: {deleteUser: (arg: {userId: string}) => Promise<{error?: object}>}}} options.account
 */
export async function deleteAccount({ client, job, report, account }) {
  if (!account?.s3 || !account.bucket || !account.admin) throw new Error("Deleting an account is not configured here.");
  const owner = String(job.owner_id ?? "");
  if (!owner) throw new Error("The job has no owner.");
  const { s3, bucket, admin } = account;
  await report(5, "Finding what you own");
  const snapshots = must(await client.from("snapshots").select("id").eq("owner_id", owner).limit(5000), "list snapshots");
  const tours = must(await client.from("tours").select("slug").eq("owner_id", owner).limit(5000), "list tours");
  const exportJobs = must(await client.from("jobs").select("result").eq("owner_id", owner).eq("type", "export_video").limit(5000), "list exports");
  await report(15, "Deleting your files");
  let files = await deletePrefix(s3, bucket, `recordings/${owner}/`);
  for (const snapshot of snapshots) files += await deletePrefix(s3, bucket, `snapshots/${snapshot.id}/`);
  for (const tour of tours) if (typeof tour.slug === "string" && tour.slug.length >= 8) files += await deletePrefix(s3, bucket, `published/${tour.slug}/`);
  files += await deleteKeys(s3, bucket, exportJobs.map((row) => row.result?.key), ["exports/"]);
  await report(55, "Deleting your tours and repositories");
  // Children first where a row does not cascade; the tables below cascade the rest (snapshots, files, symbols, drafts, versions, notes, counts).
  for (const table of ["tours", "diagrams", "recordings", "agent_runs", "repositories"]) {
    must(await client.from(table).delete().eq("owner_id", owner), `delete ${table}`);
  }
  must(await client.from("jobs").delete().eq("owner_id", owner).neq("id", job.id), "delete jobs");
  await report(85, "Deleting your sign-in account");
  const removed = await admin.deleteUser({ userId: owner });
  if (removed?.error) throw new Error(`The sign-in account could not be deleted: ${String(removed.error.message ?? removed.error).slice(0, 200)}`);
  await report(100, "Done");
  return { deleted: true, files };
}