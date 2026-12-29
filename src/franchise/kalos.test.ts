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
import kalosSql from '../../supabase/migrations/20261227_pokejam_mons_kalos.sql?raw';
import type { Game } from '../game/game';

vi.stubGlobal('window', {});
const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
});
beforeEach(() => store.clear());

const GEN6 = Array.from({ length: 72 }, (_, i) => 650 + i);
/** Tyrantrum was in the game before Kalos. */
const ALREADY_IN = [697];
const NEW_GEN6 = GEN6.filter((d) => !ALREADY_IN.includes(d));
const LEGENDARY = [716, 717, 718, 719, 720, 721];
const gen6 = (dex: number) => dex >= 650 && dex <= 721;
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const EXISTING = [KANTO, JOHTO, HOENN, SINNOH, UNOVA];
const SUBSETS: string[][] = [[], ['johto'], ['hoenn'], ['sinnoh'], ['unova'], ['johto', 'hoenn'], ['johto', 'hoenn', 'sinnoh'], ['johto', 'hoenn', 'sinnoh', 'unova']];
const ALL = ['johto', 'hoenn', 'sinnoh', 'unova', 'kalos'];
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

/** Kanto to Unova each won with every badge in one season; sitting in Unova before its season's end. */
function inUnova(): Franchise {
  const f = kanto();
  for (const id of ['johto', 'hoenn', 'sinnoh', 'unova']) {
    finish(f, gymIds(f), 0);
    rookieDraft(f);
    expect(enterRegion(f, id)).toBe(true);
  }
  return f;
}
function kalosStart(): Franchise {
  const f = inUnova();
  finish(f, gymIds(f), 0);
  expect(regionStatus(f)).toMatchObject({ next: KALOS, unlocked: true, canEnter: false });
  expect(enterRegion(f, 'kalos')).toBe(false);
  rookieDraft(f);
  expect(regionStatus(f).canEnter).toBe(true);
  return f;
}

describe('Gen 6 Pokémon (#650-721)', () => {
  it('are all 72 in the game, with real cards', () => {
    const got = POKEMON.filter((m) => gen6(m.dex));
    expect(got.map((m) => m.dex)).toEqual(GEN6);
    for (const m of got) {
      expect(m.types.length, m.name).toBeGreaterThan(0);
      expect(m.ovr, m.name).toBeGreaterThan(30);
      expect(isRetired(m.dex), m.name).toBe(false);
    }
    expect(monByDex(650).name).toBe('Chespin');
    expect(monByDex(721).name).toBe('Volcanion');
  });

  it('are all in the server list migration', () => {
    const rows = [...kalosSql.matchAll(/\((\d+),'(PG|SG|SF|PF|C)'\)/g)].map((m) => [Number(m[1]), m[2]]);
    expect(rows).toHaveLength(72);
    expect(rows).toEqual(GEN6.map((d) => [d, monByDex(d).pos]));
  });

  it('keep the legendary ceiling of the Unova dragons, and are listed for Ranked', () => {
    expect(LEGENDARY.map((d) => monByDex(d).ovr)).toEqual([92, 92, 91, 84, 84, 86]);
    for (const d of LEGENDARY) {
      expect(RANKED_LEGENDARIES, monByDex(d).name).toContain(d);
      expect(isRankedLegal(monByDex(d))).toBe(false);
    }
    for (const d of [716, 717, 718]) expect(RANKED_EXCLUDED).toContain(d);
    expect(Math.max(...POKEMON.map((m) => m.ovr))).toBe(97);
  });

  it('evolve along their real lines, and Eevee gains Sylveon', () => {
    expect(EVOLUTIONS[650].to).toEqual([651]);
    expect(EVOLUTIONS[657].to).toEqual([658]);
    expect(EVOLUTIONS[696].to).toEqual([697]);
    expect(EVOLUTIONS[133].to).toContain(700);
  });

  it('are in Quick Play and Social, which deal from the whole game', () => {
    expect(poolMons().filter((m) => gen6(m.dex))).toHaveLength(72);
  });
});

