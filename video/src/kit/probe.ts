import { useEffect } from "react";
import { getRemotionEnvironment, useCurrentFrame, useVideoConfig } from "remotion";

// The layout probe. A model that writes a scene cannot see it, and it guesses pixel positions, so most of what goes wrong is layout. While
// a frame is being RENDERED (never in the editor's player), the Screen piece measures every text box and every card or picture inside the
// scene's area and writes one console line. The checker (shared/scene-code.js, layoutProblems) turns those measurements into sentences
// such as "the text 'Glioma' is 40 px below the bottom", which go back to the model. Nothing here changes how the scene looks.

export const PROBE_PREFIX = "__SNOW_LAYOUT__";

type Box = { x: number; y: number; w: number; h: number };
const round = (value: number) => Math.round(value * 10) / 10;
/** Where the scene area sits on the stage (the Screen piece lays it out at these offsets), in stage pixels. */
const AREA = { left: 110, top: 100 };

/** The opacity a viewer sees: the product of the opacities of the element and everything above it, up to `root`. */
function visibleOpacity(element: Element | null, root: Element): number {
  let opacity = 1;
  for (let node: Element | null = element; node && node !== root.parentElement; node = node.parentElement) {
    const style = getComputedStyle(node);
    opacity *= Number(style.opacity);
    if (style.visibility === "hidden" || style.display === "none") return 0;
  }
  return opacity;
}

function textBox(element: Element): Box | null {
  const range = document.createRange();
  const direct = Array.from(element.childNodes).filter((child) => child.nodeType === Node.TEXT_NODE && (child.textContent ?? "").trim());
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const node of direct) {
    range.selectNodeContents(node);
    for (const rect of Array.from(range.getClientRects())) {
      if (rect.width === 0 || rect.height === 0) continue;
      left = Math.min(left, rect.left);
      top = Math.min(top, rect.top);
      right = Math.max(right, rect.right);
      bottom = Math.max(bottom, rect.bottom);
    }
  }
  return left === Infinity ? null : { x: left, y: top, w: right - left, h: bottom - top };
}
/** Measures everything inside `root` in STAGE pixels. The renderer draws the stage at an odd offset (and may scale it), so every box is taken
 *  relative to the corner of `root` and divided by its scale, then moved to where the scene area sits on the stage. */
export function measure(root: Element, stageWidth: number, area: { left: number; top: number } = AREA) {
  const origin = root.getBoundingClientRect();
  const scale = origin.width / (stageWidth - 2 * area.left) || 1;
  const toStage = (rect: { left: number; top: number; width: number; height: number }): Box => ({ x: area.left + (rect.left - origin.left) / scale, y: area.top + (rect.top - origin.top) / scale, w: rect.width / scale, h: rect.height / scale });
  const blocks: { id: number; kind: string; x: number; y: number; w: number; h: number; opacity: number }[] = [];
  const blockIds = new Map<Element, number>();
  root.querySelectorAll("[data-kit-block]").forEach((element) => {
    const box = toStage(element.getBoundingClientRect());
    const id = blocks.length + 1;
    blockIds.set(element, id);
    blocks.push({ id, kind: element.getAttribute("data-kit-block") ?? "panel", x: round(box.x), y: round(box.y), w: round(box.w), h: round(box.h), opacity: round(visibleOpacity(element, root)) });
  });
  const items: { text: string; x: number; y: number; w: number; h: number; font: number; opacity: number; block: number | null }[] = [];
  root.querySelectorAll("*").forEach((element) => {
    if (element.tagName === "SCRIPT" || element.tagName === "STYLE") return;
    const raw = textBox(element);
    if (!raw) return;
    const box = toStage({ left: raw.x, top: raw.y, width: raw.w, height: raw.h });
    const own = Array.from(element.childNodes).filter((child) => child.nodeType === Node.TEXT_NODE).map((child) => child.textContent ?? "").join(" ").replace(/\s+/g, " ").trim();
    if (!own) return;
    let block: number | null = null;
    for (let node: Element | null = element; node && node !== root; node = node.parentElement) {
      if (blockIds.has(node)) {
        block = blockIds.get(node) ?? null;
        break;
      }
    }
    items.push({ text: own.slice(0, 80), x: round(box.x), y: round(box.y), w: round(box.w), h: round(box.h), font: round(parseFloat(getComputedStyle(element).fontSize)), opacity: round(visibleOpacity(element, root)), block });
  });
  return { items, blocks };
}

/** Called by Screen with the element that holds the scene's children. Writes the measurement of this frame while rendering. */
export function useLayoutProbe(root: React.RefObject<HTMLElement | null>, area: { left: number; top: number } = AREA, mode: "page" | "cinema" = "page") {
  const frame = useCurrentFrame();
  const { isRendering } = getRemotionEnvironment();
  const { width } = useVideoConfig();
  useEffect(() => {
    if (!isRendering || !root.current) return;
    console.log(`${PROBE_PREFIX}${frame}:${JSON.stringify({ ...measure(root.current, width, area), mode })}`);
  });
}
