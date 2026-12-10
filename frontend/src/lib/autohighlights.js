// Suggests highlights from what the narrator said. When a node's name is spoken, the diagram
// should point at that node a moment earlier. It only reads the words and the diagram: no AI, no
// cost, and the creator accepts or edits every suggestion.

const STOP = new Set(["the", "a", "an", "of", "and", "or", "to", "for", "in", "on", "with", "by", "is", "it", "this", "that", "api", "service"]);
const LEAD_MS = 250; // point a moment before the word is said
const NEAR_MS = 2500; // the words of one name are said within this time
const SAME_NODE_MS = 3000; // a node mentioned again within this time is not suggested again

const normalize = (text) => String(text ?? "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
const stem = (word) => word.replace(/(ing|ed|es|s)$/, "");
const significant = (label) => normalize(label).filter((word) => !STOP.has(word) && word.length > 2);

/**
 * @param {{w: string, s: number, e: number}[]} words
 * @param {{key: string, label: string}[]} nodes
 * @param {{ startMs?: number, endMs?: number }} window only words inside are used
 * @returns {{ at_ms: number, nodes: string[], edges: string[], heard: string }[]} in time order
 */
export function suggestHighlights(words, nodes, window = {}) {
  const spoken = (words ?? [])
    .filter((word) => word.s >= (window.startMs ?? 0) && word.s < (window.endMs ?? Infinity))
    .map((word) => ({ ...word, token: stem(normalize(word.w).join("")) }))
    .filter((word) => word.token);
  const wanted = nodes.map((node) => ({ key: node.key, label: node.label, tokens: significant(node.label).map(stem) })).filter((node) => node.tokens.length > 0);
  // A single word only counts when no other node uses it, so "upload" does not point at two nodes.
  const owners = new Map();
  for (const node of wanted) for (const token of new Set(node.tokens)) owners.set(token, (owners.get(token) ?? 0) + 1);

  const found = [];
  for (const node of wanted) {
    const needed = new Set(node.tokens);
    spoken.forEach((word, index) => {
      if (!needed.has(word.token)) return;
      // All of the node's words within the next few spoken words: the whole name.
      const near = new Set([word.token]);
      for (let i = Math.max(0, index - 4); i < Math.min(spoken.length, index + 5); i += 1) if (needed.has(spoken[i].token) && Math.abs(spoken[i].s - word.s) < NEAR_MS) near.add(spoken[i].token);
      const whole = near.size === needed.size;
      const unique = owners.get(word.token) === 1;
      if (!whole && !unique) return;
      const first = whole ? Math.min(index, ...spoken.map((other, i) => (Math.abs(i - index) <= 4 && needed.has(other.token) && Math.abs(other.s - word.s) < NEAR_MS ? i : Infinity))) : index;
      found.push({ at_ms: Math.max(spoken[first].s - LEAD_MS, 0), node: node.key, heard: whole && needed.size > 1 ? node.label.toLowerCase() : word.w, whole });
    });
  }
  found.sort((a, b) => a.at_ms - b.at_ms);
  // One suggestion per node per burst, and one per moment.
  const lastFor = new Map();
  const out = [];
  for (const item of found) {
    const last = lastFor.get(item.node);
    if (last !== undefined && item.at_ms - last < SAME_NODE_MS) continue;
    lastFor.set(item.node, item.at_ms);
    const same = out.find((other) => Math.abs(other.at_ms - item.at_ms) < 400);
    if (same) {
      if (!same.nodes.includes(item.node)) same.nodes.push(item.node);
      continue;
    }
    out.push({ at_ms: Math.round(item.at_ms), nodes: [item.node], edges: [], heard: item.heard });
  }
  return out;
}