describe('Kalos region data', () => {
  it('Viola to Wulfric with the Kalos badges, then the Kalos Elite Four & Champion Diantha', () => {
    expect(KALOS).toMatchObject({ id: 'kalos', index: 5, name: 'Kalos', generation: 6, dex: [650, 721], lateFreeAgents: true, open: [697], legendaries: LEGENDARY });
    expect(nextRegion(UNOVA)).toBe(KALOS);
    expect(nextRegion(KALOS)).toBe(ALOLA);
    expect(KALOS.gyms.map((g) => [g.leader, g.city, g.types.join('/'), g.badge])).toEqual([
      ['Viola', 'Santalune City', 'Bug', 'Bug'],
      ['Grant', 'Cyllage City', 'Rock', 'Cliff'],
      ['Korrina', 'Shalour City', 'Fighting', 'Rumble'],
      ['Ramos', 'Coumarine City', 'Grass', 'Plant'],
      ['Clemont', 'Lumiose City', 'Electric', 'Voltage'],
      ['Valerie', 'Laverre City', 'Fairy', 'Fairy'],
      ['Olympia', 'Anistar City', 'Psychic', 'Psychic'],
      ['Wulfric', 'Snowbelle City', 'Ice', 'Iceberg'],
    ]);
    expect(KALOS.finale).toMatchObject({ title: 'Kalos Elite Four & Champion Diantha', leader: 'Malva · Siebold · Wikstrom · Drasna · Champion Diantha', elite: true });
    for (const t of regionTeams(KALOS)) expect(Number.isInteger(t.boost) && t.boost >= 0 && t.boost <= MAX_BOOST, t.name).toBe(true);
    const names = REGIONS.flatMap((r) => regionTeams(r).map((t) => t.name));
    expect(new Set(names).size).toBe(names.length);
    const abbrs = REGIONS.flatMap((r) => regionTeams(r).map((t) => t.abbr));
    expect(new Set(abbrs).size).toBe(abbrs.length);
  });

  it('draws every Kalos badge', () => {
    const neutral = badgeSvg('Nope', true);
    for (const b of KALOS.gyms.map((g) => g.badge!)) {
      const svg = badgeSvg(b, true);
      expect(svg).toContain(`aria-label="${b} Badge"`);
      expect(svg.replace(`${b} Badge`, 'Nope Badge')).not.toBe(neutral);
    }
  });
});

describe('Kalos fixed rosters', () => {
  const rosters = GYM_ROSTERS.kalos;
  const teams = regionTeams(KALOS);
  const five = (i: number) => lineupWithStar(rosters[i].map(gymMonByDex), teams[i].star).starters;

  it('are nine rosters of ten, the star first, no Pokémon on two teams, nothing newer than Gen 6', () => {
    expect(rosters).toHaveLength(9);
    expect(rosters.map((r) => r[0])).toEqual(teams.map((t) => t.star));
    expect(rosters.map((r) => new Set(r).size)).toEqual(Array(9).fill(10));
    expect(new Set(rosters.flat()).size).toBe(90);
    expect(rosters.flat().every((d) => d >= 1 && d <= 721)).toBe(true);
    expect(gymRosters(KALOS).flat()).toHaveLength(90);
  });

  it('are on type, with the region\'s own legendaries inside each team\'s cap', () => {
    for (const [i, t] of teams.entries()) {
      for (const d of rosters[i]) expect(monByDex(d).types.some((ty) => t.types.includes(ty)), `${t.name}: ${monByDex(d).name}`).toBe(true);
      const legends = rosters[i].filter(isLegendary);
      expect(legends.length, t.name).toBeLessThanOrEqual(legendaryCap(t));
      for (const d of legends) expect(KALOS.legendaries, t.name).toContain(d);
    }
    // Yveltal is on no team: none of them drafts Dark or Flying legendaries.
    expect(LEGENDARY.filter((d) => !rosters.flat().includes(d))).toEqual([717]);
    // Gen 6 in each team, the Elite last (older Pokémon fill the types Kalos is thin in).
    expect(rosters.map((r) => r.filter(gen6).length)).toEqual([3, 8, 3, 9, 3, 10, 5, 2, 9]);
  });

  it('start natural positions (+2 chemistry), each at 77 or better; Fighting has no point guard', () => {
    for (const i of rosters.keys()) {
      const f5 = five(i);
      const covered = teams[i].leader === 'Korrina';
      expect(f5.map((m) => m.pos).sort(), teams[i].name).toEqual(covered ? ['C', 'PF', 'SF', 'SG', 'SG'] : ['C', 'PF', 'PG', 'SF', 'SG']);
      expect(strengthOf(f5).chem, teams[i].name).toBe(covered ? 0 : 2);
      expect(f5.map((m) => m.dex), teams[i].name).toContain(teams[i].star);
      for (const m of f5) expect(m.ovr, `${teams[i].name}: ${m.name}`).toBeGreaterThanOrEqual(77);
    }
  });

  it('have gym-only Gen 6 ratings: the base cards (and so the draft) are untouched', () => {
    expect(gymMonByDex(652).ovr).toBe(91);
    expect(monByDex(652).ovr).toBe(86);
    expect(poolMons(openRegionIds(ALL)).find((m) => m.dex === 652)!.ovr).toBe(86);
    for (const r of EXISTING) expect(cpuDraftPool(r).filter((m) => gen6(m.dex) && m.dex !== 697)).toEqual([]);
  });

  const UNOVA_RAMP = [96, 96, 97, 99, 101, 103, 106, 107, 109];
  const strengths = () => {
    const out = teams.map((t, i) => strengthOf(five(i), t.boost).total);
    const fin = five(8).map((m) => finalMon(KALOS.index, KALOS.finale.boost, m));
    out[8] = strengthOf(fin, KALOS.finale.boost + FINAL_STRENGTH_BONUS[KALOS.index]).total;
    return out;
  };

  it('play one step above Unova at every badge against the 91 test team', () => {
    expect(strengthOf(TEAM.map(monByDex)).total).toBe(91);
    expect(strengths()).toEqual(UNOVA_RAMP.map((v) => v + 1));
  });

  it('the Elite fields 96-98 cards and tops Kalos\'s best gym by 1 to 3', () => {
    expect(FINAL_STEPS).toHaveLength(REGIONS.length);
    expect(FINAL_STRENGTH_BONUS).toHaveLength(REGIONS.length);
    for (const m of five(8)) {
      const shown = finalMon(KALOS.index, KALOS.finale.boost, m).ovr + KALOS.finale.boost;
      expect(shown, m.name).toBeGreaterThanOrEqual(FINAL_MIN);
      expect(shown, m.name).toBeLessThanOrEqual(FINAL_MAX);
    }
    const s = strengths();
    const gap = s[8] - Math.max(...s.slice(0, 8));
    expect(gap).toBeGreaterThanOrEqual(1);
    expect(gap).toBeLessThanOrEqual(3);
  });
});

