import { describe, expect, it } from "vitest";
import { DELETE_PHRASE, deletionView, phraseMatches } from "./accountDeletion.js";

describe("phraseMatches", () => {
  it("wants the exact phrase, ignoring only the spaces around it", () => {
    expect(phraseMatches(DELETE_PHRASE)).toBe(true);
    expect(phraseMatches(`  ${DELETE_PHRASE}  `)).toBe(true);
    for (const text of ["", "delete my account", "DELETE MY ACCOUNT now", "DELETE", null, undefined]) expect(phraseMatches(text)).toBe(false);
  });
});
describe("deletionView", () => {
  it("follows the job", () => {
    expect(deletionView(null, false).state).toBe("working");
    expect(deletionView({ status: "running", message: "Deleting your files" }, true)).toEqual({ state: "working", text: "Deleting your files" });
    expect(deletionView({ status: "succeeded" }, true).state).toBe("done");
    expect(deletionView({ status: "failed", error: "Something went wrong" }, true)).toEqual({ state: "failed", text: "Something went wrong" });
  });
  it("counts a job row that has vanished as done once it has been seen (the data is gone with the account)", () => {
    expect(deletionView(null, true).state).toBe("done");
  });
});