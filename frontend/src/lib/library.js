// The Library: everything a person has made, in one place, grouped by the repository it comes from. It is worked out from rows they
// already own (tours, diagrams, pictures and recordings); nothing is stored for it. A "folder" is a repository, and each folder holds
// four kinds of item. Every number the page shows is a count of real rows.
import { withReturn } from "./nav.js";

export const TYPES = ["tour", "diagram", "picture", "recording"];
export const TYPE_LABELS = { tour: "Tours", diagram: "Diagrams", picture: "Pictures", recording: "Recordings" };
export const TYPE_SINGULAR = { tour: "Tour", diagram: "Diagram", picture: "Picture", recording: "Recording" };

const first = (value) => (Array.isArray(value) ? (value[0] ?? null) : (value ?? null));
const repositoryName = (repository) => (repository ? `${repository.github_owner}/${repository.github_name}` : null);
const plural = (count, word) => `${count} ${count === 1 ? word : /(x|ch|sh|s)$/.test(word) ? `${word}es` : `${word}s`}`;

/** m:ss from milliseconds. */
export function duration(ms) {
  const total = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
/** "340 KB" or "1.2 MB". */
export function fileSize(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

/** The scenes of a tour draft, and how many of them have a recording. */
function sceneFacts(content) {
  const scenes = content?.scenes ?? [];
  return { total: scenes.length, recorded: scenes.filter((scene) => Boolean(scene.recording)).length };
}

/**
 * Turns the owner's rows into one list of items. `here` is the page the links are opened from, so a "Back" button returns to it.
 * @param {{repositories: object[], tours: object[], diagrams: object[], media: object[]}} rows
 */
export function buildItems({ repositories = [], tours = [], diagrams = [], media = [] }, here = "/library") {
  const repositoryById = new Map(repositories.map((repository) => [repository.id, repository]));
  const items = [];
  for (const tour of tours) {
    const facts = sceneFacts(first(tour.draft)?.content);
    const repository = repositoryById.get(tour.repository_id) ?? null;
    const tags = [tour.visibility === "public" ? "Public" : tour.visibility === "unlisted" ? "Unlisted" : "Private"];
    if (facts.recorded > 0) tags.push("Has narration");
    items.push({
      id: tour.id,
      type: "tour",
      name: tour.title,
      repositoryId: tour.repository_id,
      repository: repositoryName(repository),
      updatedAt: tour.updated_at,
      detail: `${plural(facts.total, "scene")}, ${facts.recorded} with narration`,
      tags,
      href: withReturn(`/tours/${tour.id}`, here),
    });
  }
  for (const diagram of diagrams) {
    const nodes = diagram.content?.nodes ?? [];
    const edges = diagram.content?.edges ?? [];
    const linked = nodes.some((node) => (node.references ?? []).length > 0);
    const tags = [];
    if (nodes.length === 0) tags.push("Empty");
    else tags.push(linked ? "Linked to code" : "No code linked");
    items.push({
      id: diagram.id,
      type: "diagram",
      name: diagram.name,
      repositoryId: diagram.repository_id,
      repository: repositoryName(first(diagram.repository) ?? repositoryById.get(diagram.repository_id)),
      updatedAt: diagram.updated_at,
      detail: `${plural(nodes.length, "box")}, ${plural(edges.length, "connection")}`,
      tags,
      href: withReturn(`/diagrams/${diagram.id}`, here),
    });
  }
  for (const row of media) {
    if (row.status && row.status !== "ready") continue;
    const tour = first(row.tour);
    const repositoryId = tour?.repository_id ?? null;
    const repository = repositoryById.get(repositoryId) ?? null;
    const isPicture = row.kind === "image";
    const inTour = tour?.title ? ` in ${tour.title}` : "";
    items.push({
      id: row.id,
      type: isPicture ? "picture" : "recording",
      name: isPicture ? `Picture${inTour}` : `${row.kind === "video" ? "Video" : "Voice"} of ${row.scene_key}${inTour}`,
      repositoryId,
      repository: repositoryName(repository),
      updatedAt: row.created_at,
      detail: isPicture ? fileSize(row.size_bytes) : `${duration(row.duration_ms)}, ${fileSize(row.size_bytes)}`,
      tags: isPicture ? ["Picture"] : [row.kind === "video" ? "With camera" : "Voice only"],
      href: row.tour_id ? withReturn(`/tours/${row.tour_id}`, here) : null,
    });
  }
  return items;
}

/** Counts per type for a list of items, plus the total. */
export function countByType(items) {
  const counts = Object.fromEntries(TYPES.map((type) => [type, 0]));
  for (const item of items) counts[item.type] += 1;
  return { ...counts, total: items.length };
}

/** The repositories as folders, each with its item counts. Folders with nothing in them are still listed, they are the person's own. */
export function buildFolders(repositories, items) {
  return repositories
    .map((repository) => ({
      id: repository.id,
      name: repositoryName(repository),
      counts: countByType(items.filter((item) => item.repositoryId === repository.id)),
    }))
    .sort((a, b) => b.counts.total - a.counts.total || a.name.localeCompare(b.name));
}

/** Every tag in use with how many items carry it, most used first. */
export function buildTags(items) {
  const found = new Map();
  for (const item of items) for (const tag of new Set(item.tags)) found.set(tag, (found.get(tag) ?? 0) + 1);
  return [...found].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/**
 * The items that match a scope. `repositoryId` and `type` and `tag` narrow it down; `query` matches the name, the repository and the
 * tags without regard to case.
 */
export function filterItems(items, { repositoryId = null, type = null, tag = null, query = "" } = {}) {
  const needle = String(query ?? "").trim().toLowerCase();
  return items.filter((item) => {
    if (repositoryId && item.repositoryId !== repositoryId) return false;
    if (type && item.type !== type) return false;
    if (tag && !item.tags.includes(tag)) return false;
    if (needle && ![item.name, item.repository ?? "", ...item.tags].some((text) => text.toLowerCase().includes(needle))) return false;
    return true;
  });
}

/** Newest first. */
export function recent(items, limit = 12) {
  return [...items].sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? ""))).slice(0, limit);
}

