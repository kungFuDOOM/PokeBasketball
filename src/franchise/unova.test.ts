import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POKEMON, monByDex } from '../data/pokemon';
import { RANKED_EXCLUDED, RANKED_LEGENDARIES, isLegendary, isRankedLegal } from '../multiplayer/shared/roster';
import { autoDraft } from '../season/team';
import { cpuPick, cpuTeamPick } from '../screens/draft';
import { championBannerHtml, regionCardHtml } from '../screens/hub';
import { strengthOf } from '../screens/strength';
import { badgeSvg } from '../ui/badges';
import { FINAL_MAX, FINAL_MIN, FINAL_STEPS, FINAL_STRENGTH_BONUS, finalMon } from './difficulty';
import { GYM_ROSTERS, gymRosters } from './gymRosters';
import { gymMonByDex } from './gymRatings';
import { cpuDraftPool, lineupWithStar, regionRosters } from './kantoDraft';
import {
  fieldedMon, lineupOf, LEAGUE, advance, awardRegion, canAcquire, createFranchise, enterRegion, finishRookieDraft, isSignableFreeAgent, loadFranchise, matchStrength,
  recordGame, regionOf, regionStatus, regionTitles, rookieOnClock, rookiePick, saveFranchise, seasonWeeks, sign, startRookieDraft, venueOf, weekGames, type Franchise,
} from './league';
import { GYMS_REV, HOENN, JOHTO, KANTO, MAX_BOOST, REGIONS, SINNOH, UNOVA, KALOS, inPool, isHeldBack, nextRegion, openRegionIds, poolMons, regionTeams } from './regions';
import { legendaryCap } from './kantoDraft';
import type { Game } from '../game/game';

vi.stubGlobal('window', {});
const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
});
beforeEach(() => store.clear());

const GEN5 = Array.from({ length: 156 }, (_, i) => 494 + i);
/** Gen 5 Pokémon that were hand-tuned and in every franchise pool before the rest of Gen 5 arrived. */
const ALREADY_IN = [530, 534, 553, 571, 609, 612, 628, 635, 637];
const NEW_GEN5 = GEN5.filter((d) => !ALREADY_IN.includes(d));
const LEGENDARY = [494, 638, 639, 640, 641, 642, 643, 644, 645, 646, 647, 648, 649];
const gen5 = (dex: number) => dex >= 494 && dex <= 649;
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const EXISTING = [KANTO, JOHTO, HOENN, SINNOH];
const SUBSETS: string[][] = [[], ['johto'], ['hoenn'], ['sinnoh'], ['johto', 'hoenn'], ['johto', 'sinnoh'], ['hoenn', 'sinnoh'], ['johto', 'hoenn', 'sinnoh']];

/** Alakazam, Lucario, Charizard, Garchomp, Snorlax: 91. */
const TEAM = [65, 448, 6, 445, 143];

describe('Gen 5 Pokémon (#494-649)', () => {
  it('are all in the game, with real cards', () => {
    for (const dex of GEN5) {
      const m = POKEMON.find((x) => x.dex === dex);
      expect(m, `#${dex}`).toBeTruthy();
      expect(m!.types.length).toBeGreaterThan(0);
      expect(m!.ovr).toBeGreaterThan(30);
    }
    expect(monByDex(494).name).toBe('Victini');
    expect(monByDex(649).name).toBe('Genesect');
    expect(POKEMON.filter((m) => m.dex >= 494 && m.dex <= 649)).toHaveLength(156);
  });

  it('keep the legendary ceiling: Arceus is the only 97 and the Unova dragons sit with Kyogre and Groudon', () => {
    expect(Math.max(...POKEMON.map((m) => m.ovr))).toBe(97);
    expect([monByDex(643).ovr, monByDex(644).ovr, monByDex(646).ovr]).toEqual([92, 92, 91]);
    for (const dex of LEGENDARY) expect(monByDex(dex).ovr, monByDex(dex).name).toBeLessThanOrEqual(92);
  });

  it('are Ranked-safe: legendaries and mythicals are listed, and the 91+ dragons are excluded', () => {
    for (const dex of LEGENDARY) expect(RANKED_LEGENDARIES, monByDex(dex).name).toContain(dex);
    for (const dex of [643, 644, 646]) expect(RANKED_EXCLUDED).toContain(dex);
    for (const dex of LEGENDARY) expect(isRankedLegal(monByDex(dex))).toBe(false);
  });

  it('are in Quick Play and Social, which deal from the whole game', () => {
    expect(poolMons().filter((m) => m.dex >= 494 && m.dex <= 649)).toHaveLength(156);
  });
});

