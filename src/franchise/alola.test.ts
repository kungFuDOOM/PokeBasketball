import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EVOLUTIONS, POKEMON, isRetired, monByDex } from '../data/pokemon';
import { RANKED_EXCLUDED, RANKED_LEGENDARIES, isLegendary, isRankedLegal } from '../multiplayer/shared/roster';
import { autoDraft } from '../season/team';
import { cpuPick, cpuTeamPick } from '../screens/draft';
import { championBannerHtml, regionCardHtml } from '../screens/hub';
import { strengthOf } from '../screens/strength';
import { badgeSvg } from '../ui/badges';
import { FINAL_MAX, FINAL_MIN, FINAL_STEPS, FINAL_STRENGTH_BONUS, finalMon } from './difficulty';
import { GYM_ROSTERS, gymRosters } from './gymRosters';
import { gymMonByDex } from './gymRatings';
import { cpuDraftPool, legendaryCap, lineupWithStar, regionRosters } from './kantoDraft';
import {
  fieldedMon, isFaScrub, isSignableFreeAgent, lineupOf, LEAGUE, advance, awardRegion, canAcquire, createFranchise, enterRegion, finishRookieDraft,
  loadFranchise, matchStrength, recordGame, regionOf, regionStatus, regionTitles, rookieOnClock, rookiePick, saveFranchise, seasonWeeks, sign,
  startRookieDraft, venueOf, weekGames, type Franchise,
} from './league';
import { GYMS_REV, HOENN, JOHTO, KALOS, ALOLA, KANTO, MAX_BOOST, REGIONS, SINNOH, UNOVA, inPool, isHeldBack, nextRegion, openRegionIds, poolMons, regionTeams } from './regions';
import alolaSql from '../../supabase/migrations/20261228_pokejam_mons_alola.sql?raw';
import type { Game } from '../game/game';

vi.stubGlobal('window', {});
const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
});
beforeEach(() => store.clear());

const GEN7 = Array.from({ length: 88 }, (_, i) => 722 + i);
const NEW_GEN7 = GEN7;
const LEGENDARY = [785, 786, 787, 788, 789, 790, 791, 792, 793, 794, 795, 796, 797, 798, 799, 800, 801, 802, 803, 804, 805, 806, 807, 808, 809];
const gen7 = (dex: number) => dex >= 722 && dex <= 809;
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const EXISTING = [KANTO, JOHTO, HOENN, SINNOH, UNOVA, KALOS];
const SUBSETS: string[][] = [[], ['johto'], ['hoenn'], ['sinnoh'], ['unova'], ['kalos'], ['johto', 'hoenn'], ['johto', 'hoenn', 'sinnoh'], ['johto', 'hoenn', 'sinnoh', 'unova'], ['johto', 'hoenn', 'sinnoh', 'unova', 'kalos']];
const ALL = ['johto', 'hoenn', 'sinnoh', 'unova', 'kalos', 'alola'];
/** Alakazam, Lucario, Charizard, Garchomp, Snorlax: 91. */
const TEAM = [65, 448, 6, 445, 143];

/** The franchise as `main.ts` creates it: the held-back Pokémon are not in the starting free agents. */
function kanto(unlocked: string[] = []): Franchise {
  const teams = [{ name: 'Me', abbr: 'MEE', color: '#3b6fd8', color2: '#16224a', human: true }, ...LEAGUE.map((t) => ({ ...t, human: false }))];
  const { rosters, leftovers } = autoDraft(teams, 10, undefined, poolMons(openRegionIds(unlocked)));
  const used = new Set([...rosters.flat(), ...leftovers].map((m) => m.dex));
  const f = createFranchise(teams, rosters, [...leftovers, ...POKEMON.filter((m) => !used.has(m.dex) && !isHeldBack(m.dex))]);
  if (unlocked.length) f.unlockedRegions = unlocked;
  return f;
}
const gymIds = (f: Franchise) => f.teams.filter((t) => t.gym).map((t) => t.id);
function finish(f: Franchise, beat: number[], champ: number) {
  for (const g of f.games) {
    const opp = g.home === 0 ? g.away : g.away === 0 ? g.home : -1;
    const w = opp >= 0 && beat.indexOf(opp) >= 0;
    g.score = opp < 0 ? [80, 70] : (g.home === 0) === w ? [90, 80] : [80, 90];
  }
  f.phase = 'done';
  f.week = seasonWeeks(f) + 2;
  f.champion = champ;
  awardRegion(f);
}
function rookieDraft(f: Franchise) {
  startRookieDraft(f);
  while (rookieOnClock(f)) rookiePick(f);
  finishRookieDraft(f, f.teams[0].roster[f.teams[0].roster.length - 1]);
}
const fakeGame = (score: [number, number]) => ({ score, cfg: { quarterLen: 60 }, quarter: 4, rosterOf: () => [] }) as unknown as Game;
function playWeek(f: Franchise, userWins: (opp: number) => boolean) {
  for (const g of weekGames(f).filter((x) => !x.score)) {
    const opp = g.home === 0 ? g.away : g.away === 0 ? g.home : -1;
    const homeWins = opp < 0 ? true : (g.home === 0) === userWins(opp);
    recordGame(f, g, fakeGame(homeWins ? [88, 80] : [80, 88]), [g.home, g.away], new Map());
  }
  advance(f);
}

