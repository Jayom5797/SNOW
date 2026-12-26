// What the owner of a published video sees: totals worked out from the anonymous counts (lib/viewCounts.js, migration 20261226120000).
// A row is { day, kind, key, n }. Nothing here identifies a viewer.
export const WINDOW_DAYS = 30;
export const MIN_PLAYS = 10; // below this the percentages are a hint, not evidence, and the panel says so

/** The first day of the window, as the YYYY-MM-DD the database compares with. */
export const sinceDay = (now = new Date(), days = WINDOW_DAYS) => new Date(now.getTime() - days * 86400000).toISOString().slice(0, 10);

/**
 * @param {Array<{day: string, kind: string, key: string, n: number|string}>} rows
 * @returns {{views: number, plays: number, finishes: number, finishRate: number|null, averageSeconds: number|null, leaves: number[], leavers: number, enough: boolean, byDay: Array<{day: string, views: number}>}}
 */
export function summarize(rows) {
  const total = { view: 0, play: 0, finish: 0, seconds: 0 };
  const leaves = new Array(10).fill(0);
  const byDay = new Map();
  for (const row of rows ?? []) {
    const n = Number(row.n);
    if (!Number.isFinite(n) || n < 0) continue;
    if (row.kind === "leave") {
      const slot = Number(row.key);
      if (Number.isInteger(slot) && slot >= 0 && slot <= 9) leaves[slot] += n;
    } else if (row.kind in total) {
      total[row.kind] += n;
      if (row.kind === "view") byDay.set(row.day, (byDay.get(row.day) ?? 0) + n);
    }
  }
  const plays = total.play;
  return {
    views: total.view,
    plays,
    finishes: total.finish,
    finishRate: plays > 0 ? Math.min(total.finish / plays, 1) : null,
    averageSeconds: plays > 0 ? total.seconds / plays : null,
    leaves,
    leavers: leaves.reduce((sum, n) => sum + n, 0),
    enough: plays >= MIN_PLAYS,
    byDay: [...byDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, views]) => ({ day, views })),
  };
}

/** "0 to 10%" for the tenth with this index. */
export const rangeLabel = (slot) => `${slot * 10} to ${slot * 10 + 10}%`;

/** The tenth where the most viewers stopped, or null when nobody did. */
export function busiestLeave(leaves) {
  let best = -1;
  leaves.forEach((n, slot) => {
    if (n > 0 && (best < 0 || n > leaves[best])) best = slot;
  });
  return best < 0 ? null : best;
}