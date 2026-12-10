import { describe, expect, it } from "vitest";
import { suggestHighlights } from "./autohighlights.js";

const say = (text, start = 0, step = 400) => text.split(" ").map((word, i) => ({ w: word, s: start + i * step, e: start + i * step + step - 50 }));
const nodes = [
  { key: "upload", label: "Upload endpoint" },
  { key: "cleaner", label: "Cleaner" },
  { key: "report", label: "Report builder" },
];

describe("suggestHighlights", () => {
  it("points at a node a moment before its name is said", () => {
    const words = say("first the upload endpoint receives the file", 1000);
    const result = suggestHighlights(words, nodes);
    expect(result).toEqual([{ at_ms: 1550, nodes: ["upload"], edges: [], heard: "upload endpoint" }]);
  });
  it("follows the order of the narration", () => {
    const words = [...say("the upload endpoint gets a file", 0), ...say("then the cleaner fixes it", 5000), ...say("and the report builder writes it", 10000)];
    expect(suggestHighlights(words, nodes).map((h) => h.nodes[0])).toEqual(["upload", "cleaner", "report"]);
  });
  it("accepts a single unique word of a name", () => {
    expect(suggestHighlights(say("now the cleaner runs", 0), nodes).map((h) => h.nodes[0])).toEqual(["cleaner"]);
    expect(suggestHighlights(say("the endpoint is fast", 0), nodes).map((h) => h.nodes[0])).toEqual(["upload"]);
  });
  it("ignores a word that belongs to two nodes", () => {
    const shared = [{ key: "a", label: "Upload queue" }, { key: "b", label: "Upload store" }];
    expect(suggestHighlights(say("the upload happens", 0), shared)).toEqual([]);
    expect(suggestHighlights(say("the upload queue fills", 0), shared).map((h) => h.nodes[0])).toEqual(["a"]);
  });
  it("matches plurals and ignores case and punctuation", () => {
    const result = suggestHighlights([{ w: "Cleaners,", s: 500, e: 900 }], nodes);
    expect(result.map((h) => h.nodes[0])).toEqual(["cleaner"]);
  });
  it("suggests a node again only after a gap", () => {
    const close = [...say("cleaner", 0), ...say("cleaner", 1500)];
    expect(suggestHighlights(close, nodes)).toHaveLength(1);
    const apart = [...say("cleaner", 0), ...say("cleaner", 8000)];
    expect(suggestHighlights(apart, nodes)).toHaveLength(2);
  });
  it("puts two nodes said together into one highlight", () => {
    const result = suggestHighlights([{ w: "cleaner", s: 1000, e: 1300 }, { w: "report", s: 1100, e: 1400 }], nodes);
    expect(result).toHaveLength(1);
    expect(result[0].nodes.sort()).toEqual(["cleaner", "report"]);
  });
  it("only uses words inside the playing part", () => {
    const words = [{ w: "cleaner", s: 500, e: 800 }, { w: "report", s: 6000, e: 6300 }];
    expect(suggestHighlights(words, nodes, { startMs: 5000, endMs: 9000 }).map((h) => h.nodes[0])).toEqual(["report"]);
  });
  it("never goes below time zero, and handles empty input", () => {
    expect(suggestHighlights([{ w: "cleaner", s: 100, e: 400 }], nodes)[0].at_ms).toBe(0);
    expect(suggestHighlights([], nodes)).toEqual([]);
    expect(suggestHighlights(say("hello there"), [])).toEqual([]);
  });
});
