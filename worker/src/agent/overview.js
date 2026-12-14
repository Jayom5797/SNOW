// A short map of the repository, given to the agent in its first message so it does not have to find its way by reading files one slice at a
// time. A model with a weaker sense of where to look (the Amazon Nova models) otherwise spends its whole allowance reading one big file
// and never proposes anything. It is built here from the import's own tables and the README, not by the model, and it is sent as quoted
// data like any other repository text.
import { must } from "../data.js";
const CODE_SKIP = new Set(["markdown", "text", "image", "json", "yaml", "toml", "html", "css", "svg"]);
export const OVERVIEW_LIMITS = { folders: 14, readmeLines: 60, lineWidth: 160, bigFiles: 10, symbolsPerFile: 8, maxChars: 6000 };
const clip = (text, length) => (text.length > length ? `${text.slice(0, length - 1)}…` : text);
const folderOf = (path) => {
  const parts = path.split("/");
  return parts.length <= 1 ? "(top level)" : parts.slice(0, Math.min(2, parts.length - 1)).join("/");
};
/**
 * @returns {Promise<string>} plain text, or "" when nothing useful could be built (the run then goes on without it).
 */
export async function buildOverview({ client, storage, snapshotId, repositoryName }) {
  try {
    const rows = must(await client.from("snapshot_files").select("id,path,language,line_count").eq("snapshot_id", snapshotId).order("path").limit(5000), "overview files");
    if (rows.length === 0) return "";
    const out = [`Repository ${repositoryName}: ${rows.length} files.`];
    // Where the code is: files and lines by folder, biggest first.
    const folders = new Map();
    for (const row of rows) {
      if (row.language === "image") continue;
      const key = folderOf(row.path);
      const entry = folders.get(key) ?? { files: 0, lines: 0 };
      entry.files += 1;
      entry.lines += row.line_count ?? 0;
      folders.set(key, entry);
    }
    const ranked = [...folders.entries()].sort((a, b) => b[1].lines - a[1].lines).slice(0, OVERVIEW_LIMITS.folders);
    out.push("", "Folders, by size:", ...ranked.map(([name, entry]) => `  ${name}: ${entry.files} files, ${entry.lines} lines`));
    // What the author says it is.
    const readme = rows.find((row) => /^readme(\.[a-z]+)?$/i.test(row.path));
    if (readme) {
      try {
        const text = (await storage.get(`snapshots/${snapshotId}/${readme.path}`)).toString("utf8");
        const head = text.split(/\r?\n/).filter((line) => line.trim()).slice(0, OVERVIEW_LIMITS.readmeLines).map((line) => clip(line, OVERVIEW_LIMITS.lineWidth));
        out.push("", `Start of ${readme.path}:`, ...head.map((line) => `  ${line}`));
      } catch {
        // No README text is not a reason to stop.
      }
    }
    // The biggest code files and what is defined in them: the places a tour is most likely to be about.
    const big = rows
      .filter((row) => !CODE_SKIP.has(row.language) && (row.line_count ?? 0) > 0)
      .sort((a, b) => (b.line_count ?? 0) - (a.line_count ?? 0))
      .slice(0, OVERVIEW_LIMITS.bigFiles);
    if (big.length > 0) {
      const symbols = must(await client.from("symbols").select("file_id,name,kind,start_line,end_line").eq("snapshot_id", snapshotId).in("file_id", big.map((row) => row.id)).limit(1500), "overview symbols");
      out.push("", "Biggest code files, with the largest things defined in each (name, kind, first line):");
      for (const file of big) {
        const mine = symbols
          .filter((symbol) => symbol.file_id === file.id && symbol.kind !== "module")
          .sort((a, b) => (b.end_line - b.start_line) - (a.end_line - a.start_line))
          .slice(0, OVERVIEW_LIMITS.symbolsPerFile)
          .sort((a, b) => a.start_line - b.start_line);
        out.push(`  ${file.path} (${file.line_count} lines)${mine.length ? `: ${mine.map((symbol) => `${symbol.name} (${symbol.kind}, ${symbol.start_line})`).join(", ")}` : ""}`);
      }
    }
    // Said last and plainly: a model that copies a line of this map as a "quote" has not looked at any code.
    const note = "This map is not code. To cite code, read it with read_file_range and quote ONE line you saw there.";
    return `${clip(out.join("\n"), OVERVIEW_LIMITS.maxChars - note.length - 2)}\n\n${note}`;
  } catch (error) {
    console.warn(JSON.stringify({ message: "Could not build the repository overview", error: String(error?.message ?? error).slice(0, 200) }));
    return "";
  }
}