/** Kanto to Kalos each won with every badge in one season; sitting in Kalos before its season's end. */
function inKalos(): Franchise {
  const f = kanto();
  for (const id of ['johto', 'hoenn', 'sinnoh', 'unova', 'kalos']) {
    finish(f, gymIds(f), 0);
    rookieDraft(f);
    expect(enterRegion(f, id)).toBe(true);
  }
  return f;
}
function alolaStart(): Franchise {
  const f = inKalos();
  finish(f, gymIds(f), 0);
  expect(regionStatus(f)).toMatchObject({ next: ALOLA, unlocked: true, canEnter: false });
  expect(enterRegion(f, 'alola')).toBe(false);
  rookieDraft(f);
  expect(regionStatus(f).canEnter).toBe(true);
  return f;
}


describe('Gen 7 Pokémon (#722-809)', () => {
  it('are all 88 in the game, with real cards', () => {
    const got = POKEMON.filter((m) => gen7(m.dex));
    expect(got.map((m) => m.dex)).toEqual(GEN7);
    for (const m of got) {
      expect(m.types.length, m.name).toBeGreaterThan(0);
      expect(m.ovr, m.name).toBeGreaterThan(30);
      expect(isRetired(m.dex), m.name).toBe(false);
    }
    expect(monByDex(722).name).toBe('Rowlet');
    expect(monByDex(809).name).toBe('Melmetal');
  });

  it('are all in the server list migration', () => {
    const rows = [...alolaSql.matchAll(/\((\d+),'(PG|SG|SF|PF|C)'\)/g)].map((m) => [Number(m[1]), m[2]]);
    expect(rows).toHaveLength(88);
    expect(rows).toEqual(GEN7.map((d) => [d, monByDex(d).pos]));
  });

  it('keep the legendary ceiling of the Kalos box legends, and are listed for Ranked', () => {
    expect(monByDex(791).ovr).toBe(92);
    expect(monByDex(792).ovr).toBe(92);
    for (const d of LEGENDARY) {
      expect(RANKED_LEGENDARIES, monByDex(d).name).toContain(d);
      expect(isRankedLegal(monByDex(d))).toBe(false);
      expect(monByDex(d).ovr, monByDex(d).name).toBeLessThanOrEqual(92);
    }
    for (const d of [791, 792, 794, 795, 805, 806, 809]) expect(RANKED_EXCLUDED).toContain(d);
    expect(Math.max(...POKEMON.map((m) => m.ovr))).toBe(97);
  });

  it('evolve along their real lines', () => {
    expect(EVOLUTIONS[722].to).toEqual([723]);
    expect(EVOLUTIONS[726].to).toEqual([727]);
    expect(EVOLUTIONS[790].to).toEqual([791, 792]);
    expect(EVOLUTIONS[808].to).toEqual([809]);
  });

  it('are in Quick Play and Social, which deal from the whole game', () => {
    expect(poolMons().filter((m) => gen7(m.dex))).toHaveLength(88);
  });
});

