// The one difficulty curve for every league's CPU teams (gyms and final opponent). A team's card rating is each
// Pokémon's card OVR plus one team-wide offset, so the gaps between teammates stay as their cards have them. The offset
// (`boost`, usually negative) is whatever puts the team's fixed starting five at the curve's target average. Playoff
// opponents are these same teams, with no extra playoff boost. Tune difficulty here, never per team or per league.
import type { Mon } from '../data/pokemon';
import { gymMonByDex } from './gymRatings';
import { GYM_ROSTERS } from './gymRosters';
import { lineupWithStar } from './lineupStar';

/** Starting-five average card rating for gym 1, by league index (Kanto, Johto, Hoenn, Sinnoh). */
export const LEAGUE_BASE: readonly number[] = [72, 74, 77, 80];
/** Added to the league's base: gyms 1-8 in badge order, then the final opponent (Elite Four & Champion). */
export const TIER_STEP: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7, 9];
/** The tier index of a region's final opponent in `TIER_STEP`. */
export const ELITE_TIER = 8;
/** No CPU gym or final player is ever rated above this, level-ups included. */
export const CPU_CEILING = 93;
/** How far level-ups and roster moves may lift a CPU five's average above its curve target. */
export const LEVEL_ROOM = 2;

export const tierOf = (t: { gym?: number; elite?: boolean }): number => (t.elite ? ELITE_TIER : (t.gym ?? 1) - 1);

export const targetRating = (league: number, tier: number): number => LEAGUE_BASE[league] + TIER_STEP[tier];

const average = (mons: readonly Mon[]) => mons.reduce((a, m) => a + m.ovr, 0) / mons.length;

/** The team's offset, from its fixed roster (`gymRosters.ts`) before any level-ups. */
export function curveBoost(regionId: string, league: number, tier: number, star?: number): number {
  const five = lineupWithStar(GYM_ROSTERS[regionId][tier].map(gymMonByDex), star).starters;
  return Math.round(targetRating(league, tier) - average(five));
}

/**
 * The offset a CPU team actually plays at with the players it holds now: its own (`boost`), lowered when level-ups or
 * roster moves would carry its starters' average more than `LEVEL_ROOM` over the target, or anyone over `CPU_CEILING`.
 * It never raises a team.
 */
export function limitedBoost(boost: number, target: number, starters: readonly Mon[], all: readonly Mon[] = starters): number {
  return Math.min(boost, Math.floor(target + LEVEL_ROOM - average(starters)), CPU_CEILING - Math.max(...all.map((m) => m.ovr)));
}
