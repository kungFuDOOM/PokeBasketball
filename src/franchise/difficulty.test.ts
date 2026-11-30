import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POKEMON, type Mon } from '../data/pokemon';
import { autoDraft } from '../season/team';
import { regionCardHtml } from '../screens/hub';
import { shownBoost, shownOvr } from '../screens/strength';
import { CPU_CEILING, LEAGUE_BASE, TIER_STEP, limitedBoost, targetRating, tierOf } from './difficulty';
import { gymMonByDex } from './gymRatings';
import { gymRosters } from './gymRosters';
import { lineupWithStar } from './lineupStar';
import {
  LEAGUE, advance, boostOf, createFranchise, enterRegion, finalWeek, lineupOf, loadFranchise, loadRegionProfile, monOf, regionOf,
  regionStatus, saveFranchise, teamDef, unlocksNext, type Franchise,
} from './league';
import { REGIONS, openRegionIds, poolMons, regionTeams, type RegionDef } from './regions';

vi.stubGlobal('window', {});
const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
});
beforeEach(() => store.clear());

/** What each CPU team's starting-five cards show, in `regionTeams` order. */
const cards = (r: RegionDef): number[][] => regionTeams(r).map((t, i) =>
  lineupWithStar(gymRosters(r)[i].map((m) => gymMonByDex(m.dex)), t.star).starters.map((m: Mon) => shownOvr(m, shownBoost(t))));
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

/** Every card in the league, by region: [gym floor, gym ceiling, final floor, final ceiling]. */
const BOUNDS: Record<string, [number, number, number, number]> = {
  kanto: [65, 86, 77, 84],
  johto: [67, 86, 78, 87],
  hoenn: [69, 90, 80, 91],
  sinnoh: [73, 92, 85, 92],
};

describe('the league difficulty curve', () => {
  it('rises with every league and every tier', () => {
    LEAGUE_BASE.forEach((b, i) => i && expect(b).toBeGreaterThan(LEAGUE_BASE[i - 1]));
    TIER_STEP.forEach((s, i) => i && expect(s).toBeGreaterThan(TIER_STEP[i - 1]));
  });

  for (const r of REGIONS) {
    it(`${r.name}: ratings stay in bounds, near the target, with spread`, () => {
      const [gymLo, gymHi, eliteLo, eliteHi] = BOUNDS[r.id];
      cards(r).forEach((five, i) => {
        const t = regionTeams(r)[i];
        for (const n of five) {
          expect(n, t.name).toBeGreaterThanOrEqual(t.elite ? eliteLo : gymLo);
          expect(n, t.name).toBeLessThanOrEqual(t.elite ? eliteHi : gymHi);
          expect(n, t.name).toBeLessThanOrEqual(CPU_CEILING);
        }
        expect(Math.abs(avg(five) - targetRating(r.index, tierOf(t))), t.name).toBeLessThanOrEqual(0.5);
        expect(new Set(five).size, t.name).toBeGreaterThan(1);
      });
    });

    it(`${r.name}: the final opponent is harder than every gym`, () => {
      const all = cards(r).map(avg);
      expect(all[8]).toBeGreaterThan(Math.max(...all.slice(0, 8)));
    });
  }

  it('each slot is harder in each league than in the one before', () => {
    for (let i = 1; i < REGIONS.length; i++) {
      const prev = cards(REGIONS[i - 1]).map(avg);
      cards(REGIONS[i]).map(avg).forEach((a, k) => expect(a, `${REGIONS[i].name} ${k}`).toBeGreaterThan(prev[k]));
    }
  });

  it('the top tier is tough but not maxed', () => {
    const top = cards(REGIONS[3])[8];
    expect(avg(top)).toBeGreaterThanOrEqual(85);
    expect(avg(top)).toBeLessThanOrEqual(93);
    expect(Math.max(...top)).toBeLessThan(99);
  });

  it('level-ups and roster moves never push a CPU team past the ceiling, and the limit never raises one', () => {
    const f = franchise();
    for (const t of f.teams.slice(1)) {
      for (const u of t.roster) f.players[u].bonus = { spd: 40, sht: 40, ins: 40, pas: 40, def: 40, blk: 40, reb: 40, hnd: 40 };
      const five = lineupOf(f, t).starters.map((u) => monOf(f, u));
      for (const m of five) expect(shownOvr(m, boostOf(f, t)), t.name).toBeLessThanOrEqual(CPU_CEILING);
      expect(teamDef(f, t.id, false).def.boost).toBe(boostOf(f, t));
    }
    expect(limitedBoost(-9, 99, [gymMonByDex(26)])).toBe(-9);
  });

  it('an older save picks up the curve on load without losing its rosters', () => {
    const f = franchise();
    const rosters = f.teams.map((t) => [...t.roster]);
    for (const t of f.teams.slice(1)) t.boost = 12;
    saveFranchise(f);
    const g = loadFranchise()!;
    expect(g.teams.slice(1).map((t) => t.boost)).toEqual(LEAGUE.map((t) => t.boost));
    expect(g.teams.map((t) => t.roster)).toEqual(rosters);
  });
});