describe('Alola region data', () => {
  it('Ilima to Hapu with the Alola badges, then the Alola Elite Four & Champion Kukui', () => {
    expect(ALOLA).toMatchObject({ id: 'alola', index: 6, name: 'Alola', generation: 7, dex: [722, 809], lateFreeAgents: true, legendaries: LEGENDARY });
    expect(nextRegion(KALOS)).toBe(ALOLA);
    expect(nextRegion(ALOLA)).toBeUndefined();
    expect(ALOLA.gyms.map((g) => [g.leader, g.city, g.types.join('/'), g.badge])).toEqual([
      ['Ilima', 'Iki Town', 'Normal', 'Normalium'],
      ['Lana', 'Brooklet Hill', 'Water', 'Waterium'],
      ['Kiawe', 'Wela Volcano Park', 'Fire', 'Firium'],
      ['Mallow', 'Lush Jungle', 'Grass', 'Grassium'],
      ['Sophocles', 'Mount Hokulani', 'Electric', 'Electrium'],
      ['Acerola', 'Aether House', 'Ghost', 'Ghostium'],
      ['Nanu', 'Malie City', 'Dark', 'Darkinium'],
      ['Hapu', 'Vast Poni Canyon', 'Ground', 'Groundium'],
    ]);
    expect(ALOLA.finale).toMatchObject({ title: 'Alola Elite Four & Champion Kukui', leader: 'Hala · Olivia · Kahili · Molayne · Champion Kukui', elite: true });
    for (const t of regionTeams(ALOLA)) expect(Number.isInteger(t.boost) && t.boost >= 0 && t.boost <= MAX_BOOST, t.name).toBe(true);
    const names = REGIONS.flatMap((r) => regionTeams(r).map((t) => t.name));
    expect(new Set(names).size).toBe(names.length);
    const abbrs = REGIONS.flatMap((r) => regionTeams(r).map((t) => t.abbr));
    expect(new Set(abbrs).size).toBe(abbrs.length);
  });

  it('draws every Alola badge', () => {
    const neutral = badgeSvg('Nope', true);
    for (const b of ALOLA.gyms.map((g) => g.badge!)) {
      const svg = badgeSvg(b, true);
      expect(svg).toContain(`aria-label="${b} Badge"`);
      expect(svg.replace(`${b} Badge`, 'Nope Badge')).not.toBe(neutral);
    }
  });
});