/** "5 minutes ago", "3 days ago" or a date, from an ISO time. `now` is a Date, for tests. */
export function ago(value, now = new Date()) {
  if (value === null || value === undefined || value === "") return "Unknown";
  const time = new Date(value);
  if (Number.isNaN(time.getTime())) return "Unknown";
  const seconds = Math.max(0, Math.round((now.getTime() - time.getTime()) / 1000));
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return plural(Math.floor(seconds / 60), "minute") + " ago";
  if (seconds < 86400) return plural(Math.floor(seconds / 3600), "hour") + " ago";
  if (seconds < 86400 * 30) return plural(Math.floor(seconds / 86400), "day") + " ago";
  return time.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** The scope in the address bar: ?repo=...&type=...&tag=...&q=... Values that are not valid are dropped. */
export function readScope(search, folders = []) {
  const params = new URLSearchParams(search ?? "");
  const repo = params.get("repo");
  const type = params.get("type");
  return {
    repositoryId: repo && folders.some((folder) => folder.id === repo) ? repo : null,
    type: TYPES.includes(type) ? type : null,
    tag: params.get("tag")?.slice(0, 40) || null,
    query: (params.get("q") ?? "").slice(0, 80),
    view: params.get("view") === "tags" ? "tags" : "folders",
  };
}
/** The address-bar text for a scope (without the leading "?"). Empty values are left out. */
export function writeScope({ repositoryId, type, tag, query, view }) {
  const params = new URLSearchParams();
  if (repositoryId) params.set("repo", repositoryId);
  if (type) params.set("type", type);
  if (tag) params.set("tag", tag);
  if (query) params.set("q", query);
  if (view === "tags") params.set("view", "tags");
  return params.toString();
}
