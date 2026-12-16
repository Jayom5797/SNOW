import { staticFile } from "remotion";
import type { InputScene, Layer, TourInput } from "./types";

// A trailer for Ghostlight Isles (github.com/Utsav-Singh-35/ghostlight-isles), written the way the helper writes a tour: scenes made of
// layers, a diagram and a code step, with the effects chosen on the tour. Every fact is from the repository's README, the pictures are its
// own screenshots (video/public/ghostlight, not committed), and the code is the real server code (src/server/raids.ts, lines 159 to 166).
// There is no narration; it is meant to be watched with the sound off, like the pirate intro it is measured against.
const stage = { highlights: [], camera: null, trim: null, cuts: null, recordingMs: null, voiceUrl: null, segments: [], code: null, diagram: null } satisfies Omit<InputScene, "key" | "title" | "durationMs" | "layers">;
const T = (key: string, text: string, x: number, y: number, w: number, extra: Partial<Layer> = {}): Layer => ({ key, kind: "text", text, x, y, w, size: "medium", style: "plain", align: "center", ...extra });
const PIC = (key: string, asset: string, x: number, y: number, w: number, extra: Partial<Layer> = {}): Layer => ({ key, kind: "image", asset, alt: asset, x, y, w, ...extra });
const BAR = (key: string, x: number, y: number, w: number, start: number, extra: Partial<Layer> = {}): Layer => ({ key, kind: "shape", shape: "rect", fill: "flame", x, y, w, h: 28, start_ms: start, animate: { in: "wipe", ms: 1000, ease: "out" }, ...extra });

const CODE = [
  "route('POST', '/raids/finish', true, async ({ ctx, body, profile }) => {",
  "  const id = stringField(body, 'id', 64);",
  "  const pending = profile.battle;",
  "  if (!pending || pending.id !== id || pending.kind !== 'raid' || !pending.setup) throw new HttpError(409, 'That raid is already over.');",
  "  const now = ctx.now();",
  "  const result = runBattle(pending.setup, body.inputs).result!;",
  "  const share = REWARDS.raidShare * result.destruction;",
  "  let taken: Resources = { gold: 0, cursedGold: 0, ectoplasm: 0 };",
].join("\n");

