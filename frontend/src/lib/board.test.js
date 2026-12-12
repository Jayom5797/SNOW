import { describe, expect, it } from "vitest";
import { CARD, boardSlots, cardStatus, columnsFor, firstWords, miniDiagram, nearestSlot } from "./board.js";

describe("boardSlots", () => {
  it("lays cards out in rows of four, left to right, then down", () => {
    const slots = boardSlots(6);
    expect(slots).toHaveLength(6);
    expect(slots[0]).toEqual({ x: 0, y: 0 });
    expect(slots[1].x).toBe(CARD.width + CARD.gapX);
    expect(slots[3].y).toBe(0);
    expect(slots[4]).toEqual({ x: 0, y: CARD.height + CARD.gapY });
  });
  it("has no slots for no scenes", () => {
    expect(boardSlots(0)).toEqual([]);
  });
});

describe("columnsFor", () => {
  it("fits as many full-size cards across as the width allows, between 2 and 5", () => {
    expect(columnsFor(300)).toBe(2);
    expect(columnsFor(580)).toBe(2);
    expect(columnsFor(950)).toBe(3);
    expect(columnsFor(1300)).toBe(4);
    expect(columnsFor(5000)).toBe(5);
  });
});

describe("nearestSlot", () => {
  const slots = boardSlots(5);
  it("returns the slot a card is dropped on", () => {
    expect(nearestSlot({ x: slots[2].x + 20, y: slots[2].y - 15 }, slots)).toBe(2);
    expect(nearestSlot({ x: slots[4].x - 30, y: slots[4].y + 10 }, slots)).toBe(4);
  });
  it("returns the closest slot when it is dropped in the gap or far away", () => {
    expect(nearestSlot({ x: 9000, y: 0 }, slots)).toBe(3);
    expect(nearestSlot({ x: -500, y: -500 }, slots)).toBe(0);
  });
  it("returns -1 when there are no slots", () => {
    expect(nearestSlot({ x: 0, y: 0 }, [])).toBe(-1);
  });
});

describe("miniDiagram", () => {
  const node = (key, x, y, refs = 0) => ({ key, label: key, x, y, references: Array.from({ length: refs }, () => ({})) });
  it("is null for an empty or missing diagram", () => {
    expect(miniDiagram(null)).toBeNull();
    expect(miniDiagram({ nodes: [], edges: [] })).toBeNull();
  });
  it("draws a box per node and a line per edge, and marks boxes that point at code", () => {
    const small = miniDiagram({ nodes: [node("a", 0, 0, 1), node("b", 300, 100)], edges: [{ key: "e", from: "a", to: "b" }] });
    expect(small.boxes.map((box) => box.hasCode)).toEqual([true, false]);
    expect(small.lines).toHaveLength(1);
    expect(small.lines[0].x1).toBeLessThan(small.lines[0].x2);
  });
  it("keeps every box inside its viewBox", () => {
    const small = miniDiagram({ nodes: [node("a", -200, 40), node("b", 500, 400)], edges: [] });
    const [x, y, width, height] = small.viewBox.split(" ").map(Number);
    for (const box of small.boxes) {
      expect(box.x).toBeGreaterThanOrEqual(x);
      expect(box.y).toBeGreaterThanOrEqual(y);
      expect(box.x + box.width).toBeLessThanOrEqual(x + width);
      expect(box.y + box.height).toBeLessThanOrEqual(y + height);
    }
  });
  it("skips an edge whose end is missing", () => {
    expect(miniDiagram({ nodes: [node("a", 0, 0)], edges: [{ key: "e", from: "a", to: "gone" }] }).lines).toEqual([]);
  });
});

describe("cardStatus and firstWords", () => {
  it("says how a scene sounds", () => {
    expect(cardStatus({ recording: { duration_ms: 23400 } })).toBe("Recorded, 23 s");
    expect(cardStatus({ duration_ms: 5000 })).toBe("Card, 5 s");
    expect(cardStatus({})).toBe("Not recorded");
  });
  it("joins and cuts the spoken words", () => {
    expect(firstWords([])).toBe("");
    expect(firstWords([{ text: "The upload  arrives." }, { text: "Then it is cleaned." }])).toBe("The upload arrives. Then it is cleaned.");
    const long = firstWords([{ text: "word ".repeat(60) }], 40);
    expect(long.length).toBeLessThanOrEqual(40);
    expect(long.endsWith("…")).toBe(true);
  });
});