function franchise(): Franchise {
  const teams = [{ name: 'Me', abbr: 'MEE', color: '#3b6fd8', color2: '#16224a', human: true }, ...LEAGUE.map((t) => ({ ...t, human: false }))];
  const { rosters, leftovers } = autoDraft(teams, 10, undefined, poolMons(openRegionIds()));
  const used = new Set([...rosters.flat(), ...leftovers]);
  return createFranchise(teams, rosters, [...leftovers, ...POKEMON.filter((m) => !used.has(m))]);
}

/** Plays the final week on paper: the user beats `badges` gyms, then wins or loses the final, through `advance`. */
function endSeason(f: Franchise, badges: number, userWins: boolean) {
  const gyms = f.teams.filter((t) => t.gym).slice(0, badges).map((t) => t.id);
  for (const g of f.games) {
    const opp = g.home === 0 ? g.away : g.away === 0 ? g.home : -1;
    const won = gyms.includes(opp);
    g.score = opp < 0 ? [80, 70] : (g.home === 0) === won ? [90, 80] : [80, 90];
  }
  f.phase = 'playoffs';
  f.week = finalWeek(f);
  f.games.push({ week: f.week, home: 0, away: 1, score: userWins ? [90, 80] : [80, 90], round: 'final' });
  advance(f);
}

/** A franchise at the start of a season in league `index`, having come up the chain by playoff titles. */
function inLeague(index: number): Franchise {
  const f = franchise();
  for (let i = 1; i <= index; i++) {
    endSeason(f, 0, true);
    Object.assign(f, { season: f.season + 1, phase: 'season', week: 1, champion: undefined });
    f.games = f.games.filter((g) => !g.round).map((g) => ({ ...g, score: null }));
    expect(enterRegion(f, REGIONS[i].id)).toBe(true);
  }
  return f;
}

describe('unlocking the next league', () => {
  it('needs eight badges or the playoff championship', () => {
    expect(unlocksNext(8, false)).toBe(true);
    expect(unlocksNext(0, true)).toBe(true);
    expect(unlocksNext(7, false)).toBe(false);
  });

  for (const from of [0, 1, 2]) {
    const next = REGIONS[from + 1];
    const cases: [string, number, boolean, boolean][] = [
      ['eight badges and the title', 8, true, true],
      ['eight badges without the title', 8, false, true],
      ['the playoff championship with 3 badges', 3, true, true],
      ['losing the playoffs with 7 badges', 7, false, false],
    ];
    for (const [label, badges, champ, unlocks] of cases) {
      it(`${REGIONS[from].name} to ${next.name}: ${label} ${unlocks ? 'unlocks it' : 'does not'}`, () => {
        const f = inLeague(from);
        endSeason(f, badges, champ);
        expect(regionOf(f)).toBe(REGIONS[from]);
        expect(regionStatus(f)).toMatchObject({ next, unlocked: unlocks });
        saveFranchise(f);
        expect(loadRegionProfile().includes(next.id)).toBe(unlocks);
        expect(loadFranchise()!.unlockedRegions!.includes(next.id)).toBe(unlocks);
      });
    }
  }

  it('the lock card names both ways in', () => {
    expect(regionCardHtml(franchise())).toContain('or win the Kanto playoff championship');
  });
});
