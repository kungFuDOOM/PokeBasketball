// CPU difficulty for each league's final opponent (the Elite Four & Champion). Gyms are not touched here: every team's
// `boost` lives in `regions.ts` (plus the return-to-Kanto bump), and gyms play at it as is. A final team's cards would
// all reach 99 that way, so each of its players is fielded a little lower, to land in the band below with that boost. Level-ups and
// roster moves go through the same table, so a final player's card never goes past the top of the band. A separate team
// bonus keeps each final's Game strength above its league's gyms.
import type { Mon } from '../data/pokemon';

/** The card ratings a final opponent's starters show. */
export const FINAL_MIN = 96;
export const FINAL_MAX = 98;

/**
 * By league index (Kanto, Johto, Hoenn, Sinnoh, Unova, Kalos, Alola): the card OVR from which a final player is rated one above
 * `FINAL_MIN`, and from which they are rated `FINAL_MAX`. Everyone else is rated `FINAL_MIN`.
 */
export const FINAL_STEPS: readonly (readonly [number, number])[] = [[92, 94], [92, 94], [90, 93], [90, 92], [88, 90], [88, 90], [88, 90]];

/**
 * By league index: the final team's own lineup bonus, on top of its `boost`. It counts in Game strength and in play but not
 * on the player cards, and puts each final 1-3 above its league's strongest gym (Kanto's also covers the return to Kanto).
 */
export const FINAL_STRENGTH_BONUS: readonly number[] = [5, 7, 8, 8, 10, 10, 11];

export function finalRating(league: number, ovr: number): number {
  const [mid, top] = FINAL_STEPS[league];
  return ovr >= top ? FINAL_MAX : ovr >= mid ? FINAL_MIN + 1 : FINAL_MIN;
}

/**
 * A final team's player as fielded. Card OVR is lowered so that with the team's own `boost` added it comes to
 * `finalRating` (never raised, so a weak bench player is not lifted past where that boost takes them). The ratings the
 * engine plays move by the same cut plus `FINAL_STRENGTH_BONUS`. Pass the player's current card, level-ups included.
 */
export function finalMon(league: number, boost: number, m: Mon): Mon {
  const cut = Math.min(0, finalRating(league, m.ovr) - m.ovr - boost);
  const lift = cut + FINAL_STRENGTH_BONUS[league];
  const r = { ...m.r };
  for (const k of Object.keys(r) as (keyof typeof r)[]) r[k] += lift;
  return { ...m, ovr: m.ovr + cut, r };
}
