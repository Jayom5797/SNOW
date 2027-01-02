/**
 * The default choice of kit parts for a film of a given length. The same rule runs in the worker
 * (film-infra/worker/director.mjs defaultChoice) when a film is made without saved choices; keep the two in step.
 * 1. The best part of every kind the kit has, so a kit with 10 pictures, 3 models and 2 diagrams gets at least one of each.
 * 2. Then the rest by score, with no kind taking more than about 40 % of the shots, until the film has room for no more.
 */
export interface ChoicePart {
  id: string;
  kind: string;
  score: number;
  status: string;
  emptyState?: boolean;
}

const SHOT_KINDS = ['picture', 'screen', 'model', 'diagram', 'fact', 'point-set', 'svg-path'];

/** Shots a film has room for: one about every 8 seconds (director.mjs maxChapters). */
export const shotRoom = (durationSec: number) => Math.max(4, Math.round(durationSec / 8));

export function defaultChoice(parts: ChoicePart[], durationSec: number): string[] {
  const room = shotRoom(durationSec) + 2;
  const cap = Math.max(2, Math.ceil(room * 0.4));
  const ready = parts.filter((c) => c.status === 'ready' && SHOT_KINDS.includes(c.kind) && !c.emptyState);
  const byScore = (a: ChoicePart, b: ChoicePart) => (b.score ?? 0) - (a.score ?? 0);
  const chosen: ChoicePart[] = [];
  const count: Record<string, number> = {};
  const take = (c: ChoicePart) => {
    chosen.push(c);
    count[c.kind] = (count[c.kind] ?? 0) + 1;
  };
  for (const kind of SHOT_KINDS) {
    const best = ready.filter((c) => c.kind === kind).sort(byScore)[0];
    if (best) take(best);
  }
  for (const c of ready.slice().sort(byScore)) {
    if (chosen.length >= room) break;
    if (chosen.includes(c) || (count[c.kind] ?? 0) >= cap) continue;
    take(c);
  }
  const palette = parts.find((c) => c.kind === 'palette' && c.status === 'ready');
  return [...chosen.map((c) => c.id), ...(palette ? [palette.id] : [])];
}
