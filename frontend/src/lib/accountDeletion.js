// Deleting your account: the phrase to type and the rules for the page. The API checks the same phrase.
export const DELETE_PHRASE = "DELETE MY ACCOUNT";
export const phraseMatches = (text) => String(text ?? "").trim() === DELETE_PHRASE;

/** What the page says for a deletion job's row (or for its absence once it has been seen: the account's data is gone). */
export function deletionView(row, seen) {
  if (!row) return seen ? { state: "done", text: "Done." } : { state: "working", text: "Starting" };
  if (row.status === "succeeded") return { state: "done", text: "Done." };
  if (["failed", "cancelled"].includes(row.status)) return { state: "failed", text: row.error || "The deletion stopped before it finished. Nothing more is lost by trying again." };
  return { state: "working", text: row.message || "Deleting" };
}