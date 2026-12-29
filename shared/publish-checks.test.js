import { describe, expect, it } from "vitest";
import { checkBeforePublishing } from "./publish-checks.js";

const SNAP = "snap-1";
const diagram = (extra = {}) => ({ name: "Upload flow", snapshot_id: SNAP, revision: 3, content: { nodes: [{ key: "n1", label: "Upload API", x: 0, y: 0, references: [{ path: "app/main.py", start_line: 3, end_line: 5 }] }, { key: "n2", label: "Cleaner", x: 1, y: 1, references: [] }], edges: [{ key: "e1", from: "n1", to: "n2" }] }, ...extra });
const scene = (extra = {}) => ({ key: "s1", title: "Upload", diagram_id: "d1", confirmed_revision: 3, recording: { id: "r1" }, highlights: [], ...extra });
const base = (over = {}) => ({
  content: { scenes: [scene()] },
  pinnedSnapshotId: SNAP,
  diagrams: new Map([["d1", diagram()]]),
  recordings: new Map([["r1", { status: "ready" }]]),
  transcripts: new Set(["r1"]),
  files: new Map([[`${SNAP}:app/main.py`, { language: "python", line_count: 12 }]]),
  ...over,
});
const messages = (list) => list.map((item) => item.message);

describe("checkBeforePublishing", () => {
  it("passes a finished tour with nothing to say", () => {
    expect(checkBeforePublishing(base())).toEqual({ errors: [], warnings: [] });
  });

  it("refuses a tour with no scenes", () => {
    const result = checkBeforePublishing(base({ content: { scenes: [] } }));
    expect(messages(result.errors)).toEqual(["Add at least one scene before publishing."]);
  });

  it("refuses a scene whose diagram no longer exists", () => {
    const result = checkBeforePublishing(base({ diagrams: new Map() }));
    expect(messages(result.errors)[0]).toMatch(/"Upload" points at a diagram that no longer exists/);
  });

  it("refuses code references to a missing file, past the end of a file, or at an image", () => {
    const missing = checkBeforePublishing(base({ files: new Map() }));
    expect(messages(missing.errors)[0]).toMatch(/points at app\/main\.py, which isn't in the imported code/);
    const short = checkBeforePublishing(base({ files: new Map([[`${SNAP}:app/main.py`, { language: "python", line_count: 4 }]]) }));
    expect(messages(short.errors)[0]).toMatch(/lines 3 to 5 of app\/main\.py, which has 4 lines/);
    const image = checkBeforePublishing(base({ files: new Map([[`${SNAP}:app/main.py`, { language: "image", line_count: 0 }]]) }));
    expect(messages(image.errors)[0]).toMatch(/which is an image/);
  });

  it("reports a diagram's bad references once, however many scenes use it", () => {
    const content = { scenes: [scene(), scene({ key: "s2", title: "Again" })] };
    expect(checkBeforePublishing(base({ content, files: new Map() })).errors).toHaveLength(1);
  });

  it("refuses a highlight that points at a part the diagram no longer has", () => {
    const content = { scenes: [scene({ highlights: [{ at_ms: 0, nodes: ["gone"], edges: [] }] })] };
    expect(messages(checkBeforePublishing(base({ content })).errors)[0]).toMatch(/highlight in "Upload" points at a part that was removed/);
    const edge = { scenes: [scene({ highlights: [{ at_ms: 0, nodes: ["n1"], edges: ["e9"] }] })] };
    expect(checkBeforePublishing(base({ content: edge })).errors).toHaveLength(1);
  });

  it("refuses a recording that is missing or not finished", () => {
    for (const recordings of [new Map(), new Map([["r1", { status: "pending" }]])]) {
      expect(messages(checkBeforePublishing(base({ recordings })).errors)[0]).toMatch(/recording of "Upload" is missing or hasn't finished/);
    }
  });

  it("refuses a picture that is missing or not finished", () => {
    const layer = { key: "layer-1", kind: "image", asset: "p1", x: 0, y: 0, w: 2000 };
    const content = { scenes: [scene({ layers: [layer] })] };
    const ready = new Map([["r1", { status: "ready" }], ["p1", { status: "ready" }]]);
    expect(checkBeforePublishing(base({ content, recordings: ready })).errors).toEqual([]);
    for (const recordings of [new Map([["r1", { status: "ready" }]]), new Map([["r1", { status: "ready" }], ["p1", { status: "pending" }]])]) {
      expect(messages(checkBeforePublishing(base({ content, recordings })).errors)[0]).toMatch(/A picture in "Upload" is missing or hasn.t finished uploading/);
    }
  });
  it("does not warn about a missing diagram on a scene that is a text card", () => {
    const layer = { key: "layer-1", kind: "text", x: 0, y: 0, w: 2000, text: "Hi", size: "large", style: "plain" };
    const card = checkBeforePublishing(base({ content: { scenes: [scene({ diagram_id: null, confirmed_revision: null, layers: [layer] })] } }));
    expect(messages(card.warnings).some((m) => /has no diagram/.test(m))).toBe(false);
    const bare = checkBeforePublishing(base({ content: { scenes: [scene({ diagram_id: null, confirmed_revision: null })] } }));
    expect(messages(bare.warnings).some((m) => /has no diagram/.test(m))).toBe(true);
  });
  it("does not warn about narration on a silent scene that has its own length", () => {
    const silent = checkBeforePublishing(base({ content: { scenes: [scene({ recording: null, duration_ms: 4000 })] } }));
    expect(messages(silent.warnings).some((m) => /no recording/.test(m))).toBe(false);
    const open = checkBeforePublishing(base({ content: { scenes: [scene({ recording: null })] } }));
    expect(messages(open.warnings).some((m) => /no recording/.test(m))).toBe(true);
  });
  it("does not need a stored file for a text layer", () => {
    const layer = { key: "layer-1", kind: "text", x: 0, y: 0, w: 2000, text: "Hi", size: "medium", style: "plain" };
    expect(checkBeforePublishing(base({ content: { scenes: [scene({ layers: [layer] })] } })).errors).toEqual([]);
  });
  it("warns, but allows, a scene with no recording, no transcript or no diagram", () => {
    const noRecording = checkBeforePublishing(base({ content: { scenes: [scene({ recording: null })] } }));
    expect(noRecording.errors).toEqual([]);
    expect(messages(noRecording.warnings)[0]).toMatch(/no recording/);
    const noTranscript = checkBeforePublishing(base({ transcripts: new Set() }));
    expect(messages(noTranscript.warnings)[0]).toMatch(/no transcript/);
    const noDiagram = checkBeforePublishing(base({ content: { scenes: [scene({ diagram_id: null, confirmed_revision: null })] } }));
    expect(noDiagram.errors).toEqual([]);
    expect(messages(noDiagram.warnings)[0]).toMatch(/no diagram/);
  });

  it("warns when a reference names a symbol that is elsewhere, or isn't in the file", () => {
    const withSymbol = (extra) => new Map([["d1", diagram({ content: { nodes: [{ key: "n1", label: "Upload API", x: 0, y: 0, references: [{ path: "app/main.py", start_line: 3, end_line: 5, ...extra }] }], edges: [] } })]]);
    const symbols = new Map([[`${SNAP}:app/main.py`, [{ qualified_name: "app.main.upload", start_line: 3, end_line: 5 }, { qualified_name: "app.main.other", start_line: 8, end_line: 9 }]]]);
    expect(checkBeforePublishing(base({ diagrams: withSymbol({ symbol: "app.main.upload" }), symbols })).warnings).toEqual([]);
    expect(messages(checkBeforePublishing(base({ diagrams: withSymbol({ symbol: "app.main.other" }), symbols })).warnings)[0]).toMatch(/labelled app\.main\.other, but that is at lines 8 to 9/);
    expect(messages(checkBeforePublishing(base({ diagrams: withSymbol({ symbol: "app.main.gone" }), symbols })).warnings)[0]).toMatch(/labelled app\.main\.gone, which isn't in that file/);
    expect(checkBeforePublishing(base({ diagrams: withSymbol({ symbol: "app.main.other" }) })).warnings).toEqual([]);
  });

  it("warns when a reference points at blank lines, or at a very long range", () => {
    const text = ["import os", "", "def upload(path):", "", "", "", "x"];
    const lines = new Map([[`${SNAP}:app/main.py`, text]]);
    const at = (start_line, end_line) => new Map([["d1", diagram({ content: { nodes: [{ key: "n1", label: "Upload API", x: 0, y: 0, references: [{ path: "app/main.py", start_line, end_line }] }], edges: [] } })]]);
    const files = new Map([[`${SNAP}:app/main.py`, { language: "python", line_count: 500 }]]);
    expect(messages(checkBeforePublishing(base({ diagrams: at(4, 6), lines, files })).warnings)[0]).toMatch(/points at blank lines/);
    expect(checkBeforePublishing(base({ diagrams: at(3, 4), lines, files })).warnings).toEqual([]);
    expect(messages(checkBeforePublishing(base({ diagrams: at(1, 300), lines, files })).warnings)[0]).toMatch(/covers 300 lines/);
  });

  it("warns about an unconfirmed or changed diagram, an empty diagram, and a different import", () => {
    expect(messages(checkBeforePublishing(base({ content: { scenes: [scene({ confirmed_revision: null })] } })).warnings)[0]).toMatch(/not confirmed, or changed after/);
    expect(messages(checkBeforePublishing(base({ content: { scenes: [scene({ confirmed_revision: 2 })] } })).warnings)[0]).toMatch(/not confirmed, or changed after/);
    const empty = checkBeforePublishing(base({ diagrams: new Map([["d1", diagram({ content: { nodes: [], edges: [] } })]]) }));
    expect(messages(empty.warnings)[0]).toMatch(/has no nodes/);
    const other = checkBeforePublishing(base({ pinnedSnapshotId: "snap-2" }));
    expect(messages(other.warnings)[0]).toMatch(/different import/);
  });
});

describe("trimmed scenes", () => {
  const trimmed = (trim, extra = {}) => base({ content: { scenes: [scene({ recording: { id: "r1", duration_ms: 10000 }, trim, ...extra })] } });
  it("passes a trim inside the recording", () => {
    expect(checkBeforePublishing(trimmed({ start_ms: 1000, end_ms: 9000 }))).toEqual({ errors: [], warnings: [] });
  });
  it("warns when the trim ends after the recording does", () => {
    expect(messages(checkBeforePublishing(trimmed({ start_ms: 0, end_ms: 12000 })).warnings)).toEqual(['"Upload" is trimmed to end after its recording does. Trim it again.']);
  });
  it("warns about highlights the trim hides, and counts them", () => {
    const highlights = [{ at_ms: 100, nodes: ["n1"], edges: [] }, { at_ms: 200, nodes: ["n2"], edges: [] }, { at_ms: 5000, nodes: ["n1"], edges: [] }];
    const result = checkBeforePublishing(trimmed({ start_ms: 1000, end_ms: 9000 }, { highlights }));
    expect(messages(result.warnings)).toEqual(['2 highlights in "Upload" fall outside the trimmed part, so viewers never see them.']);
  });
  it("uses the singular for one hidden highlight", () => {
    const highlights = [{ at_ms: 9500, nodes: ["n1"], edges: [] }];
    expect(messages(checkBeforePublishing(trimmed({ start_ms: 1000, end_ms: 9000 }, { highlights })).warnings)).toEqual(['A highlight in "Upload" falls outside the trimmed part, so viewers never see it.']);
  });
});

describe("cuts", () => {
  it("warns about a cut after the end of the recording", () => {
    const content = { scenes: [scene({ recording: { id: "r1", duration_ms: 5000 }, cuts: [{ start_ms: 9000, end_ms: 9500 }] })] };
    expect(messages(checkBeforePublishing(base({ content })).warnings)).toEqual(['"Upload" has a cut after the end of its recording. Check the cuts again.']);
  });
  it("passes cuts inside the recording", () => {
    const content = { scenes: [scene({ recording: { id: "r1", duration_ms: 5000 }, cuts: [{ start_ms: 1000, end_ms: 1500 }] })] };
    expect(checkBeforePublishing(base({ content }))).toEqual({ errors: [], warnings: [] });
  });
  it("warns while a scene still uses the made up sample diagram", () => {
    const result = checkBeforePublishing(base({ diagrams: new Map([["d1", diagram({ name: "Sample diagram (replace with your own)" })]]) }));
    expect(result.errors).toEqual([]);
    expect(messages(result.warnings).join(" ")).toMatch(/still uses the sample diagram/);
  });
  it("says nothing about a diagram that only has a similar name", () => {
    expect(checkBeforePublishing(base({ diagrams: new Map([["d1", diagram({ name: "Upload sample flow" })]]) })).warnings).toEqual([]);
  });
});
describe("a designed scene (task 50)", () => {
  const PIC = "5b1f0d6e-0000-4000-8000-0000000000aa";
  const designed = (layers, pictures) => scene({ layers, composition: { source: "s", js: "j", facts: {}, ...(pictures ? { pictures } : {}) } });
  const imageLayer = { key: "p1", kind: "image", asset: PIC, x: 1, y: 2, w: 3 };
  const withPicture = (sceneValue) => base({ content: { scenes: [sceneValue] }, recordings: new Map([["r1", { status: "ready" }], [PIC, { status: "ready" }]]) });
  it("says nothing when the picture it uses is still on the scene", () => {
    expect(checkBeforePublishing(withPicture(designed([imageLayer], { picture: { asset: PIC, aspect: 0.8 } })))).toEqual({ errors: [], warnings: [] });
  });
  it("says nothing for a designed scene with no picture at all", () => {
    expect(checkBeforePublishing(base({ content: { scenes: [designed([{ key: "t", kind: "text", text: "Hi", x: 1, y: 2, w: 3 }])] } }))).toEqual({ errors: [], warnings: [] });
  });
  it("warns when the picture it uses is no longer a layer of the scene, because viewers could not load it", () => {
    const result = checkBeforePublishing(withPicture(designed([], { picture: { asset: PIC, aspect: 0.8 } })));
    expect(result.errors).toEqual([]);
    expect(messages(result.warnings).join(" ")).toMatch(/designed version of "Upload" uses a picture that is no longer on the scene/);
  });
  it("counts several lost pictures in one sentence", () => {
    const result = checkBeforePublishing(withPicture(designed([], { a: { asset: PIC, aspect: 1 }, b: { asset: "5b1f0d6e-0000-4000-8000-0000000000bb", aspect: 1 } })));
    expect(messages(result.warnings).join(" ")).toMatch(/uses 2 pictures that is no longer|2 pictures/);
  });
  it("does not warn about an ordinary scene", () => {
    expect(checkBeforePublishing(base())).toEqual({ errors: [], warnings: [] });
  });
});

describe("a scene that was never built", () => {
  const placeholder = { key: "scene-4", title: "Detail the steps", notes: "", diagram_id: null, layers: [{ key: "building", kind: "text", text: "Building this scene..." }] };
  const base = { pinnedSnapshotId: null, diagrams: new Map(), recordings: new Map(), transcripts: new Set(), files: new Map() };
  it("is an error, so it cannot be published or exported as a placeholder card", () => {
    const result = checkBeforePublishing({ ...base, content: { schema: 2, scenes: [placeholder] } });
    expect(result.errors.map((e) => e.message).join(" ")).toMatch(/still the placeholder "Building this scene..."/);
  });
  it("is not reported for a scene that has real layers", () => {
    const built = { ...placeholder, layers: [{ key: "l1", kind: "text", text: "A real line" }] };
    expect(checkBeforePublishing({ ...base, content: { schema: 2, scenes: [built] } }).errors.some((e) => /placeholder/.test(e.message))).toBe(false);
  });
});

describe("a scene made from a written idea", () => {
  const layerless = { key: "scene-1", title: "Plateful", notes: "Meet Plateful.", recording: null, diagram_id: null, highlights: [], layers: [], duration_ms: 8000 };
  const messages = (scene) => checkBeforePublishing(base({ content: { schema: 2, scenes: [scene] } })).warnings.map((item) => item.message).join(" ");
  it("is not told it has no diagram once it has a designed version", () => {
    expect(messages(layerless)).toMatch(/no diagram/);
    expect(messages({ ...layerless, composition: { source: "QQ==", js: "QQ==", facts: { title: "x" } } })).not.toMatch(/no diagram/);
  });
});