describe('the Kalos franchise pool and free agency', () => {
  it('Kalos mons are in the pool only when Kalos is open; Tyrantrum always is', () => {
    for (const unlocked of SUBSETS) {
      const ids = openRegionIds(unlocked);
      expect(poolMons(ids).map((m) => m.dex).filter(gen6)).toEqual(ALREADY_IN);
      for (const d of NEW_GEN6) expect(inPool(d, ids), `#${d}`).toBe(false);
    }
    expect(poolMons(openRegionIds(ALL)).filter((m) => gen6(m.dex))).toHaveLength(72);
  });

  it('a new franchise leaves the 71 new Kalos Pokémon out of free agency', () => {
    expect(NEW_GEN6.every(isHeldBack)).toBe(true);
    expect(isHeldBack(697)).toBe(false);
    const have = new Set(Object.values(kanto().players).map((p) => p.dex));
    expect(NEW_GEN6.filter((d) => have.has(d))).toEqual([]);
  });

  it('free agency offers only first-stage scrubs from unlocked regions, Kalos ones only once Kalos is open', () => {
    const f = kalosStart();
    expect(f.freeAgents.filter((u) => gen6(f.players[u].dex) && f.players[u].dex !== 697)).toEqual([]);
    expect(enterRegion(f, 'kalos')).toBe(true);
    const signable = f.freeAgents.filter((u) => isSignableFreeAgent(f, u)).map((u) => f.players[u].dex);
    const kalos = signable.filter(gen6);
    expect(kalos).toContain(659); // Bunnelby
    expect(kalos.length).toBeGreaterThan(5);
    const evolved = new Set(Object.values(EVOLUTIONS).flatMap((e) => e.to));
    for (const d of signable) {
      expect(evolved.has(d), monByDex(d).name).toBe(false);
      expect(isLegendary(d), monByDex(d).name).toBe(false);
      expect(isFaScrub(d), monByDex(d).name).toBe(true);
    }
    // Stars, starters, evolved forms and legendaries are not for sale.
    for (const d of [650, 653, 656, 658, 660, 697, 704, 716, 721]) expect(isFaScrub(d), monByDex(d).name).toBe(false);
    // The same Kalos scrubs stay locked for a franchise that has not unlocked Kalos.
    const early = kanto();
    for (const d of kalos) expect(inPool(d, openRegionIds(['johto', 'hoenn', 'sinnoh', 'unova']))).toBe(false);
    expect(early.freeAgents.map((u) => early.players[u].dex).filter((d) => kalos.includes(d))).toEqual([]);
  });

  it('an old save holding an orphaned once-retired Pokémon still gets it in free agency on entering Kalos', () => {
    const f = kalosStart();
    f.players.p9999 = { ...f.players[f.freeAgents[0]], uid: 'p9999', dex: 700 };
    expect(enterRegion(f, 'kalos')).toBe(true);
    const onTeams = f.teams.flatMap((t) => t.roster.map((u) => f.players[u].dex));
    expect(onTeams.concat(f.freeAgents.map((u) => f.players[u].dex))).toContain(700);
  });
});