describe('Alola fixed rosters', () => {
  const rosters = GYM_ROSTERS.alola;
  const teams = regionTeams(ALOLA);
  const five = (i: number) => lineupWithStar(rosters[i].map(gymMonByDex), teams[i].star).starters;

  it('are nine rosters of ten, the star first, no Pokémon on two teams, nothing newer than Gen 7', () => {
    expect(rosters).toHaveLength(9);
    expect(rosters.map((r) => r[0])).toEqual(teams.map((t) => t.star));
    expect(rosters.map((r) => new Set(r).size)).toEqual(Array(9).fill(10));
    expect(new Set(rosters.flat()).size).toBe(90);
    expect(rosters.flat().every((d) => d >= 1 && d <= 809)).toBe(true);
    expect(gymRosters(ALOLA).flat()).toHaveLength(90);
  });

  it('are on type, with the region\'s own legendaries inside each team\'s cap', () => {
    for (const [i, t] of teams.entries()) {
      for (const d of rosters[i]) expect(monByDex(d).types.some((ty) => t.types.includes(ty)), `${t.name}: ${monByDex(d).name}`).toBe(true);
      const legends = rosters[i].filter(isLegendary);
      expect(legends.length, t.name).toBeLessThanOrEqual(legendaryCap(t));
      for (const d of legends) expect(ALOLA.legendaries, t.name).toContain(d);
    }
    // Tapu Lele and Necrozma are on no team: no Alola gym or Elite type matches them both.
    expect(LEGENDARY.filter((d) => !rosters.flat().includes(d))).toEqual([786, 789, 790, 793, 794, 795, 796, 798, 800, 801, 802, 803, 804, 805, 808]);
  });

  it('start natural positions (+2 chemistry), each at 77 or better; Ground has no 77 point guard', () => {
    for (const i of rosters.keys()) {
      const f5 = five(i);
      expect(f5.map((m) => m.pos).sort(), teams[i].name).toEqual(['C', 'PF', 'PG', 'SF', 'SG']);
      expect(strengthOf(f5).chem, teams[i].name).toBe(2);
      expect(f5.map((m) => m.dex), teams[i].name).toContain(teams[i].star);
      for (const m of f5) expect(m.ovr, `${teams[i].name}: ${m.name}`).toBeGreaterThanOrEqual(teams[i].leader === 'Hapu' && m.dex === 51 ? 76 : 77);
    }
  });

  it('have gym-only Gen 7 ratings: the base cards (and so the draft) are untouched', () => {
    expect(gymMonByDex(773).ovr).toBeGreaterThan(monByDex(773).ovr);
    expect(poolMons(openRegionIds(ALL)).find((m) => m.dex === 773)!.ovr).toBe(monByDex(773).ovr);
    for (const r of EXISTING) expect(cpuDraftPool(r).filter((m) => gen7(m.dex))).toEqual([]);
  });

  const KALOS_RAMP = [97, 97, 98, 100, 102, 104, 107, 108, 110];
  const strengths = () => {
    const out = teams.map((t, i) => strengthOf(five(i), t.boost).total);
    const fin = five(8).map((m) => finalMon(ALOLA.index, ALOLA.finale.boost, m));
    out[8] = strengthOf(fin, ALOLA.finale.boost + FINAL_STRENGTH_BONUS[ALOLA.index]).total;
    return out;
  };

  it('play one step above Kalos at every badge against the 91 test team', () => {
    expect(strengthOf(TEAM.map(monByDex)).total).toBe(91);
    expect(strengths()).toEqual(KALOS_RAMP.map((v) => v + 1));
  });

  it('the Elite fields 96-98 cards and tops Alola\'s best gym by 1 to 3', () => {
    expect(FINAL_STEPS).toHaveLength(REGIONS.length);
    expect(FINAL_STRENGTH_BONUS).toHaveLength(REGIONS.length);
    for (const m of five(8)) {
      const shown = finalMon(ALOLA.index, ALOLA.finale.boost, m).ovr + ALOLA.finale.boost;
      expect(shown, m.name).toBeGreaterThanOrEqual(FINAL_MIN);
      expect(shown, m.name).toBeLessThanOrEqual(FINAL_MAX);
    }
    const s = strengths();
    const gap = s[8] - Math.max(...s.slice(0, 8));
    expect(gap).toBeGreaterThanOrEqual(1);
    expect(gap).toBeLessThanOrEqual(3);
  });
});

describe('the Alola franchise pool and free agency', () => {
  it('Alola mons are in the pool only when Alola is open', () => {
    for (const unlocked of SUBSETS) {
      const ids = openRegionIds(unlocked);
      expect(poolMons(ids).map((m) => m.dex).filter(gen7)).toEqual([]);
      for (const d of NEW_GEN7) expect(inPool(d, ids), `#${d}`).toBe(false);
    }
    expect(poolMons(openRegionIds(ALL)).filter((m) => gen7(m.dex))).toHaveLength(88);
  });

  it('a new franchise leaves the 88 Alola Pokémon out of free agency', () => {
    expect(NEW_GEN7.every(isHeldBack)).toBe(true);
    const have = new Set(Object.values(kanto().players).map((p) => p.dex));
    expect(NEW_GEN7.filter((d) => have.has(d))).toEqual([]);
  });

  it('free agency offers only first-stage scrubs from unlocked regions, Alola ones only once Alola is open', () => {
    const f = alolaStart();
    expect(f.freeAgents.filter((u) => gen7(f.players[u].dex))).toEqual([]);
    expect(enterRegion(f, 'alola')).toBe(true);
    const signable = f.freeAgents.filter((u) => isSignableFreeAgent(f, u)).map((u) => f.players[u].dex);
    const alola = signable.filter(gen7);
    expect(alola).toContain(734); // Yungoos
    expect(alola.length).toBeGreaterThan(5);
    const evolved = new Set(Object.values(EVOLUTIONS).flatMap((e) => e.to));
    for (const d of signable) {
      expect(evolved.has(d), monByDex(d).name).toBe(false);
      expect(isLegendary(d), monByDex(d).name).toBe(false);
      expect(isFaScrub(d), monByDex(d).name).toBe(true);
    }
    for (const d of [722, 725, 728, 727, 730, 750, 791, 809]) expect(isFaScrub(d), monByDex(d).name).toBe(false);
    const early = kanto();
    for (const d of alola) expect(inPool(d, openRegionIds(['johto', 'hoenn', 'sinnoh', 'unova', 'kalos']))).toBe(false);
    expect(early.freeAgents.map((u) => early.players[u].dex).filter((d) => alola.includes(d))).toEqual([]);
  });

  it('an old save holding an orphaned once-retired Pokémon still gets it in free agency on entering Alola', () => {
    const f = alolaStart();
    f.players.p9999 = { ...f.players[f.freeAgents[0]], uid: 'p9999', dex: 778 };
    expect(enterRegion(f, 'alola')).toBe(true);
    const onTeams = f.teams.flatMap((t) => t.roster.map((u) => f.players[u].dex));
    expect(onTeams.concat(f.freeAgents.map((u) => f.players[u].dex))).toContain(778);
  });
});

