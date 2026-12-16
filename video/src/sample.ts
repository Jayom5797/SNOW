import type { TourInput } from "./types";

// A small tour made up for Remotion Studio and for render checks. Nothing in it is real: the code is a short invented example.
const CODE = [
  "def import_report(path):",
  "    rows = read_csv(path)",
  "    clean = drop_empty(rows)",
  "    flagged = find_outliers(clean)",
  "    save(clean, flagged)",
  "    return len(flagged)",
  "",
  "def find_outliers(rows):",
  "    # a row is odd when it is far from the average",
  "    mean = sum(r['value'] for r in rows) / len(rows)",
  "    return [r for r in rows if abs(r['value'] - mean) > 3 * 10]",
].join("\n");

export const SAMPLE_TOUR: TourInput = {
  title: "How a report is imported",
  transition: { type: "fade", ms: 600 },
  captionStyle: "karaoke",
  pictures: {},
  scenes: [
    {
      key: "title",
      title: "Title",
      diagram: null,
      highlights: [],
      layers: [
        { key: "t1", kind: "text", x: 1200, y: 3400, w: 7600, text: "How a report is imported", size: "large", style: "plain", align: "left", animate: { in: "slide-up", ms: 700, ease: "out" } },
        { key: "t2", kind: "text", x: 1200, y: 5400, w: 7000, text: "From a CSV file to a list of odd rows", size: "medium", style: "pill", animate: { in: "fade", ms: 700, ease: "out" }, start_ms: 500 },
      ],
      camera: { move: "push-in", amount: 6 },
      trim: null,
      cuts: null,
      durationMs: 3500,
      recordingMs: null,
      voiceUrl: null,
      segments: [{ text: "Here is how one file becomes a report.", start_ms: 600, end_ms: 3200 }],
      code: null,
    },
    {
      key: "flow",
      title: "The steps",
      diagram: {
        nodes: [
          { key: "a", label: "Read the CSV file", x: 0, y: 60, references: [{ path: "app/importer.py", start_line: 1, end_line: 2 }] },
          { key: "b", label: "Drop the empty rows", x: 280, y: 0, references: [{ path: "app/importer.py", start_line: 3, end_line: 3 }] },
          { key: "c", label: "Find the odd rows", x: 560, y: 60, references: [{ path: "app/importer.py", start_line: 8, end_line: 11 }] },
          { key: "d", label: "Save the result", x: 840, y: 0, references: [{ path: "app/importer.py", start_line: 5, end_line: 5 }] },
        ],
        edges: [
          { key: "e1", from: "a", to: "b" },
          { key: "e2", from: "b", to: "c", label: "clean rows" },
          { key: "e3", from: "c", to: "d" },
        ],
      },
      highlights: [
        { at_ms: 800, nodes: ["a"], edges: [] },
        { at_ms: 2200, nodes: ["b"], edges: ["e1"] },
        { at_ms: 3600, nodes: ["c"], edges: ["e2"] },
        { at_ms: 5000, nodes: ["d"], edges: ["e3"] },
      ],
      layers: [],
      camera: null,
      trim: null,
      cuts: null,
      durationMs: 6500,
      recordingMs: null,
      voiceUrl: null,
      segments: [
        { text: "The file is read, then empty rows are dropped.", start_ms: 500, end_ms: 3300 },
        { text: "Odd rows are found, and the result is saved.", start_ms: 3500, end_ms: 6200 },
      ],
      code: null,
    },
    {
      key: "code",
      title: "The code",
      diagram: null,
      highlights: [],
      layers: [],
      camera: null,
      trim: null,
      cuts: null,
      durationMs: 8000,
      recordingMs: null,
      voiceUrl: null,
      segments: [
        { text: "This function runs the whole import.", start_ms: 400, end_ms: 3600 },
        { text: "And this one decides which rows are odd.", start_ms: 4400, end_ms: 7600 },
      ],
      code: [
        { path: "app/importer.py", language: "python", label: "import_report", start_line: 1, text: CODE, focus_from: 1, focus_to: 6 },
        { path: "app/importer.py", language: "python", label: "find_outliers", start_line: 1, text: CODE, focus_from: 8, focus_to: 11 },
      ],
    },
  ],
};

// The same tour with the motion and finishing effects on: a moving backdrop, shapes with motion, an iris between scenes, a light sweep,
// glow on what is pointed at, film grain, darker corners, a slow push-in, and a light motion blur.
export const SAMPLE_FX_TOUR: TourInput = {
  ...SAMPLE_TOUR,
  title: "How a report is imported (with effects)",
  transition: { type: "iris", ms: 800 },
  fx: { backdrop: "aurora", vignette: true, grain: true, glow: true, leaks: true, breathe: true, motion_blur: "light" },
  scenes: SAMPLE_TOUR.scenes.map((scene, i) =>
    i !== 0
      ? scene
      : {
          ...scene,
          camera: null,
          layers: [
            ...scene.layers,
            { key: "s1", kind: "shape", shape: "star", fill: "flame", x: 7800, y: 1200, w: 1100, h: 1950, animate: { in: "spin", ms: 1100, ease: "back" }, start_ms: 300 },
            { key: "s2", kind: "shape", shape: "ring", fill: "ember", x: 6800, y: 5600, w: 1500, h: 2670, animate: { in: "zoom", ms: 900, ease: "spring" }, start_ms: 500 },
            { key: "s3", kind: "shape", shape: "triangle", fill: "cream", x: 8700, y: 6400, w: 700, h: 1250, animate: { in: "slide-up", ms: 800, ease: "out" }, start_ms: 700 },
          ],
        },
  ),
};