describe('Unova region data', () => {
  it('Cilan, Chili & Cress to Drayden with the Unova badges, then the Unova Elite Four & Champion Iris', () => {
    expect(UNOVA).toMatchObject({ id: 'unova', index: 4, name: 'Unova', generation: 5, dex: [494, 649], lateFreeAgents: true });
    expect(REGIONS.indexOf(UNOVA)).toBe(4);
    expect(nextRegion(SINNOH)).toBe(UNOVA);
    expect(nextRegion(UNOVA)).toBe(KALOS);
    expect(UNOVA.open).toEqual(ALREADY_IN);
    expect(UNOVA.legendaries).toEqual(LEGENDARY);
    expect(UNOVA.gyms.map((g) => [g.city, g.leader, g.name, g.types.join('/'), g.badge])).toEqual([
      ['Striaton City', 'Cilan · Chili · Cress', 'Striaton Trio', 'Grass/Fire/Water', 'Trio'],
      ['Nacrene City', 'Lenora', 'Nacrene Curators', 'Normal', 'Basic'],
      ['Castelia City', 'Burgh', 'Castelia Skyline', 'Bug', 'Insect'],
      ['Nimbasa City', 'Elesa', 'Nimbasa Spotlights', 'Electric', 'Bolt'],
      ['Driftveil City', 'Clay', 'Driftveil Dredgers', 'Ground', 'Quake'],
      ['Mistralton City', 'Skyla', 'Mistralton Jets', 'Flying', 'Jet'],
      ['Icirrus City', 'Brycen', 'Icirrus Floes', 'Ice', 'Freeze'],
      ['Opelucid City', 'Drayden', 'Opelucid Wyrms', 'Dragon', 'Legend'],
    ]);
    expect(UNOVA.finale).toMatchObject({ name: 'Unova Elite', city: 'Unova League', title: 'Unova Elite Four & Champion Iris', elite: true });
    expect(UNOVA.finale.leader).toBe('Shauntal · Marshal · Grimsley · Caitlin · Champion Iris');
    const names = REGIONS.flatMap((r) => regionTeams(r).map((t) => t.name));
    expect(new Set(names).size).toBe(names.length);
    const abbrs = REGIONS.flatMap((r) => regionTeams(r).map((t) => t.abbr));
    expect(new Set(abbrs).size).toBe(abbrs.length);
    expect(UNOVA.gyms.map((g) => g.boost)).toEqual([9, 11, 9, 10, 12, 13, 16, 16]);
    for (const t of regionTeams(UNOVA)) expect(Number.isInteger(t.boost) && t.boost >= 0 && t.boost <= MAX_BOOST, t.name).toBe(true);
  });

  it('draws every Unova badge', () => {
    const neutral = badgeSvg('Nope', true);
    for (const b of UNOVA.gyms.map((g) => g.badge!)) {
      const svg = badgeSvg(b, true);
      expect(svg).toContain(`aria-label="${b} Badge"`);
      expect(svg.replace(`${b} Badge`, 'Nope Badge')).not.toBe(neutral);
    }
  });
});

