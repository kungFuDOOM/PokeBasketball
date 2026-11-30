import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POKEMON, POSITIONS, type Mon } from '../data/pokemon';
import { Game, chemistry } from '../game/game';
import { autoDraft } from '../season/team';
import { regionCardHtml } from '../screens/hub';
import { shownBoost, shownOvr } from '../screens/strength';
import { FINAL_MAX, FINAL_MIN, FINAL_STEPS, FINAL_STRENGTH_BONUS, finalMon, finalRating } from './difficulty';
import { shouldPlayMasterCutscene } from './moments';
import {
  LEAGUE, advance, bringBackKanto, createFranchise, enterRegion, finalWeek, gameConfig, loadFranchise, loadRegionProfile, regionOf,
  matchStrength, monOf, regionStatus, saveFranchise, teamDef, unlocksNext, type FTeam, type Franchise,
} from './league';
import { REGIONS, openRegionIds, poolMons } from './regions';

vi.stubGlobal('window', {});
const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
});
beforeEach(() => store.clear());

/** Every gym's starting-five cards, PG to C, in badge order. These are fixed: only the final opponents are tuned. */
const GYM_CARDS: Record<string, number[][]> = {
  'Kanto': [
    [86, 91, 93, 89, 84],
    [91, 84, 93, 96, 87],
    [87, 90, 98, 88, 90],
    [94, 88, 94, 93, 98],
    [97, 92, 99, 93, 92],
    [99, 87, 99, 97, 97],
    [96, 99, 99, 93, 99],
    [98, 98, 99, 98, 97],
  ],
  'Johto': [
    [91, 85, 89, 93, 91],
    [91, 91, 94, 91, 88],
    [86, 99, 87, 94, 99],
    [93, 91, 92, 97, 97],
    [93, 99, 89, 99, 98],
    [98, 96, 99, 98, 99],
    [99, 99, 99, 99, 99],
    [99, 99, 99, 99, 99],
  ],
  'Hoenn': [
    [94, 86, 90, 96, 94],
    [94, 95, 84, 97, 89],
    [90, 92, 93, 92, 99],
    [92, 91, 98, 99, 96],
    [99, 99, 88, 95, 99],
    [98, 99, 88, 98, 99],
    [99, 99, 99, 99, 99],
    [99, 99, 99, 99, 99],
  ],
  'Sinnoh': [
    [96, 88, 92, 97, 92],
    [93, 95, 89, 96, 90],
    [95, 95, 90, 99, 91],
    [92, 90, 99, 99, 98],
    [93, 94, 95, 99, 99],
    [99, 96, 99, 99, 99],
    [97, 99, 99, 99, 99],
    [99, 99, 99, 99, 99],
  ],
  'Kanto(return)': [
    [87, 92, 94, 90, 85],
    [92, 85, 94, 97, 88],
    [89, 92, 99, 90, 92],
    [96, 90, 96, 95, 99],
    [99, 94, 99, 95, 94],
    [99, 89, 99, 99, 99],
    [97, 99, 99, 94, 99],
    [99, 99, 99, 99, 99],
  ],
};
const LABELS = Object.keys(GYM_CARDS);

/** Every gym's Game strength, in badge order, as it was before this change. */
const GYM_STRENGTH: Record<string, number[]> = {
  'Kanto': [91, 92, 93, 95, 97, 99, 100, 101],
  'Johto': [92, 93, 95, 96, 98, 100, 103, 104],
  'Hoenn': [94, 94, 95, 97, 99, 101, 104, 105],
  'Sinnoh': [95, 95, 96, 98, 100, 102, 105, 106],
  'Kanto(return)': [92, 93, 95, 97, 99, 101, 101, 103],
};

/** A franchise seated in each league, and one back in Kanto after Sinnoh. */
function seated(label: string): Franchise {
  if (label !== 'Kanto(return)') return inLeague(REGIONS.findIndex((r) => r.name === label));
  const f = inLeague(3);
  bringBackKanto(f);
  f.region = 'kanto';
  return f;
}

/** What a CPU team's starting-five cards show, PG to C. */
function cards(f: Franchise, t: FTeam): number[] {
  const { def } = teamDef(f, t.id, false);
  return [...def.roster].sort((a, b) => POSITIONS.indexOf(a.pos) - POSITIONS.indexOf(b.pos)).map((m: Mon) => shownOvr(m, shownBoost(def)));
}
const eliteOf = (f: Franchise) => f.teams.find((t) => t.elite)!;
/** The Game strength on a team's matchup card. */
const strength = (f: Franchise, t: FTeam) => matchStrength(f, { week: 1, home: t.id, away: 0, score: null }, t.id).total;
const expectInBand = (five: number[]) => {
  for (const n of five) {
    expect(n).toBeGreaterThanOrEqual(FINAL_MIN);
    expect(n).toBeLessThanOrEqual(FINAL_MAX);
  }
};

