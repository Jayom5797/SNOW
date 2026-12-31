/** Shot schedule shared by the arena renderer and the sound effects, so they stay in sync. */

export type ArenaVariant = 'intro' | 'enter' | 'action' | 'chaos' | 'skill' | 'finale';

export const WEAPONS = ['RIFLE', 'SHOTGUN', 'SNIPER'];

export function arenaVariant(index: number, total: number): ArenaVariant {
  if (index === 0) return 'intro';
  if (index === total - 1) return 'finale';
  const middle: ArenaVariant[] = ['enter', 'action', 'chaos', 'skill'];
  return middle[(index - 1) % middle.length];
}

/** Gunshot times in seconds from the scene start. */
export function arenaShots(variant: ArenaVariant, duration: number): number[] {
  const interval = { intro: 0, enter: 1.4, action: 0.42, chaos: 0.19, skill: 0.55, finale: 0.3 }[variant];
  if (!interval) return [];
  const start = variant === 'enter' ? duration * 0.55 : 0.5;
  const end = variant === 'finale' ? duration * 0.43 : duration - 0.15;
  const shots: number[] = [];
  for (let t = start, i = 0; t < end; i++) {
    shots.push(Math.round(t * 1000) / 1000);
    // Burst rhythm: a short pause after every fifth shot.
    t += interval * (i % 5 === 4 ? 2.6 : 1);
  }
  return shots;
}
