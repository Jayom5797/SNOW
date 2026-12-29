import { describe, expect, it } from "vitest";
import { checkStyleRequest as backend } from "../src/lib/style-request.js";
import { checkStyleRequest as shared } from "../../shared/styles.js";

const CASES = [
  undefined,
  null,
  {},
  { id: "auto" },
  { id: "swiss" },
  { id: "retro", direction: "x".repeat(40) },
  { id: "custom", direction: "short" },
  { id: "custom", direction: "A warm paper look with big serif headlines and a green accent." },
  { id: "custom", direction: "y".repeat(601) },
  { id: "custom", direction: 5 },
  { id: "neon" },
  { id: "auto", extra: 1 },
  "auto",
  [],
];

describe("the backend copy of checkStyleRequest", () => {
  it.each(CASES.map((value, index) => [index, value]))("answers like the shared one (case %i)", (_index, value) => {
    expect(backend(value)).toEqual(shared(value));
  });
});