describe('unlocking and entering Alola', () => {
  it('needs all eight Kalos gym badges or the Kalos title', () => {
    const cases: [number[] | 'gyms', number, boolean][] = [[[], 1, false], [[], 0, true], ['gyms', 1, true], [[1, 2, 3, 4, 5, 6, 7, 9], 2, false]];
    for (const [beat, champ, unlocks] of cases) {
      const f = inKalos();
      finish(f, beat === 'gyms' ? gymIds(f) : beat, champ);
      expect(regionStatus(f).unlocked, `${beat} / ${champ}`).toBe(unlocks);
      expect((f.unlockedRegions ?? []).includes('alola')).toBe(unlocks);
    }
  });

  it('moves the league to Alola: the user team whole, the fixed rosters, every Alola Pokémon on a gym or in free agency', () => {
    const f = alolaStart();
    expect(text(regionCardHtml(f))).toContain('Enter Alola');
    expect(text(regionCardHtml(f))).toContain('Ilima to Hapu');
    const me = JSON.parse(JSON.stringify(f.teams[0]));
    expect(enterRegion(f, 'alola')).toBe(true);
    expect(regionOf(f)).toBe(ALOLA);
    expect(f.gymsRev).toBe(GYMS_REV);
    expect(f.teams[0]).toEqual(me);
    expect(f.teams.slice(1).map((t) => t.roster.map((u) => f.players[u].dex))).toEqual(GYM_ROSTERS.alola);
    expect(f.teams.slice(1).map((t) => t.boost)).toEqual(regionTeams(ALOLA).map((t) => t.boost));
    const refs = [...f.teams.flatMap((t) => t.roster), ...f.freeAgents];
    expect(new Set(refs).size).toBe(refs.length);
    const have = new Set(refs.map((u) => f.players[u].dex));
    for (const d of GEN7) expect(have.has(d), `#${d}`).toBe(true);
    expect(venueOf(f, 1)).toMatchObject({ venue: 'Iki Town Gym', logo: 'Normalium' });
    expect(venueOf(f, 9)).toMatchObject({ venue: 'Alola League', logo: 'Elite' });
    for (const t of f.teams.slice(1)) {
      const g = f.games.find((x) => (x.home === 0 && x.away === t.id) || (x.away === 0 && x.home === t.id))!;
      const fielded = lineupOf(f, t).starters.map((u) => fieldedMon(f, t, u));
      expect(matchStrength(f, g, t.id).total, t.name).toBe(strengthOf(fielded, t.boost! + (t.elite ? FINAL_STRENGTH_BONUS[ALOLA.index] : 0)).total);
    }
    expect(regionStatus(f).next).toBeUndefined();
    expect(regionCardHtml(f)).toBe('');
    const fa = f.freeAgents.find((u) => gen7(f.players[u].dex) && isSignableFreeAgent(f, u))!;
    expect(canAcquire(f, fa)).toBe(true);
    sign(f, f.teams[0].roster[0], fa);
    expect(f.teams[0].roster).toContain(fa);
  });

  it('an Alola title adds an Alola Champion banner and sends the next season back to Kanto', () => {
    const f = alolaStart();
    enterRegion(f, 'alola');
    saveFranchise(f);
    const g = loadFranchise()!;
    expect(g.region).toBe('alola');
    expect(g.teams.slice(1).map((t) => t.roster.map((u) => g.players[u].dex))).toEqual(GYM_ROSTERS.alola);
    while (g.phase !== 'done') playWeek(g, () => true);
    expect(g.champion).toBe(0);
    expect(regionTitles(g).map((t) => t.region.name)).toEqual(['Kanto', 'Johto', 'Hoenn', 'Sinnoh', 'Unova', 'Kalos', 'Alola']);
    expect(text(championBannerHtml(g))).toContain('Alola Champion Season 7');
    rookieDraft(g);
    expect(g.region).toBe('kanto');
    expect(g.teams.slice(1).map((t) => t.name)).toEqual(regionTeams(KANTO).map((t) => t.name));
    expect(g.news.join(' ')).toContain("The Alola teams' players are now free agents.");
  }, 60000);
});

