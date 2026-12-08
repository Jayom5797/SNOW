// The import_repo job: public GitHub repository -> files in storage, rows in the database.
import { insertInBatches, must } from "./data.js";
import { downloadTarball, parseRepositoryUrl, resolveRepository } from "./github.js";
import { classify } from "./languages.js";
import { UserError } from "./limits.js";
import { analyzePython } from "./analysis/python.js";
import { analyzeWithTags } from "./analysis/symbols.js";
import { snapshotFileKey } from "./storage.js";
import { readRepositoryFiles } from "./tarball.js";

export class JobCancelled extends Error {
  constructor() {
    super("The job was cancelled.");
    this.name = "JobCancelled";
  }
}

async function mapLimit(items, limit, work) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next;
        next += 1;
        await work(items[index], index);
      }
    }),
  );
}

/**
 * @param {object} args
 * @param {object} args.client Data API client (service_role)
 * @param {{put: Function}} args.storage
 * @param {{id: string, owner_id: string, input: {url?: string}}} args.job
 * @param {(percent: number, message: string) => Promise<void>} args.report
 */
export async function importRepository({ client, storage, job, report, fetchImpl }) {
  const parsed = parseRepositoryUrl(job.input?.url);
  if (!parsed) throw new UserError("That isn't a GitHub repository address. Use https://github.com/owner/name.");
  const ownerId = job.owner_id;

  await report(5, "Looking up the repository on GitHub");
  const { defaultBranch, commitSha } = await resolveRepository(parsed, { fetchImpl });

  const repository = must(
    await client
      .from("repositories")
      .upsert({ owner_id: ownerId, github_owner: parsed.owner, github_name: parsed.name, default_branch: defaultBranch }, { onConflict: "owner_id,github_owner,github_name" })
      .select("id")
      .single(),
    "save repository",
  );

  // The same commit is only imported once per repository.
  const existing = must(
    await client.from("snapshots").select("id,status,file_count").eq("repository_id", repository.id).eq("commit_sha", commitSha).maybeSingle(),
    "look up snapshot",
  );
  if (existing?.status === "ready") {
    await report(100, "This commit was already imported");
    return { repository_id: repository.id, snapshot_id: existing.id, commit_sha: commitSha, files: existing.file_count, reused: true };
  }
  if (existing) must(await client.from("snapshots").delete().eq("id", existing.id), "clear unfinished snapshot");

  const snapshot = must(
    await client.from("snapshots").insert({ repository_id: repository.id, owner_id: ownerId, commit_sha: commitSha, status: "importing" }).select("id").single(),
    "create snapshot",
  );

  try {
    await report(10, "Downloading the code");
    const source = await downloadTarball({ ...parsed, commitSha }, { fetchImpl });
    const { files, images, skipped, skippedCounts } = await readRepositoryFiles(source);
    if (!files.length && !images.length) throw new UserError("That repository has no text files or images to import.");

    const total = files.length + images.length;
    await report(30, `Saving ${total.toLocaleString("en-US")} files`);
    let saved = 0;
    const uploads = [
      ...files.map((file) => ({ path: file.path, body: file.buffer, contentType: "text/plain; charset=utf-8" })),
      ...images.map((image) => ({ path: image.path, body: image.buffer, contentType: image.mime })),
    ];
    await mapLimit(uploads, 16, async (upload) => {
      await storage.put(snapshotFileKey(snapshot.id, upload.path), upload.body, upload.contentType);
      saved += 1;
      if (saved % 200 === 0) await report(30 + Math.round((saved / total) * 25), `Saved ${saved.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} files`);
    });

    await report(58, "Recording the file list");
    const fileRows = files.map((file) => {
      const { language, supportLevel } = classify(file.path);
      return { snapshot_id: snapshot.id, owner_id: ownerId, path: file.path, language, support_level: supportLevel, size_bytes: file.buffer.length, line_count: file.lineCount };
    });
    // An image is a file with the language "image": no lines, no symbols, shown as a picture.
    for (const image of images) {
      fileRows.push({ snapshot_id: snapshot.id, owner_id: ownerId, path: image.path, language: "image", support_level: "file", size_bytes: image.buffer.length, line_count: 0 });
    }
    const insertedFiles = await insertInBatches(client, "snapshot_files", fileRows, { size: 300, select: "id,path" });
    const fileIdByPath = new Map(insertedFiles.map((row) => [row.path, row.id]));

    await report(65, "Reading the code");
    const classified = files.map((file) => ({ file, ...classify(file.path) }));
    const pythonFiles = classified.filter((entry) => entry.supportLevel === "deep" && entry.language === "python");
    const taggedFiles = classified.filter((entry) => entry.supportLevel === "symbols");
    const python = await analyzePython(pythonFiles.map(({ file }) => ({ path: file.path, text: file.text })));
    const tagged = await analyzeWithTags(taggedFiles.map(({ file, grammar }) => ({ path: file.path, text: file.text, grammar })));
    const symbols = [...python.symbols, ...tagged.symbols];
    const edges = [...python.edges, ...tagged.edges];

    await report(80, `Saving ${symbols.length.toLocaleString("en-US")} symbols`);
    // Parents are saved before children so each child can name its parent's id.
    const depthOf = new Map();
    for (const symbol of symbols) depthOf.set(symbol.key, symbol.parentKey ? (depthOf.get(symbol.parentKey) ?? 0) + 1 : 0);
    const idByKey = new Map();
    const maxDepth = Math.max(0, ...depthOf.values());
    for (let depth = 0; depth <= maxDepth; depth += 1) {
      const level = symbols.filter((symbol) => depthOf.get(symbol.key) === depth);
      const rows = level.map((symbol) => ({
        snapshot_id: snapshot.id,
        file_id: fileIdByPath.get(symbol.filePath),
        owner_id: ownerId,
        parent_id: symbol.parentKey ? idByKey.get(symbol.parentKey) : null,
        name: symbol.name.slice(0, 512),
        qualified_name: symbol.qualifiedName.slice(0, 2048),
        kind: symbol.kind,
        start_line: symbol.startLine,
        end_line: Math.max(symbol.endLine, symbol.startLine),
      }));
      const inserted = await insertInBatches(client, "symbols", rows, { size: 500, select: "id,file_id,qualified_name,start_line" });
      const idByIdentity = new Map(inserted.map((row) => [`${row.file_id}|${row.qualified_name}|${row.start_line}`, row.id]));
      for (const symbol of level) {
        const id = idByIdentity.get(`${fileIdByPath.get(symbol.filePath)}|${symbol.qualifiedName.slice(0, 2048)}|${symbol.startLine}`);
        if (id) idByKey.set(symbol.key, id);
      }
    }

    await report(92, `Saving ${edges.length.toLocaleString("en-US")} links`);
    const edgeRows = edges
      .filter((edge) => idByKey.has(edge.fromKey) && idByKey.has(edge.toKey))
      .map((edge) => ({ snapshot_id: snapshot.id, owner_id: ownerId, from_symbol_id: idByKey.get(edge.fromKey), to_symbol_id: idByKey.get(edge.toKey), kind: edge.kind, confidence: edge.confidence, line: edge.line }));
    await insertInBatches(client, "symbol_edges", edgeRows, { size: 1000 });

    const totalBytes = [...files, ...images].reduce((sum, file) => sum + file.buffer.length, 0);
    must(
      await client
        .from("snapshots")
        .update({ status: "ready", file_count: files.length + images.length, total_bytes: totalBytes, skipped, completed_at: new Date().toISOString() })
        .eq("id", snapshot.id),
      "finish snapshot",
    );
    return {
      repository_id: repository.id,
      snapshot_id: snapshot.id,
      commit_sha: commitSha,
      default_branch: defaultBranch,
      files: files.length,
      images: images.length,
      skipped: Object.values(skippedCounts).reduce((sum, n) => sum + n, 0),
      symbols: symbols.length,
      links: edgeRows.length,
    };
  } catch (error) {
    // Keep the snapshot row so the failure is visible, and drop what was half-written.
    await client
      .from("snapshots")
      .update({ status: "failed", error: String(error?.message ?? error).slice(0, 300) })
      .eq("id", snapshot.id);
    throw error;
  }
}