const scenes: InputScene[] = [
  {
    ...stage,
    key: "title",
    title: "Ghostlight Isles",
    durationMs: 7000,
    layers: [
      PIC("logo", "logo", 4180, 500, 1640, { frame: false, animate: { in: "spin", ms: 1400, ease: "back" }, start_ms: 500 }),
      T("name", "Ghostlight Isles", 500, 4000, 9000, { size: "large", style: "display", animate: { in: "slide-up", ms: 1000, ease: "out" }, start_ms: 1100 }),
      BAR("rule", 2800, 5750, 4400, 1900),
      T("line", "The dead sail at night. Keep your lanterns lit.", 1000, 6100, 8000, { animate: { in: "fade", ms: 1100, ease: "out" }, start_ms: 2600 }),
      T("tag", "A 3D pirate strategy game that runs in a browser tab", 1800, 7700, 6400, { size: "small", style: "glass", animate: { in: "slide-up", ms: 800, ease: "out" }, start_ms: 4000 }),
    ],
  },
  {
    ...stage,
    key: "sail",
    title: "Sail a fog-covered sea",
    durationMs: 6000,
    layers: [
      PIC("shot", "sailing", 1400, 450, 7200, { animate: { in: "zoom", ms: 1100, ease: "out", drift: { from: 100, to: 105, x: 0, y: 0 } } }),
      T("cap", "Sail a fog-covered sea", 1000, 8350, 8000, { style: "display", animate: { in: "slide-up", ms: 800, ease: "out" }, start_ms: 700 }),
      T("sub", "Smooth wave lighting, a moon road and surf along every coastline", 1000, 9250, 8000, { size: "small", animate: { in: "fade", ms: 900, ease: "out" }, start_ms: 1500 }),
    ],
  },
  {
    ...stage,
    key: "problem",
    title: "The problem",
    durationMs: 7000,
    layers: [
      T("head", "The problem", 500, 1500, 9000, { size: "large", style: "display", animate: { in: "slide-up", ms: 900, ease: "out" } }),
      BAR("rule", 3400, 3000, 3200, 900),
      ...[
        ["Faked raids", "Your own browser reports how the raid went, so anyone can claim a win they never earned."],
        ["Heavy start", "An install, an account and a gaming PC before you fight a single battle."],
        ["Dark looks", "Fog and darkness that hide exactly what the player needs to see."],
      ].flatMap(([head, body], i): Layer[] => {
        const x = 500 + i * 3100;
        const at = 1500 + i * 1200;
        return [
          BAR(`bar${i}`, x, 4600, 2500, at, { fill: "ember", h: 22 }),
          T(`h${i}`, head, x, 4900, 2800, { size: "small", style: "display", align: "left", animate: { in: "slide-up", ms: 800, ease: "out" }, start_ms: at + 200 }),
          T(`t${i}`, body, x, 6000, 2800, { size: "small", align: "left", opacity: 85, animate: { in: "fade", ms: 900, ease: "out" }, start_ms: at + 700 }),
        ];
      }),    ],
  },
  {
    ...stage,
    key: "loop",
    title: "How it plays",
    durationMs: 8500,
    layers: [T("head", "How it plays", 1000, 650, 8000, { size: "large", style: "display", animate: { in: "slide-up", ms: 900, ease: "out" } })],
    diagram: {
      nodes: [
        { key: "a", label: "Set sail", x: 0, y: 70 },
        { key: "b", label: "Take a fort", x: 300, y: 0 },
        { key: "c", label: "Build Last Light", x: 600, y: 70 },
        { key: "d", label: "Raid captains", x: 900, y: 0 },
        { key: "e", label: "Survive the Blood Moon", x: 1200, y: 70 },
      ],
      edges: [
        { key: "e1", from: "a", to: "b" },
        { key: "e2", from: "b", to: "c" },
        { key: "e3", from: "c", to: "d" },
        { key: "e4", from: "d", to: "e" },
      ],
    },
    highlights: [
      { at_ms: 1500, nodes: ["a"], edges: [] },
      { at_ms: 2700, nodes: ["b"], edges: ["e1"] },
      { at_ms: 3900, nodes: ["c"], edges: ["e2"] },
      { at_ms: 5100, nodes: ["d"], edges: ["e3"] },
      { at_ms: 6300, nodes: ["e"], edges: ["e4"] },
    ],
  },
  {
    ...stage,
    key: "moon",
    title: "The Blood Moon",
    durationMs: 6000,
    layers: [
      PIC("shot", "moon", 1400, 450, 7200, { animate: { in: "zoom", ms: 1100, ease: "out", drift: { from: 100, to: 105, x: 0, y: 0 } } }),
      T("cap", "When the Blood Moon rises", 1000, 8350, 8000, { style: "display", animate: { in: "slide-up", ms: 800, ease: "out" }, start_ms: 700 }),
      T("sub", "Sky, sea and fog turn red, a bell tolls, and the ghost fleet sails for your castle", 800, 9250, 8400, { size: "small", animate: { in: "fade", ms: 900, ease: "out" }, start_ms: 1500 }),
    ],
  },
  {
    ...stage,
    key: "server",
    title: "The server decides every battle",
    durationMs: 11000,
    layers: [],
    code: [
      { path: "src/server/raids.ts", language: "typescript", label: "It checks the ticket it handed out", start_line: 159, text: CODE, focus_from: 160, focus_to: 163 },
      { path: "src/server/raids.ts", language: "typescript", label: "It replays the battle from your inputs", start_line: 159, text: CODE, focus_from: 164, focus_to: 164 },
      { path: "src/server/raids.ts", language: "typescript", label: "It pays only what its own replay found", start_line: 159, text: CODE, focus_from: 165, focus_to: 166 },
    ],
  },
  {
    ...stage,
    key: "lantern",
    title: "A lantern is a weapon",
    durationMs: 8000,
    layers: [
      { key: "halo", kind: "shape", shape: "ring", fill: "ember", x: 150, y: 900, w: 2800, h: 4980, opacity: 28, behind: true, animate: { in: "zoom", ms: 1400, ease: "out" } },
      PIC("shot", "fort", 450, 1700, 5500, { animate: { in: "slide-right", ms: 1000, ease: "out", drift: { from: 100, to: 104, x: 0, y: 0 } } }),
      T("head", "A lantern is a weapon", 6200, 1900, 3500, { size: "medium", style: "display", align: "left", animate: { in: "slide-up", ms: 800, ease: "out" }, start_ms: 600 }),
      T("a", "Ghosts stay faint, and your guns cannot aim at them, until a lantern lights them.", 6200, 3900, 3400, { size: "small", style: "card", align: "left", animate: { in: "slide-right", ms: 700, ease: "out" }, start_ms: 1700 }),
      T("b", "Warm means living. Green means dead.", 6200, 5900, 3400, { size: "small", style: "card", align: "left", animate: { in: "slide-right", ms: 700, ease: "out" }, start_ms: 2900 }),
      T("c", "The dead cast no shadow.", 6200, 7500, 3400, { size: "small", style: "card", align: "left", animate: { in: "slide-right", ms: 700, ease: "out" }, start_ms: 4100 }),
    ],
  },
  {
    ...stage,
    key: "end",
    title: "Play in two minutes",
    durationMs: 8000,
    layers: [
      PIC("logo", "logo", 4180, 500, 1640, { frame: false, animate: { in: "zoom", ms: 1200, ease: "back" } }),
      T("name", "Ghostlight Isles", 500, 4000, 9000, { size: "large", style: "display", animate: { in: "pop", ms: 1000, ease: "back" }, start_ms: 500 }),
      BAR("rule", 2800, 5750, 4400, 1300),
      T("play", "Play in two minutes. No install, no sign-up.", 1000, 6100, 8000, { animate: { in: "fade", ms: 1000, ease: "out" }, start_ms: 2000 }),
      T("url", "ghostlight-isles.netlify.app", 2800, 7500, 4400, { style: "glass", animate: { in: "slide-up", ms: 800, ease: "out" }, start_ms: 3200 }),
      T("kiro", "Built with Kiro for Kiroween 2026", 2000, 8900, 6000, { size: "small", animate: { in: "fade", ms: 900, ease: "out" }, start_ms: 4400 }),
    ],
  },
];

export const GHOSTLIGHT_TOUR: TourInput = {
  title: "Ghostlight Isles",
  transition: { type: "blur", ms: 900 },
  captionStyle: "plain",
  fx: { backdrop: "sea", accent: "lantern", vignette: true, grain: true, glow: true, leaks: true, breathe: true },
  pictures: {
    logo: staticFile("ghostlight/logo.png"),
    sailing: staticFile("ghostlight/02-sailing.jpg"),
    moon: staticFile("ghostlight/08-blood-moon.jpg"),
    fort: staticFile("ghostlight/03-fort-battle.jpg"),
  },
  scenes,
};