describe('Unova fixed rosters', () => {
  const rosters = GYM_ROSTERS.unova;
  const teams = regionTeams(UNOVA);
  const five = (i: number) => lineupWithStar(rosters[i].map(gymMonByDex), teams[i].star).starters;

  it('are nine rosters of ten, the star first, no Pokémon on two teams, nothing newer than Gen 5', () => {
    expect(rosters).toHaveLength(9);
    expect(rosters.map((r) => r[0])).toEqual(teams.map((t) => t.star));
    expect(rosters.map((r) => new Set(r).size)).toEqual(Array(9).fill(10));
    expect(new Set(rosters.flat()).size).toBe(90);
    expect(new Set(teams.map((t) => t.star)).size).toBe(9);
    expect(rosters.flat().every((d) => d >= 1 && d <= 649)).toBe(true);
    expect(gymRosters(UNOVA).flat()).toHaveLength(90);
  });

  it('are mostly Unova, with at most the region\'s own legendaries inside each team\'s cap', () => {
    expect(rosters.flat().filter(gen5).length).toBeGreaterThanOrEqual(60);
    for (const [i, r] of rosters.entries()) {
      expect(r.filter(gen5).length, teams[i].name).toBeGreaterThanOrEqual(5);
      const legends = r.filter((d) => isLegendary(d));
      expect(legends.length, teams[i].name).toBeLessThanOrEqual(legendaryCap(teams[i]));
      for (const d of legends) expect(UNOVA.legendaries, `${teams[i].name}: ${monByDex(d).name}`).toContain(d);
    }
    expect(teams.map(legendaryCap)).toEqual([1, 1, 1, 1, 2, 2, 2, 2, 3]);
  });

  it('every gym star is on type, and each gym fields at least three on-type starters', () => {
    for (const [i, t] of UNOVA.gyms.entries()) {
      expect(monByDex(t.star!).types.some((ty) => t.types.includes(ty)), t.leader).toBe(true);
      const on = five(i).filter((m) => m.types.some((ty) => t.types.includes(ty))).length;
      expect(on, t.name).toBeGreaterThanOrEqual(3);
    }
  });

  it('every member of every gym is on the gym\'s type, and the Elite\'s are on one of its five types', () => {
    for (const [i, t] of teams.entries()) {
      for (const d of rosters[i]) expect(monByDex(d).types.some((ty) => t.types.includes(ty)), `${t.name}: ${monByDex(d).name}`).toBe(true);
    }
  });

  it('the gyms are mostly Unova mons: all ten except where Unova lacks the type (Flying centre, Ice, Dragon)', () => {
    expect(rosters.map((r) => r.filter(gen5).length)).toEqual([10, 10, 10, 10, 10, 9, 7, 7, 10]);
  });

  it('start five natural positions (+2 chemistry), each at 77 or better; Ice has no PF and Dragon no PG, so those two cover the slot', () => {
    const covered: Record<string, string[]> = {
      'Icirrus Floes': ['C', 'C', 'PG', 'SF', 'SG'],
      'Opelucid Wyrms': ['C', 'PF', 'SF', 'SG', 'SG'],
    };
    for (const i of rosters.keys()) {
      const f5 = five(i);
      const pos = f5.map((m) => m.pos).sort();
      expect(pos, teams[i].name).toEqual(covered[teams[i].name] ?? ['C', 'PF', 'PG', 'SF', 'SG']);
      expect(strengthOf(f5).chem, teams[i].name).toBe(covered[teams[i].name] ? 0 : 2);
      for (const m of f5) expect(m.ovr, `${teams[i].name}: ${m.name}`).toBeGreaterThanOrEqual(77);
    }
  });

  it('have gym-only Gen 5 ratings: the base cards (and so the draft pool) are untouched', () => {
    expect(gymMonByDex(643).ovr).toBe(94);
    expect(monByDex(643).ovr).toBe(92);
    expect(poolMons(openRegionIds(['johto', 'hoenn', 'sinnoh', 'unova'])).find((m) => m.dex === 512)!.ovr).toBe(79);
    expect(gymMonByDex(512).ovr).toBe(86);
  });

  // Against the 91 test team each region steps up one from Sinnoh's 95 95 96 | 98 100 | 102 105 106 | 108.
  const SINNOH_RAMP = [95, 95, 96, 98, 100, 102, 105, 106, 108];
  const UNOVA_RAMP = [96, 96, 97, 99, 101, 103, 106, 107, 109];
  const strengths = () => {
    const out = teams.map((t, i) => strengthOf(five(i), t.boost).total);
    // The final opponent is fielded lower than its cards plus boost, with its own lineup bonus (`difficulty.ts`).
    const fin = five(8).map((m) => finalMon(UNOVA.index, UNOVA.finale.boost, m));
    out[8] = strengthOf(fin, UNOVA.finale.boost + FINAL_STRENGTH_BONUS[UNOVA.index]).total;
    return out;
  };

  it('play at the Unova curve against the 91 test team: one step above Sinnoh at every badge', () => {
    expect(strengthOf(TEAM.map(monByDex)).total).toBe(91);
    const s = strengths();
    expect(s).toEqual(UNOVA_RAMP);
    s.forEach((v, i) => expect(v, teams[i].name).toBe(SINNOH_RAMP[i] + 1));
    expect(Math.min(...s.slice(5, 8)) - Math.max(...s.slice(0, 3))).toBeGreaterThanOrEqual(3);
    expect([...s.slice(5)]).toEqual([...s.slice(5)].sort((a, b) => a - b));
  });

  it('the Elite fields 96-98 cards and a lineup bonus that tops Unova\'s best gym by 1 to 3', () => {
    expect(FINAL_STEPS).toHaveLength(REGIONS.length);
    expect(FINAL_STRENGTH_BONUS).toHaveLength(REGIONS.length);
    for (const m of five(8)) {
      const f = finalMon(UNOVA.index, UNOVA.finale.boost, m);
      expect(f.ovr + UNOVA.finale.boost, m.name).toBeGreaterThanOrEqual(FINAL_MIN);
      expect(f.ovr + UNOVA.finale.boost, m.name).toBeLessThanOrEqual(FINAL_MAX);
    }
    const s = strengths();
    expect(s[8] - Math.max(...s.slice(0, 8))).toBeGreaterThanOrEqual(1);
    expect(s[8] - Math.max(...s.slice(0, 8))).toBeLessThanOrEqual(3);
  });
});