describe('unlocking and entering Kalos', () => {
  it('needs all eight Unova gym badges or the Unova title', () => {
    const cases: [number[] | 'gyms', number, boolean][] = [[[], 1, false], [[], 0, true], ['gyms', 1, true], [[1, 2, 3, 4, 5, 6, 7, 9], 2, false]];
    for (const [beat, champ, unlocks] of cases) {
      const f = inUnova();
      finish(f, beat === 'gyms' ? gymIds(f) : beat, champ);
      expect(regionStatus(f).unlocked, `${beat} / ${champ}`).toBe(unlocks);
      expect((f.unlockedRegions ?? []).includes('kalos')).toBe(unlocks);
    }
  });

  it('moves the league to Kalos: the user team whole, the fixed rosters, every Kalos Pokémon on a gym or in free agency', () => {
    const f = kalosStart();
    expect(text(regionCardHtml(f))).toContain('Enter Kalos');
    expect(text(regionCardHtml(f))).toContain('Viola to Wulfric');
    const me = JSON.parse(JSON.stringify(f.teams[0]));
    expect(enterRegion(f, 'kalos')).toBe(true);
    expect(regionOf(f)).toBe(KALOS);
    expect(f.gymsRev).toBe(GYMS_REV);
    expect(f.teams[0]).toEqual(me);
    expect(f.teams.slice(1).map((t) => t.roster.map((u) => f.players[u].dex))).toEqual(GYM_ROSTERS.kalos);
    expect(f.teams.slice(1).map((t) => t.boost)).toEqual(regionTeams(KALOS).map((t) => t.boost));
    const refs = [...f.teams.flatMap((t) => t.roster), ...f.freeAgents];
    expect(new Set(refs).size).toBe(refs.length);
    const have = new Set(refs.map((u) => f.players[u].dex));
    for (const d of GEN6) expect(have.has(d), `#${d}`).toBe(true);
    expect(venueOf(f, 1)).toMatchObject({ venue: 'Santalune City Gym', logo: 'Bug' });
    expect(venueOf(f, 9)).toMatchObject({ venue: 'Kalos League', logo: 'Elite' });
    for (const t of f.teams.slice(1)) {
      const g = f.games.find((x) => (x.home === 0 && x.away === t.id) || (x.away === 0 && x.home === t.id))!;
      const fielded = lineupOf(f, t).starters.map((u) => fieldedMon(f, t, u));
      expect(matchStrength(f, g, t.id).total, t.name).toBe(strengthOf(fielded, t.boost! + (t.elite ? FINAL_STRENGTH_BONUS[KALOS.index] : 0)).total);
    }
    expect(regionStatus(f)).toMatchObject({ next: ALOLA, unlocked: false, canEnter: false });
    const fa = f.freeAgents.find((u) => gen6(f.players[u].dex) && isSignableFreeAgent(f, u))!;
    expect(canAcquire(f, fa)).toBe(true);
    sign(f, f.teams[0].roster[0], fa);
    expect(f.teams[0].roster).toContain(fa);
  });

  it('a Kalos title adds a Kalos Champion banner and unlocks Alola; the league stays in Kalos', () => {
    const f = kalosStart();
    enterRegion(f, 'kalos');
    saveFranchise(f);
    const g = loadFranchise()!;
    expect(g.region).toBe('kalos');
    expect(g.teams.slice(1).map((t) => t.roster.map((u) => g.players[u].dex))).toEqual(GYM_ROSTERS.kalos);
    while (g.phase !== 'done') playWeek(g, () => true);
    expect(g.champion).toBe(0);
    expect(regionTitles(g).map((t) => t.region.name)).toEqual(['Kanto', 'Johto', 'Hoenn', 'Sinnoh', 'Unova', 'Kalos']);
    expect(text(championBannerHtml(g))).toContain('Kalos Champion Season 6');
    rookieDraft(g);
    expect(g.region).toBe('kalos');
    expect(g.teams.slice(1).map((t) => t.name)).toEqual(regionTeams(KALOS).map((t) => t.name));
    expect(g.unlockedRegions).toEqual(['johto', 'hoenn', 'sinnoh', 'unova', 'kalos', 'alola']);
    expect(regionStatus(g)).toMatchObject({ next: ALOLA, unlocked: true, canEnter: true });
  }, 60000);
});