// ---------- the earlier regions are exactly what they were before Alola ----------

const seeded = (n: number) => { let a = n; return () => { a = (a + 0x6d2b79f5) | 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const dexes = (ms: readonly { dex: number }[]) => ms.map((m) => m.dex);
const fnv = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16).padStart(8, '0'); };
const mkTeams = () => [{ name: 'Me', abbr: 'MEE', color: '#3b6fd8', color2: '#16224a', human: true }, ...LEAGUE.map((t) => ({ ...t, human: false }))];

function seededKanto(unlocked: string[]): Franchise {
  Math.random = seeded(7);
  const teams = mkTeams();
  const { rosters, leftovers } = autoDraft(teams, 10, undefined, poolMons(openRegionIds(unlocked)));
  const used = new Set([...rosters.flat(), ...leftovers].map((m) => m.dex));
  const f = createFranchise(teams, rosters, [...leftovers, ...POKEMON.filter((m) => !used.has(m.dex) && !isHeldBack(m.dex))]);
  if (unlocked.length) f.unlockedRegions = unlocked;
  return f;
}

function earlierRegionsSnapshot(): Record<string, unknown[]> {
  const out: Record<string, unknown[]> = {};
  const put = (group: string, key: string, value: unknown) => ((out[group] ??= []).push([key, value]));
  const real = Math.random;
  const kept = (d: number) => d <= 721 || d > 809;
  try {
    put('defs', 'gymsRev', GYMS_REV);
    put('defs', 'regions', EXISTING.map((r) => JSON.stringify(r)));
    put('defs', 'rosters', Object.fromEntries(EXISTING.map((r) => [r.id, GYM_ROSTERS[r.id]])));
    put('defs', 'final', [FINAL_STEPS.slice(0, 6), FINAL_STRENGTH_BONUS.slice(0, 6)]);
    put('cards', 'cards', JSON.stringify(POKEMON.filter((m) => kept(m.dex))));
    for (const r of EXISTING) {
      put('gymMons', r.id, gymRosters(r).map((t) => t.map((m) => `${m.dex}:${m.ovr}:${m.pos}`)));
      put('cpuPool', r.id, dexes(cpuDraftPool(r)).join(',') + '|' + cpuDraftPool(r).map((m) => m.ovr).join(','));
      put('regionRosters', r.id, regionRosters(r).map(dexes));
      put('regionRostersHeld', r.id, regionRosters(r, [25, 6, 445, 3, 149]).map(dexes));
      put('finalMon', r.id, gymRosters(r)[8].map((m) => { const x = finalMon(r.index, regionTeams(r)[8].boost, m); return `${x.ovr}:${JSON.stringify(x.r)}`; }));
    }
    for (const open of SUBSETS) {
      const ids = openRegionIds(open);
      const k = ids.join('+');
      const pool = poolMons(ids);
      put('pool', k, dexes(pool).join(','));
      put('inPool', k, POKEMON.filter((m) => kept(m.dex)).map((m) => (inPool(m.dex, ids) ? 1 : 0)).join(''));
      for (let s = 1; s <= 25; s++) {
        Math.random = seeded(s);
        const { rosters, leftovers } = autoDraft(mkTeams(), 10, undefined, pool);
        put('auto', `${k}:${s}`, [rosters.map(dexes), dexes(leftovers)]);
      }
      for (let s = 1; s <= 6; s++) {
        Math.random = seeded(100 + s);
        const ro: typeof pool = []; const ro2: typeof pool = []; const p1 = [...pool]; const p2 = [...pool];
        const a: number[] = []; const b: number[] = [];
        for (let i = 0; i < 10; i++) {
          const m = cpuPick(p1, ro, Math.random); p1.splice(p1.indexOf(m), 1); ro.push(m); a.push(m.dex);
          const n = cpuTeamPick(p2, ro2, Math.random); p2.splice(p2.indexOf(n), 1); ro2.push(n); b.push(n.dex);
        }
        put('picks', `${k}:${s}`, [a, b, Math.random()]);
      }
      const f = seededKanto(open);
      put('fa', k, f.freeAgents.map((u) => f.players[u].dex).join(','));
      put('players', k, Object.keys(f.players).length);
      put('teams', k, f.teams.map((t) => [t.name, t.boost, t.roster.map((u) => f.players[u].dex)]));
      Math.random = seeded(55);
      finish(f, [], 1);
      startRookieDraft(f);
      put('rookies', k, [f.rookies!.pool.map((u) => f.players[u].dex), f.rookies!.order, Math.random()]);
    }
    Math.random = seeded(3);
    const f = seededKanto([]);
    Math.random = seeded(3);
    for (const r of EXISTING) {
      if (r.index > 0) {
        finish(f, gymIds(f), 0);
        rookieDraft(f);
        expect(enterRegion(f, r.id)).toBe(true);
      }
      put('league', r.id, f.teams.slice(1).map((t) => {
        const g = f.games.find((x) => x.home === t.id || x.away === t.id)!;
        return [t.name, t.boost, t.roster.map((u) => f.players[u].dex), JSON.stringify(matchStrength(f, g, t.id)), JSON.stringify(venueOf(f, t.id))];
      }));
      put('leagueFa', r.id, f.freeAgents.length);
      put('leaguePlayers', r.id, Object.keys(f.players).length);
      put('news', r.id, f.news);
    }
    for (const upTo of [0, 3]) {
      const g = seededKanto([]);
      if (upTo) for (const r of EXISTING.slice(1)) { finish(g, gymIds(g), 0); rookieDraft(g); enterRegion(g, r.id); }
      g.gymsRev = 0;
      store.set('pokejam.franchise.v1', JSON.stringify(g));
      const h = loadFranchise()!;
      put('repair', String(upTo), [h.region, h.teams.map((t) => [t.name, t.boost, t.roster.map((u) => h.players[u].dex)])]);
    }
  } finally {
    Math.random = real;
  }
  return out;
}