describe('CPU ratings', () => {
  it('the final band is 96-98', () => {
    expect([FINAL_MIN, FINAL_MAX]).toEqual([96, 98]);
    expect(FINAL_STEPS).toHaveLength(REGIONS.length);
    for (let league = 0; league < REGIONS.length; league++) {
      for (let ovr = 40; ovr <= 99; ovr++) expectInBand([finalRating(league, ovr)]);
    }
  });

  it('a final player\'s card is never raised, so a weak reserve only gets the team bonus in play', () => {
    const weak = { ...POKEMON[0], ovr: 70 };
    const fielded = finalMon(0, 12, weak);
    expect(fielded.ovr).toBe(70);
    expect(fielded.r.sht).toBe(weak.r.sht + FINAL_STRENGTH_BONUS[0]);
  });

  for (const label of LABELS) {
    it(`${label}: every gym shows its fixed ratings and plays at its team boost`, () => {
      const f = seated(label);
      const gyms = f.teams.filter((t) => t.gym);
      expect(gyms.map((t) => cards(f, t))).toEqual(GYM_CARDS[label]);
      for (const t of gyms) {
        const { def, uidOf } = teamDef(f, t.id, false);
        expect(def.boost).toBe(t.boost);
        for (const m of def.roster) expect(m).toEqual(monOf(f, uidOf.get(m)!));
      }
    });

    it(`${label}: gym strengths are unchanged and the final is 1-3 above the strongest one`, () => {
      const f = seated(label);
      const gyms = f.teams.filter((t) => t.gym).map((t) => strength(f, t));
      expect(gyms).toEqual(GYM_STRENGTH[label]);
      const lead = strength(f, eliteOf(f)) - Math.max(...gyms);
      expect(lead).toBeGreaterThanOrEqual(1);
      expect(lead).toBeLessThanOrEqual(3);
    });

    it(`${label}: the final opponent shows 96-98 with spread and no 99`, () => {
      const f = seated(label);
      const five = cards(f, eliteOf(f));
      expectInBand(five);
      expect(Math.max(...five)).toBeLessThan(99);
      expect(new Set(five).size).toBeGreaterThan(1);
    });
  }

  it('level-ups and roster moves keep a final opponent at 98 or under', () => {
    const f = seated('Kanto');
    const elite = eliteOf(f);
    for (const u of elite.roster) f.players[u].bonus = { spd: 40, sht: 40, ins: 40, pas: 40, def: 40, blk: 40, reb: 40, hnd: 40 };
    expectInBand(cards(f, elite));
    // A gym's best player moves over.
    const gym = f.teams.find((t) => t.gym === 8)!;
    [elite.roster[0], gym.roster[0]] = [gym.roster[0], elite.roster[0]];
    delete elite.lineup;
    expect(Math.max(...cards(f, elite))).toBeLessThanOrEqual(FINAL_MAX);
  });

  it('the engine plays a final player at the rating the card shows', () => {
    const f = seated('Kanto');
    const elite = eliteOf(f);
    const { cfg } = gameConfig(f, { week: 1, home: elite.id, away: 1, score: null }, false, 1, 'pro');
    const players = new Game(cfg).players.filter((x) => x.team === 0);
    for (const p of players) {
      const { uidOf, def } = teamDef(f, elite.id, false);
      const fieldedAs = def.roster.find((m) => m.dex === p.mon.dex)!;
      const card = monOf(f, uidOf.get(fieldedAs)!);
      // Every rating moves with the card: what the shown OVR is above card OVR, plus chemistry and the final's bonus.
      const lift = shownOvr(fieldedAs, def.boost) - card.ovr + chemistry(def.roster) + FINAL_STRENGTH_BONUS[0];
      for (const k of Object.keys(p.r) as (keyof typeof p.r)[]) expect(p.r[k]).toBe(Math.max(20, Math.min(99, card.r[k] + lift)));
    }
  });

  it('an older save gets the final band on load without any other change to its CPU teams', () => {
    const f = franchise();
    saveFranchise(f);
    const g = loadFranchise()!;
    expect(g.teams.slice(1).map((t) => [t.boost, t.roster])).toEqual(f.teams.slice(1).map((t) => [t.boost, t.roster]));
    expectInBand(cards(g, eliteOf(g)));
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

  const gating: [string, number, boolean, boolean, boolean][] = [
    // label, badges, champion, unlocks, Master cutscene
    ['eight badges and the title', 8, true, true, true],
    ['eight badges only', 8, false, true, false],
    ['the title only', 7, true, true, false],
    ['neither', 7, false, false, false],
  ];
  for (const [label, badges, champ, unlocks, cutscene] of gating) {
    it(`PokeJam Master with ${label}: unlock ${unlocks}, cutscene ${cutscene}`, () => {
      const f = franchise();
      endSeason(f, badges, champ);
      expect(regionStatus(f).unlocked).toBe(unlocks);
      expect(shouldPlayMasterCutscene(f)).toBe(cutscene);
    });
  }

  it('the lock card names both ways in', () => {
    expect(regionCardHtml(franchise())).toContain('or win the Kanto playoff championship');
  });
});
