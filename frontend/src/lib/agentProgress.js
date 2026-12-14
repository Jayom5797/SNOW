// Turns what an agent run has done so far into words a creator can read, and picks the orb's motion.
// The worker's tools are list_files, read_file_range, search_symbols, get_symbol_links and the two proposal tools.

function parse(input) {
  try {
    return JSON.parse(input ?? "{}") ?? {};
  } catch {
    return {};
  }
}

/** One step as a short sentence, or null for a step that says nothing useful to a person. */
export function describeStep(step) {
  if (step.kind !== "tool") return null;
  const input = parse(step.input);
  // A refused proposal is the checks sending the plan back, which is normal and expected. Any other failed step is a read that did not work.
  const failed = step.is_error ? (String(step.tool ?? "").startsWith("propose_") ? " (the checks sent it back, so it is fixing it)" : " (did not work, trying another way)") : "";
  switch (step.tool) {
    case "list_files":
      return `Looked through the files${input.prefix ? ` in ${input.prefix}` : ""}${failed}`;
    case "read_file_range":
      return `Read ${input.path ?? "a file"}${input.start_line ? `, lines ${input.start_line} to ${input.end_line ?? input.start_line}` : ""}${failed}`;
    case "search_symbols":
      return `Searched for ${input.query ? `"${String(input.query).slice(0, 40)}"` : "a name"} in the code${failed}`;
    case "get_symbol_links":
      return `Followed what ${input.qualified_name ?? "a function"} calls${failed}`;
    case "propose_diagram":
      return `Drew a diagram${failed}`;
    case "propose_storyboard":
      return `Wrote the scenes${failed}`;
    default:
      return `Used ${step.tool}${failed}`;
  }
}

/** The last few things done, newest last. */
export function recentActivity(steps, count = 4) {
  return steps
    .map((step) => ({ id: step.id, text: describeStep(step), failed: Boolean(step.is_error) }))
    .filter((item) => item.text)
    .slice(-count);
}

/** Which motion the orb shows and what the heading says, from the last tool the agent used. */
export function phaseOf(steps) {
  const tools = steps.filter((step) => step.kind === "tool");
  const last = tools[tools.length - 1]?.tool ?? null;
  if (!last) return { orb: "connecting", heading: "Getting started" };
  if (last.startsWith("propose_")) return { orb: "composing", heading: "Writing it up" };
  if (last === "list_files" || last === "search_symbols") return { orb: "searching", heading: "Looking through the code" };
  if (last === "get_symbol_links") return { orb: "weaving", heading: "Following how the parts connect" };
  return { orb: "working", heading: "Reading the code" };
}

/** "0:42" from a start time to now. */
export function elapsedText(startIso, nowMs = Date.now()) {
  const start = Date.parse(startIso ?? "");
  if (!Number.isFinite(start)) return "";
  const seconds = Math.max(Math.round((nowMs - start) / 1000), 0);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