/**
 * One digest per group of `earlierRegionsSnapshot`, taken on the code before Alola was added. A change in any of them
 * means a Kanto to Kalos draft, roster, strength, free agent or rookie result moved.
 */
const EARLIER_DIGESTS: Record<string, string> = {
  defs: 'f595ac30',
  cards: '0ed4bc84',
  gymMons: '6ad208e8',
  cpuPool: 'c6d76de7',
  regionRosters: 'd7890e7d',
  regionRostersHeld: 'ea87d991',
  finalMon: '1b0fb7d1',
  pool: '7059e9a4',
  inPool: 'd9c5b231',
  auto: '5300ea0a',
  picks: 'b44b6abe',
  fa: '51d5df9e',
  players: 'a68a36c8',
  teams: '6572503c',
  rookies: '5019c924',
  league: '66ba0743',
  leagueFa: 'b198422c',
  leaguePlayers: '9fa12548',
  news: '9b929f22',
  repair: '29610663',
};

describe('Kanto to Kalos are exactly what they were before Alola', () => {
  it('seeded drafts (the Franchise draft included), pools, gyms, free agents and leagues are unchanged', () => {
    const snap = earlierRegionsSnapshot();
    const actual = Object.fromEntries(Object.entries(snap).map(([g, v]) => [g, fnv(JSON.stringify(v))]));
    expect(actual).toEqual(EARLIER_DIGESTS);
    expect(Object.values(snap).reduce((n, v) => n + v.length, 0)).toBe(431);
  }, 180000);
});