// ---------- the earlier regions are exactly what they were before Kalos ----------

/** A small seeded generator (mulberry32) so every draw below repeats. */
const seeded = (n: number) => { let a = n; return () => { a = (a + 0x6d2b79f5) | 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const dexes = (ms: readonly { dex: number }[]) => ms.map((m) => m.dex);
/** FNV-1a over a string, as 8 hex digits. */
const fnv = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16).padStart(8, '0'); };
const mkTeams = () => [{ name: 'Me', abbr: 'MEE', color: '#3b6fd8', color2: '#16224a', human: true }, ...LEAGUE.map((t) => ({ ...t, human: false }))];

/** A new franchise as `main.ts` builds it, from a seeded draw. */
function seededKanto(unlocked: string[]): Franchise {
  Math.random = seeded(7);
  const teams = mkTeams();
  const { rosters, leftovers } = autoDraft(teams, 10, undefined, poolMons(openRegionIds(unlocked)));
  const used = new Set([...rosters.flat(), ...leftovers].map((m) => m.dex));
  const f = createFranchise(teams, rosters, [...leftovers, ...POKEMON.filter((m) => !used.has(m.dex) && !isHeldBack(m.dex))]);
  if (unlocked.length) f.unlockedRegions = unlocked;
  return f;
}

/**
 * Everything the Kanto, Johto, Hoenn and Sinnoh results depend on, drawn with fixed seeds under every unlock combination
 * of those regions (the user's pool, seeded drafts, CPU picks, free agents, rookie classes, the leagues' gyms, strengths
 * and floors, old-save repairs), grouped by kind.
 */
function earlierRegionsSnapshot(): Record<string, unknown[]> {
  const out: Record<string, unknown[]> = {};
  const put = (group: string, key: string, value: unknown) => ((out[group] ??= []).push([key, value]));
  const real = Math.random;
  try {
    put('defs', 'gymsRev', GYMS_REV);
    put('defs', 'regions', EXISTING.map((r) => JSON.stringify(r)));
    put('defs', 'rosters', Object.fromEntries(EXISTING.map((r) => [r.id, GYM_ROSTERS[r.id]])));
    put('defs', 'final', [FINAL_STEPS.slice(0, 5), FINAL_STRENGTH_BONUS.slice(0, 5)]);
    put('cards', 'cards', JSON.stringify(POKEMON.filter((m) => m.dex <= 649 || m.dex === 697 || m.dex > 809)));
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
      put('inPool', k, POKEMON.filter((m) => m.dex <= 649 || m.dex === 697 || m.dex > 809).map((m) => (inPool(m.dex, ids) ? 1 : 0)).join(''));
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
    // The league through each earlier region (Kanto to Sinnoh): rosters, boosts, strengths, floors.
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
    // Old saves rebuild their gyms once.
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
 * One digest per group of `earlierRegionsSnapshot`, taken on the code before Kalos was added. A change in any of them means
 * a Kanto to Unova draft, roster, strength, free agent or rookie result moved. Two differ from that code, both for one
 * reason: Tyrunt now evolves into Tyrantrum, so Tyrantrum is no longer a base form and drops out of rookie classes (the
 * rookie draft is off), and the seeded league walk runs one between regions. With that one evolution removed, both match
 * the old values (rookies 79ea1ad4, league 5641a1fc).
 */
const EARLIER_DIGESTS: Record<string, string> = {
  defs: '348a8f58',
  cards: 'f5df7b55',
  gymMons: '3d341597',
  cpuPool: '7edcbb84',
  regionRosters: 'adf90abf',
  regionRostersHeld: '85aa8a3e',
  finalMon: '6713d288',
  pool: 'be09861c',
  inPool: 'a9e2ffb1',
  auto: '9eb40002',
  picks: '49ce2b0a',
  fa: '07694237',
  players: '888a99ec',
  teams: '97eac2e2',
  rookies: '082ac35b',
  league: '9c4d9850',
  leagueFa: '4748534f',
  leaguePlayers: 'b38fb958',
  news: '647d7b21',
  repair: '9d341da1',
};

describe('Kanto to Unova are exactly what they were before Kalos', () => {
  it('seeded drafts (the Franchise draft included), pools, gyms, free agents and leagues are unchanged', () => {
    const snap = earlierRegionsSnapshot();
    const actual = Object.fromEntries(Object.entries(snap).map(([g, v]) => [g, fnv(JSON.stringify(v))]));
    expect(actual).toEqual(EARLIER_DIGESTS);
    expect(Object.values(snap).reduce((n, v) => n + v.length, 0)).toBe(348);
  }, 120000);
});