describe('the Unova franchise pool', () => {
  it('Unova mons are in the pool only when Unova is open; the nine already in the game always are', () => {
    for (const unlocked of SUBSETS) {
      const ids = openRegionIds(unlocked);
      expect(ids).not.toContain('unova');
      const dexes = poolMons(ids).map((m) => m.dex).filter(gen5).sort((a, b) => a - b);
      expect(dexes).toEqual(ALREADY_IN);
      for (const dex of GEN5) expect(inPool(dex, ids), `#${dex}`).toBe(ALREADY_IN.includes(dex));
    }
    const all = openRegionIds(['johto', 'hoenn', 'sinnoh', 'unova']);
    expect(poolMons(all).filter((m) => gen5(m.dex))).toHaveLength(156);
    expect(inPool(494, ['kanto', 'johto', 'hoenn', 'sinnoh'])).toBe(false);
    expect(inPool(494, all)).toBe(true);
    for (const r of EXISTING) expect(cpuDraftPool(r).filter((m) => m.dex >= 494)).toEqual([]);
  });

  it('a new franchise leaves the 147 new Unova Pokémon out of free agency until the league enters Unova', () => {
    expect(NEW_GEN5.every(isHeldBack)).toBe(true);
    expect(ALREADY_IN.some(isHeldBack)).toBe(false);
    const f = kanto();
    const have = new Set(Object.values(f.players).map((p) => p.dex));
    expect(NEW_GEN5.filter((d) => have.has(d))).toEqual([]);
    // The nine hand-tuned ones were always in the game's franchises.
    expect(ALREADY_IN.every((d) => have.has(d))).toBe(true);
  });
});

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
/** Kanto, Johto, Hoenn and Sinnoh each won with every badge in one season; sitting in Sinnoh before its season's end. */
function inSinnoh(): Franchise {
  const f = kanto();
  for (const id of ['johto', 'hoenn', 'sinnoh']) {
    finish(f, gymIds(f), 0);
    rookieDraft(f);
    expect(enterRegion(f, id)).toBe(true);
  }
  return f;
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

describe('unlocking and entering Unova', () => {
  it('needs all eight Sinnoh gym badges or the Sinnoh title', () => {
    const cases: [number[] | 'gyms', number, boolean][] = [
      [[], 1, false],
      [[], 0, true],
      ['gyms', 1, true],
      [[1, 2, 3, 4, 5, 6, 7, 9], 2, false],
    ];
    for (const [beat, champ, unlocks] of cases) {
      const f = inSinnoh();
      finish(f, beat === 'gyms' ? gymIds(f) : beat, champ);
      expect(regionStatus(f).unlocked, `${beat} / ${champ}`).toBe(unlocks);
      expect((f.unlockedRegions ?? []).indexOf('unova') >= 0).toBe(unlocks);
    }
  });

  it('a hand-edited Sinnoh record in a Kanto league does not unlock Unova', () => {
    const fake = kanto();
    Object.assign(fake, { season: 5, completedRegions: [{ regionId: 'sinnoh', season: 4 }], unlockedRegions: ['unova'] });
    store.set('pokejam.franchise.v1', JSON.stringify(fake));
    expect(loadFranchise()!.unlockedRegions).toEqual([]);
  });

  function unovaStart(): Franchise {
    const f = inSinnoh();
    finish(f, gymIds(f), 0);
    expect(regionStatus(f)).toMatchObject({ next: UNOVA, unlocked: true, canEnter: false });
    expect(enterRegion(f, 'unova')).toBe(false);
    rookieDraft(f);
    expect(regionStatus(f).canEnter).toBe(true);
    expect(text(regionCardHtml(f))).toContain('Enter Unova');
    expect(text(regionCardHtml(f))).toContain('Cilan · Chili · Cress to Drayden');
    return f;
  }

  it('moves the league to Unova: the user team whole, the fixed rosters, and every Unova Pokémon in free agency or on a gym', () => {
    const f = unovaStart();
    const me = JSON.parse(JSON.stringify(f.teams[0]));
    expect(NEW_GEN5.some((d) => Object.values(f.players).some((p) => p.dex === d))).toBe(false);
    expect(enterRegion(f, 'unova')).toBe(true);
    expect(regionOf(f)).toBe(UNOVA);
    expect(f.gymsRev).toBe(GYMS_REV);
    expect(f.teams[0]).toEqual(me);
    expect(f.teams.slice(1).map((t) => t.name)).toEqual(regionTeams(UNOVA).map((t) => t.name));
    expect(f.teams.slice(1).map((t) => t.roster.map((u) => f.players[u].dex))).toEqual(GYM_ROSTERS.unova);
    expect(f.teams.slice(1).map((t) => t.boost)).toEqual(regionTeams(UNOVA).map((t) => t.boost));
    const refs = [...f.teams.flatMap((t) => t.roster), ...f.freeAgents];
    expect(new Set(refs).size).toBe(refs.length);
    const onTeams = new Set(f.teams.flatMap((t) => t.roster.map((u) => f.players[u].dex)));
    const fa = new Set(f.freeAgents.map((u) => f.players[u].dex));
    for (const d of GEN5) expect(onTeams.has(d) || fa.has(d), `#${d}`).toBe(true);
    expect(f.games.filter((g) => g.home === 0 || g.away === 0).map((g) => f.teams[g.home === 0 ? g.away : g.home].leader))
      .toEqual(['Cilan · Chili · Cress', 'Lenora', 'Burgh', 'Elesa', 'Clay', 'Skyla', 'Brycen', 'Drayden', 'Shauntal · Marshal · Grimsley · Caitlin · Champion Iris']);
    expect(venueOf(f, 1)).toMatchObject({ venue: 'Striaton City Gym', logo: 'Trio' });
    expect(venueOf(f, 9)).toMatchObject({ venue: 'Unova League', logo: 'Elite' });
    // The matchup card's strength is the fielded five plus boost, and the final's lineup bonus.
    for (const t of f.teams.slice(1)) {
      const g = f.games.find((x) => (x.home === 0 && x.away === t.id) || (x.away === 0 && x.home === t.id))!;
      const fielded = lineupOf(f, t).starters.map((u) => fieldedMon(f, t, u));
      expect(matchStrength(f, g, t.id).total, t.name).toBe(strengthOf(fielded, t.boost! + (t.elite ? FINAL_STRENGTH_BONUS[UNOVA.index] : 0)).total);
    }
    // Kalos follows Unova and is not unlocked yet.
    expect(regionStatus(f)).toMatchObject({ next: KALOS, unlocked: false, canEnter: false });
    // Free agents from Unova are open now; stars and evolved forms are still not for sale.
    const newFa = f.freeAgents.find((u) => gen5(f.players[u].dex) && isSignableFreeAgent(f, u))!;
    expect(canAcquire(f, newFa)).toBe(true);
    sign(f, f.teams[0].roster[0], newFa);
    expect(f.teams[0].roster).toContain(newFa);
  });

  it('an Unova title adds an Unova Champion banner and unlocks Kalos; the league stays in Unova', () => {
    const f = unovaStart();
    enterRegion(f, 'unova');
    saveFranchise(f);
    const g = loadFranchise()!;
    expect(g.region).toBe('unova');
    expect(g.gymsRev).toBe(GYMS_REV);
    expect(g.teams.slice(1).map((t) => t.badge ?? 'Elite')).toEqual(['Trio', 'Basic', 'Insect', 'Bolt', 'Quake', 'Jet', 'Freeze', 'Legend', 'Elite']);
    expect(g.teams.slice(1).map((t) => t.roster.map((u) => g.players[u].dex))).toEqual(GYM_ROSTERS.unova);
    while (g.phase !== 'done') playWeek(g, () => true);
    expect(g.champion).toBe(0);
    expect(g.completedRegions!.map((c) => c.regionId)).toEqual(['kanto', 'johto', 'hoenn', 'sinnoh', 'unova']);
    expect(regionTitles(g).map((t) => `${t.region.name} Champion`)).toEqual(['Kanto Champion', 'Johto Champion', 'Hoenn Champion', 'Sinnoh Champion', 'Unova Champion']);
    expect(text(championBannerHtml(g))).toBe('Kanto Champion Season 1 Johto Champion Season 2 Hoenn Champion Season 3 Sinnoh Champion Season 4 Unova Champion Season 5');
    rookieDraft(g);
    expect(g.region).toBe('unova');
    expect(g.teams.slice(1).map((t) => t.name)).toEqual(regionTeams(UNOVA).map((t) => t.name));
    expect(g.unlockedRegions).toEqual(['johto', 'hoenn', 'sinnoh', 'unova', 'kalos']);
    expect(regionStatus(g)).toMatchObject({ next: KALOS, unlocked: true, canEnter: true });
  }, 60000);

  it('entering Unova needs Unova unlocked: a Sinnoh league without it is refused', () => {
    const f = inSinnoh();
    finish(f, [], 2);
    rookieDraft(f);
    expect(regionStatus(f)).toMatchObject({ next: UNOVA, unlocked: false, canEnter: false });
    expect(enterRegion(f, 'unova')).toBe(false);
    expect(regionOf(f)).toBe(SINNOH);
  });
});

// ---------- the earlier regions are exactly what they were before Unova ----------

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
    put('defs', 'final', [FINAL_STEPS.slice(0, 4), FINAL_STRENGTH_BONUS.slice(0, 4)]);
    put('cards', 'cards', JSON.stringify(POKEMON.filter((m) => m.dex <= 493 || ALREADY_IN.includes(m.dex))));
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
      put('inPool', k, POKEMON.filter((m) => m.dex <= 493 || ALREADY_IN.includes(m.dex)).map((m) => (inPool(m.dex, ids) ? 1 : 0)).join(''));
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
 * One digest per group of `earlierRegionsSnapshot`, taken on the code before Unova was added. A change in any of them
 * means a Kanto, Johto, Hoenn or Sinnoh draft, roster, strength, free agent or rookie result moved.
 */
const EARLIER_DIGESTS: Record<string, string> = {
  defs: '2566c6d5',
  cards: '6edb7889',
  gymMons: '8b7a6ee0',
  cpuPool: '868d16ac',
  regionRosters: 'd7057681',
  regionRostersHeld: '66650669',
  finalMon: '531a899c',
  pool: '4d740671',
  inPool: 'e7dbb165',
  auto: 'c40ef70d',
  picks: '9b9204b5',
  fa: '7421f9e6',
  players: '23d54c35',
  teams: '4bf4ec35',
  // `rookies` and `league` moved with Gen 6: Tyrunt now evolves into Tyrantrum, so Tyrantrum is no longer a base form and
  // drops out of rookie classes (the rookie draft is off), and the seeded league walk below runs one between regions.
  rookies: '279d8a42',
  league: '0624c123',
  leagueFa: '5c471e2c',
  leaguePlayers: '874f3e56',
  news: '28d4dfc4',
  repair: 'de834cbc',
};
/** How many groups of seeded results the snapshot holds: all 340 recorded before Unova but the whole-game pool list (which now includes Unova); its card list is limited to #1-493 and the nine Unova Pokémon already in the game. */
const EARLIER_KEYS = 339;

describe('Kanto, Johto, Hoenn and Sinnoh are exactly what they were before Unova', () => {
  it('seeded drafts, pools, gym rosters, strengths, free agents, rookies and the leagues are unchanged', () => {
    const snap = earlierRegionsSnapshot();
    const actual = Object.fromEntries(Object.entries(snap).map(([g, v]) => [g, fnv(JSON.stringify(v))]));
    expect(actual).toEqual(EARLIER_DIGESTS);
    expect(Object.values(snap).reduce((n, v) => n + v.length, 0)).toBe(EARLIER_KEYS);
  }, 120000);

  it('Unova adds to the earlier regions\' data without editing it: their teams, stars, boosts and lists are as pinned', () => {
    expect(REGIONS.slice(0, 4).map((r) => r.id)).toEqual(['kanto', 'johto', 'hoenn', 'sinnoh']);
    expect(EXISTING.map((r) => regionTeams(r).map((t) => t.boost))).toEqual([
      [10, 8, 7, 10, 10, 10, 11, 9, 12], [4, 8, 10, 9, 11, 13, 12, 11, 12], [5, 6, 9, 7, 11, 11, 12, 12, 13], [7, 5, 8, 10, 12, 13, 11, 12, 14],
    ]);
    expect(GYMS_REV).toBe(17);
    expect(EXISTING.map((r) => (r as { lateFreeAgents?: boolean }).lateFreeAgents)).toEqual([undefined, undefined, undefined, undefined]);
  });
});
