import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POKEMON, monByDex } from '../data/pokemon';
import type { Game } from '../game/game';
import { autoDraft } from '../season/team';
import {
  LEAGUE, advance, awardRegion, createFranchise, enterRegion, finalWeek, finishRookieDraft, gameConfig, gymBadgeCount,
  lineupOf, loadFranchise, recordGame, regionOf, regionStatus, rookieOnClock, rookiePick, saveFranchise, shouldReturnToKanto,
  startRookieDraft, weekGames, type Franchise,
} from './league';
import { GYM_ROSTERS } from './gymRosters';
import { gymMonByDex } from './gymRatings';
import { strengthOf } from '../screens/strength';
import { HOENN, JOHTO, KANTO, KANTO_GYMS_REV, KANTO_RETURN_BUMP, SINNOH, UNOVA, KALOS, ALOLA, openRegionIds, poolMons, regionTeams } from './regions';

/** What the repair should give the nine CPU teams (gyms, then the Elite): their fixed rosters. */
const rebuilt = (_: Franchise) => GYM_ROSTERS.kanto;

const dexesOf = (f: Franchise, t: Franchise['teams'][number]) => t.roster.map((u) => f.players[u].dex);
const eliteOf = (f: Franchise) => f.teams.find((t) => t.elite)!;

/** The Elite plays strictly stronger than Giovanni, by the number on the matchup card. */
function expectEliteAboveGiovanni(f: Franchise) {
  const plays = (t: Franchise['teams'][number]) => strengthOf(lineupOf(f, t).starters.map((u) => gymMonByDex(f.players[u].dex)), t.boost).total;
  expect(plays(eliteOf(f))).toBeGreaterThan(plays(f.teams.find((t) => t.gym === 8)!));
}

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
});
beforeEach(() => store.clear());

function kanto(unlocked: string[] = []): Franchise {
  const teams = [{ name: 'Pallet Town', abbr: 'PAL', color: '#3b6fd8', color2: '#16224a', human: true }, ...LEAGUE.map((t) => ({ ...t, human: false }))];
  const { rosters, leftovers } = autoDraft(teams, 10, undefined, poolMons(openRegionIds(unlocked)));
  const used = new Set([...rosters.flat(), ...leftovers]);
  const f = createFranchise(teams, rosters, [...leftovers, ...POKEMON.filter((m) => !used.has(m))]);
  if (unlocked.length) f.unlockedRegions = unlocked;
  return f;
}

/** Scores the current schedule, crowns `champ`, and runs the real title award. */
function finish(f: Franchise, beat: number[], champ: number) {
  for (const g of f.games) {
    const opp = g.home === 0 ? g.away : g.away === 0 ? g.home : -1;
    const userWins = opp >= 0 && beat.indexOf(opp) >= 0;
    g.score = opp < 0 ? [80, 70] : (g.home === 0) === userWins ? [90, 80] : [80, 90];
  }
  f.phase = 'done';
  f.week = (f.weeks ?? 9) + 2;
  f.champion = champ;
  awardRegion(f);
}

const gymIds = (f: Franchise) => f.teams.filter((t) => t.gym).map((t) => t.id);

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

function playOut(f: Franchise, userWins: (opp: number) => boolean) {
  while (f.phase !== 'done') playWeek(f, userWins);
}

/** Kanto and Johto already beaten, sitting at the start of a Hoenn season. */
function reachHoenn(): Franchise {
  const f = kanto();
  finish(f, gymIds(f), 0);
  rookieDraft(f);
  expect(enterRegion(f, 'johto')).toBe(true);
  finish(f, gymIds(f), 0);
  rookieDraft(f);
  expect(enterRegion(f, 'hoenn')).toBe(true);
  return f;
}

/** Kanto, Johto and Hoenn already beaten, sitting at the start of a Sinnoh season. */
function reachSinnoh(): Franchise {
  const f = reachHoenn();
  finish(f, gymIds(f), 0);
  rookieDraft(f);
  expect(enterRegion(f, 'sinnoh')).toBe(true);
  return f;
}

function reachUnova(): Franchise {
  const f = reachSinnoh();
  finish(f, gymIds(f), 0);
  rookieDraft(f);
  expect(enterRegion(f, 'unova')).toBe(true);
  return f;
}

function reachKalos(): Franchise {
  const f = reachUnova();
  finish(f, gymIds(f), 0);
  rookieDraft(f);
  expect(enterRegion(f, 'kalos')).toBe(true);
  return f;
}

function reachAlola(): Franchise {
  const f = reachKalos();
  finish(f, gymIds(f), 0);
  rookieDraft(f);
  expect(enterRegion(f, 'alola')).toBe(true);
  return f;
}

const cpuDex = (f: Franchise) => f.teams.slice(1).map((t) => t.roster.map((u) => f.players[u].dex));

describe('Alola championship cycle (the last region closes the cycle)', () => {
  it('an Alola win returns the next season to a drafted Kanto league and keeps the user team', () => {
    const f = reachAlola();
    expect(regionStatus(f).next).toBeUndefined();
    expect(enterRegion(f, 'kanto')).toBe(false);
    expect(regionOf(f)).toBe(ALOLA);

    const me = f.teams[0];
    const star = me.roster[0];
    const kept = me.roster[1];
    me.lineup = [...me.roster];
    me.name = 'Pallet Town';
    Object.assign(f.players[star], { level: 8, xp: 17, bonus: { sht: 3, spd: 1 }, stats: { ...f.players[star].stats, pts: 40 }, injury: 2 });
    Object.assign(f.players[kept], { dex: 140, king: true, level: 4, xp: 3, bonus: { pas: 1 } });
    const oldCpu = f.teams[3].roster[0];
    Object.assign(f.players[oldCpu], { level: 5, bonus: { def: 2 } });
    f.pokejamMaster = 1;
    const alolaDexes = cpuDex(f);
    const owned = [...me.roster];

    playOut(f, () => true);
    expect(f.champion).toBe(0);
    expect(f.history[f.history.length - 1]).toMatchObject({ season: f.season, champion: 'Pallet Town', region: 'alola' });
    expect(f.titles).toEqual([{ regionId: 'kanto', season: 1 }, { regionId: 'johto', season: 2 }, { regionId: 'hoenn', season: 3 }, { regionId: 'sinnoh', season: 4 }, { regionId: 'unova', season: 5 }, { regionId: 'kalos', season: 6 }, { regionId: 'alola', season: 7 }]);
    expect(f.completedRegions).toEqual([{ regionId: 'kanto', season: 1 }, { regionId: 'johto', season: 2 }, { regionId: 'hoenn', season: 3 }, { regionId: 'sinnoh', season: 4 }, { regionId: 'unova', season: 5 }, { regionId: 'kalos', season: 6 }, { regionId: 'alola', season: 7 }]);
    expect(gymBadgeCount(f)).toBe(8);
    expect(shouldReturnToKanto(f)).toBe(true);

    const history = JSON.parse(JSON.stringify(f.history));
    rookieDraft(f);

    expect(f.region).toBe('kanto');
    expect(regionOf(f)).toBe(KANTO);
    expect(shouldReturnToKanto(f)).toBe(false);
    expect(f.phase).toBe('season');
    expect(f.week).toBe(1);
    expect(f.champion).toBeUndefined();
    expect(gymBadgeCount(f)).toBe(0);
    expect(f.games.every((g) => !g.score)).toBe(true);
    expect(f.teams.every((t) => t.w === 0 && t.l === 0)).toBe(true);
    expect(f.teams[0].roster).toEqual(owned);
    expect(f.teams[0].lineup).toEqual(owned);
    expect(f.teams[0].name).toBe('Pallet Town');
    expect(f.players[star]).toMatchObject({ level: 8, xp: 17, bonus: { sht: 3, spd: 1 }, injury: 0 });
    expect(f.players[star].stats.pts).toBe(0);
    expect(f.players[kept]).toMatchObject({ dex: 140, king: true, level: 4, xp: 3, bonus: { pas: 1 } });
    // Released, then free or re-signed by a Kanto team: the level stays either way, and never on the user's team.
    expect([...f.freeAgents, ...f.teams.slice(1).flatMap((t) => t.roster)]).toContain(oldCpu);
    expect(f.players[oldCpu]).toMatchObject({ level: 5, bonus: { def: 2 } });
    expect(f.teams[0].roster).not.toContain(oldCpu);
    expect(f.history).toEqual(history);
    expect(f.titles).toEqual([{ regionId: 'kanto', season: 1 }, { regionId: 'johto', season: 2 }, { regionId: 'hoenn', season: 3 }, { regionId: 'sinnoh', season: 4 }, { regionId: 'unova', season: 5 }, { regionId: 'kalos', season: 6 }, { regionId: 'alola', season: 7 }]);
    expect(f.unlockedRegions).toEqual(['johto', 'hoenn', 'sinnoh', 'unova', 'kalos', 'alola']);
    expect(f.pokejamMaster).toBe(1);
    expect(f.news[0]).toContain('returns to the Kanto League');

    expect(f.teams.slice(1).map((t) => t.name)).toEqual(regionTeams(KANTO).map((t) => t.name));
    expect(f.teams.slice(1).map((t) => t.boost)).toEqual(regionTeams(KANTO).map((t, i) => t.boost + KANTO_RETURN_BUMP[i]));
    expect(f.teams.slice(1).map((t) => t.badge ?? 'Elite')).toEqual(['Boulder', 'Cascade', 'Thunder', 'Rainbow', 'Soul', 'Marsh', 'Volcano', 'Earth', 'Elite']);
    const drafted = cpuDex(f);
    expect(drafted).not.toEqual(alolaDexes);
    const flat = drafted.flat();
    expect(flat).toHaveLength(90);
    expect(new Set(flat).size).toBe(90);
    expect(flat.some((d) => d === 140)).toBe(false);
    for (const t of f.teams.slice(1)) {
      expect(t.roster).toHaveLength(10);
      for (const u of t.roster) {
        if (u !== oldCpu) expect(f.players[u]).toMatchObject({ level: 1, xp: 0, bonus: {} });
        expect(monByDex(f.players[u].dex).name).toBeTruthy();
      }
    }
    const refs = [...f.teams.flatMap((t) => t.roster), ...f.freeAgents];
    expect(new Set(refs).size).toBe(refs.length);
    expect(f.games.filter((g) => g.home === 0 || g.away === 0).map((g) => f.teams[g.home === 0 ? g.away : g.home].leader))
      .toEqual(['Brock', 'Misty', 'Lt. Surge', 'Erika', 'Koga', 'Sabrina', 'Blaine', 'Giovanni', 'The Elite Four']);
    for (const t of f.teams.slice(1)) {
      const g = f.games.find((x) => (x.home === 0 && x.away === t.id) || (x.away === 0 && x.home === t.id))!;
      expect(gameConfig(f, g, true, 20, 'allstar').cfg.away.boost).toBe(t.boost);
    }

    saveFranchise(f);
    const loaded = loadFranchise()!;
    expect(loaded.region).toBe('kanto');
    expect(cpuDex(loaded)).toEqual(drafted);
    expect(loaded.teams[0].roster).toEqual(owned);
    expect(loaded.players[star]).toMatchObject({ level: 8, xp: 17, bonus: { sht: 3, spd: 1 } });
    expect(loaded.players[kept].king).toBe(true);
    expect(loaded.unlockedRegions).toEqual(['johto', 'hoenn', 'sinnoh', 'unova', 'kalos', 'alola']);
    expect(loaded.history).toEqual(history);

    playWeek(loaded, () => true);
    expect(gymBadgeCount(loaded)).toBe(1);
    expect(loaded.teams.find((t) => t.badge === 'Boulder')).toBeTruthy();
    expect(loaded.region).toBe('kanto');
  });

  it('an Alola title with fewer than eight badges still returns, and does not complete the region', () => {
    const f = reachAlola();
    finish(f, gymIds(f).slice(0, 4), 0);
    expect(f.titles?.filter((t) => t.regionId === 'alola')).toEqual([{ regionId: 'alola', season: f.season }]);
    expect(f.completedRegions?.some((t) => t.regionId === 'alola')).toBe(false);
    expect(shouldReturnToKanto(f)).toBe(true);
    rookieDraft(f);
    expect(f.region).toBe('kanto');
    expect(f.teams.slice(1).every((t) => t.roster.length === 10)).toBe(true);
    expect(f.completedRegions?.some((t) => t.regionId === 'alola')).toBe(false);
  });

  it('a Sinnoh loss stays in Sinnoh with the same teams and the real champion', () => {
    const f = reachSinnoh();
    while (f.phase !== 'done') {
      const losingFinal = f.phase === 'playoffs' && f.week === finalWeek(f);
      playWeek(f, () => !losingFinal);
    }
    expect(f.champion).not.toBe(0);
    expect(shouldReturnToKanto(f)).toBe(false);
    const champ = f.teams[f.champion ?? -1]?.name;
    expect(f.history[f.history.length - 1]).toMatchObject({ champion: champ, region: 'sinnoh' });
    expect(f.titles?.some((t) => t.regionId === 'sinnoh')).toBe(false);
    // Every gym was beaten on the way, which is on record even without the title.
    expect(f.completedRegions?.some((t) => t.regionId === 'sinnoh')).toBe(true);
    const names = f.teams.slice(1).map((t) => t.name);
    const rosters = f.teams.slice(1).map((t) => [...t.roster]);
    rookieDraft(f);
    expect(f.region).toBe('sinnoh');
    expect(regionOf(f)).toBe(SINNOH);
    expect(f.teams.slice(1).map((t) => t.name)).toEqual(names);
    f.teams.slice(1).forEach((t, i) => {
      expect(t.roster.filter((u) => rosters[i].includes(u)).length).toBeGreaterThanOrEqual(9);
    });
    expect(f.history[f.history.length - 1]).toMatchObject({ champion: champ, region: 'sinnoh' });
    expect(f.news.join(' ')).not.toContain('returns to the Kanto League');
  });

  it('plays Kanto, then Johto, Hoenn, Sinnoh, Unova, Kalos and Alola, and a second Alola win returns again', () => {
    const f = reachAlola();
    const star = f.teams[0].roster[0];
    f.players[star].level = 6;
    playOut(f, () => true);
    rookieDraft(f);
    expect(f.region).toBe('kanto');
    expect(f.players[star].level).toBe(6);

    playOut(f, () => true);
    expect(f.champion).toBe(0);
    expect(f.region).toBe('kanto');
    expect(f.titles?.filter((t) => t.regionId === 'kanto').length).toBe(2);
    rookieDraft(f);
    expect(f.region).toBe('kanto');
    expect(enterRegion(f, 'johto')).toBe(true);

    playOut(f, () => true);
    expect(f.champion).toBe(0);
    expect(regionOf(f)).toBe(JOHTO);
    rookieDraft(f);
    expect(regionOf(f)).toBe(JOHTO);
    expect(enterRegion(f, 'hoenn')).toBe(true);

    playOut(f, () => true);
    expect(f.champion).toBe(0);
    expect(regionOf(f)).toBe(HOENN);
    expect(shouldReturnToKanto(f)).toBe(false);
    rookieDraft(f);
    expect(regionOf(f)).toBe(HOENN);
    expect(enterRegion(f, 'sinnoh')).toBe(true);

    playOut(f, () => true);
    expect(f.champion).toBe(0);
    expect(regionOf(f)).toBe(SINNOH);
    expect(shouldReturnToKanto(f)).toBe(false);
    rookieDraft(f);
    expect(regionOf(f)).toBe(SINNOH);
    expect(enterRegion(f, 'unova')).toBe(true);

    playOut(f, () => true);
    expect(f.champion).toBe(0);
    expect(regionOf(f)).toBe(UNOVA);
    expect(shouldReturnToKanto(f)).toBe(false);
    rookieDraft(f);
    expect(regionOf(f)).toBe(UNOVA);
    expect(enterRegion(f, 'kalos')).toBe(true);

    playOut(f, () => true);
    expect(f.champion).toBe(0);
    expect(regionOf(f)).toBe(KALOS);
    expect(shouldReturnToKanto(f)).toBe(false);
    rookieDraft(f);
    expect(regionOf(f)).toBe(KALOS);
    expect(enterRegion(f, 'alola')).toBe(true);

    playOut(f, () => true);
    expect(f.champion).toBe(0);
    expect(shouldReturnToKanto(f)).toBe(true);
    rookieDraft(f);
    expect(f.region).toBe('kanto');
    expect(f.teams.slice(1).map((t) => t.name)).toEqual(regionTeams(KANTO).map((t) => t.name));
    expect(f.teams.slice(1).every((t) => t.roster.length === 10)).toBe(true);
    expect(f.teams[0].roster).toContain(star);
    expect(f.players[star].level).toBe(6);
    expect(f.unlockedRegions).toEqual(['johto', 'hoenn', 'sinnoh', 'unova', 'kalos', 'alola']);
    expect(f.titles?.filter((t) => t.regionId === 'alola')).toHaveLength(2);
    expect(f.history.filter((h) => h.region === 'alola').map((h) => h.champion)).toEqual(['Pallet Town', 'Pallet Town']);

    saveFranchise(f);
    const again = loadFranchise()!;
    expect(again.region).toBe('kanto');
    expect(again.players[star].level).toBe(6);
    expect(again.titles?.filter((t) => t.regionId === 'alola')).toHaveLength(2);
  });

  it('a Hoenn win does not return to Kanto: Sinnoh unlocks and the league stays in Hoenn until the user enters it', () => {
    const f = reachHoenn();
    playOut(f, () => true);
    expect(f.champion).toBe(0);
    expect(f.unlockedRegions).toEqual(['johto', 'hoenn', 'sinnoh']);
    expect(shouldReturnToKanto(f)).toBe(false);
    const names = f.teams.slice(1).map((t) => t.name);
    rookieDraft(f);
    expect(regionOf(f)).toBe(HOENN);
    expect(f.teams.slice(1).map((t) => t.name)).toEqual(names);
    expect(f.news.join(' ')).not.toContain('returns to the Kanto League');
    expect(regionStatus(f)).toMatchObject({ next: SINNOH, unlocked: true, canEnter: true });
    expect(enterRegion(f, 'sinnoh')).toBe(true);
    expect(regionOf(f)).toBe(SINNOH);
  });

  it('a Sinnoh win does not return to Kanto: Unova unlocks and the league stays in Sinnoh until the user enters it', () => {
    const f = reachSinnoh();
    playOut(f, () => true);
    expect(f.champion).toBe(0);
    expect(f.unlockedRegions).toEqual(['johto', 'hoenn', 'sinnoh', 'unova']);
    expect(shouldReturnToKanto(f)).toBe(false);
    const names = f.teams.slice(1).map((t) => t.name);
    rookieDraft(f);
    expect(regionOf(f)).toBe(SINNOH);
    expect(f.teams.slice(1).map((t) => t.name)).toEqual(names);
    expect(f.news.join(' ')).not.toContain('returns to the Kanto League');
    expect(regionStatus(f)).toMatchObject({ next: UNOVA, unlocked: true, canEnter: true });
    expect(enterRegion(f, 'unova')).toBe(true);
    expect(regionOf(f)).toBe(UNOVA);
  });

  it('a Unova win does not return to Kanto: Kalos unlocks and the league stays in Unova until the user enters it', () => {
    const f = reachUnova();
    playOut(f, () => true);
    expect(f.champion).toBe(0);
    expect(f.unlockedRegions).toEqual(['johto', 'hoenn', 'sinnoh', 'unova', 'kalos']);
    expect(shouldReturnToKanto(f)).toBe(false);
    rookieDraft(f);
    expect(regionOf(f)).toBe(UNOVA);
    expect(regionStatus(f)).toMatchObject({ next: KALOS, unlocked: true, canEnter: true });
    expect(enterRegion(f, 'kalos')).toBe(true);
    expect(regionOf(f)).toBe(KALOS);
  });

  it('a Kalos win does not return to Kanto: Alola unlocks and the league stays in Kalos until the user enters it', () => {
    const f = reachKalos();
    playOut(f, () => true);
    expect(f.champion).toBe(0);
    expect(f.unlockedRegions).toEqual(['johto', 'hoenn', 'sinnoh', 'unova', 'kalos', 'alola']);
    expect(shouldReturnToKanto(f)).toBe(false);
    rookieDraft(f);
    expect(regionOf(f)).toBe(KALOS);
    expect(regionStatus(f)).toMatchObject({ next: ALOLA, unlocked: true, canEnter: true });
    expect(enterRegion(f, 'alola')).toBe(true);
    expect(regionOf(f)).toBe(ALOLA);
  });

  it('Kanto and Johto need eight badges or the title, and a win there does not return', () => {
    const short = kanto();
    finish(short, gymIds(short).slice(0, 7), 1);
    expect(short.unlockedRegions ?? []).toEqual([]);
    expect(regionOf(short).id).toBe('kanto');
    const names = short.teams.slice(1).map((t) => t.name);
    const rosters = short.teams.slice(1).map((t) => [...t.roster]);
    rookieDraft(short);
    expect(regionOf(short).id).toBe('kanto');
    expect(short.teams.slice(1).map((t) => t.name)).toEqual(names);
    short.teams.slice(1).forEach((t, i) => {
      expect(t.roster.filter((u) => rosters[i].includes(u)).length).toBeGreaterThanOrEqual(9);
    });

    const champ = kanto();
    finish(champ, [], 0);
    expect(champ.unlockedRegions).toEqual(['johto']);
    expect(awardRegion(champ)).toBeUndefined();
    const earned = kanto();
    finish(earned, gymIds(earned), 0);
    expect(earned.unlockedRegions).toEqual(['johto']);
    expect(regionOf(earned).id).toBe('kanto');
    rookieDraft(earned);
    expect(regionOf(earned).id).toBe('kanto');
    expect(enterRegion(earned, 'johto')).toBe(true);

    finish(earned, [], 1);
    rookieDraft(earned);
    expect(regionOf(earned).id).toBe('johto');
    expect(earned.unlockedRegions).toEqual(['johto']);

    finish(earned, gymIds(earned), 0);
    expect(earned.unlockedRegions).toEqual(['johto', 'hoenn']);
    expect(regionOf(earned).id).toBe('johto');
    rookieDraft(earned);
    expect(regionOf(earned).id).toBe('johto');
    expect(enterRegion(earned, 'hoenn')).toBe(true);
    expect(regionOf(earned).id).toBe('hoenn');
  });

  const cpuAll = (f: Franchise) => cpuDex(f).flat();

  it('a new Kanto franchise seats the fixed Gen 1 gyms and Elite, locked regions or not, with no Pokémon on two of them', () => {
    for (const unlocked of [[], ['johto', 'hoenn', 'sinnoh']]) {
      for (let i = 0; i < 5; i++) {
        const f = kanto(unlocked);
        expect(f.teams.filter((t) => t.gym || t.elite)).toHaveLength(9);
        for (const t of f.teams.filter((x) => !x.human)) expect(t.roster).toHaveLength(10);
        expect(cpuAll(f).filter((d) => d > 151)).toEqual([]);
        const everyone = f.teams.flatMap((t) => t.roster.map((u) => f.players[u].dex));
        expect(cpuDex(f)).toEqual(GYM_ROSTERS.kanto);
        expect(new Set(cpuAll(f)).size).toBe(90);
        // The rest were not lost: they are in free agency.
        expect(new Set([...everyone, ...f.freeAgents.map((u) => f.players[u].dex)]).size).toBe(POKEMON.length);
      }
    }
  });

  it('an Alola title return seats the fixed Kanto gyms and keeps the same user roster', () => {
    const f = reachAlola();
    const me = f.teams[0];
    const held = new Set(me.roster.map((u) => f.players[u].dex));
    for (const [i, dex] of [376, 445, 384].entries()) if (!held.has(dex)) { held.delete(f.players[me.roster[i]].dex); f.players[me.roster[i]].dex = dex; held.add(dex); }
    const owned = [...me.roster];
    playOut(f, () => true);
    rookieDraft(f);
    expect(f.region).toBe('kanto');
    expect(f.teams[0].roster).toEqual(owned);
    expect(cpuDex(f)).toEqual(GYM_ROSTERS.kanto);
    expect(new Set(cpuAll(f)).size).toBe(90);
    expect(cpuAll(f).filter((d) => d > 151)).toEqual([]);
    expect(f.teams.filter((t) => !t.human).every((t) => t.roster.length === 10)).toBe(true);
  });

  it.each([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])('a revision %i save rebuilds the Kanto gyms and Elite, once', (rev) => {
    expect(KANTO_GYMS_REV).toBe(17);
    const f = kanto();
    // Stand-in for the old gyms: reversed rosters, old boosts.
    const old = [0, 0, 1, 2, 2, 3, 4, 4];
    for (const t of f.teams.filter((x) => x.gym)) { t.roster.reverse(); t.boost = old[t.gym! - 1]; }
    // A stand-in old Elite too: weak bench players swapped in, and the old +7.
    const elite = eliteOf(f);
    for (let i = 0; i < 5; i++) {
      const weak = f.freeAgents.pop()!;
      f.freeAgents.unshift(elite.roster[i]);
      elite.roster[i] = weak;
    }
    elite.boost = 7;
    const oldElite = dexesOf(f, elite);
    f.gymsRev = rev;
    const mine = structuredClone(f.teams[0]);
    const myPlayers = structuredClone(mine.roster.map((u) => f.players[u]));
    saveFranchise(f);
    const g = loadFranchise()!;
    expect(g.gymsRev).toBe(KANTO_GYMS_REV);
    expect(g.teams[0]).toEqual(mine);
    expect(g.teams[0].roster.map((u) => g.players[u])).toEqual(myPlayers);
    expect(dexesOf(g, eliteOf(g))).toEqual(rebuilt(g)[8]);
    expect(dexesOf(g, eliteOf(g))).not.toEqual(oldElite);
    expect(eliteOf(g).boost).toBe(KANTO.finale.boost);
    expectEliteAboveGiovanni(g);
    expect(g.teams.filter((t) => t.gym).map((t) => t.boost)).toEqual(KANTO.gyms.map((t) => t.boost));
    g.teams.filter((t) => t.gym).forEach((t) => expect(t.roster.map((u) => g.players[u].dex)).toEqual(rebuilt(g)[t.gym! - 1]));
    const refs = [...g.teams.flatMap((t) => t.roster), ...g.freeAgents];
    expect(new Set(refs).size).toBe(refs.length);
    const rostered = g.teams.slice(1).flatMap((t) => t.roster.map((u) => g.players[u].dex));
    expect(new Set(rostered).size).toBe(rostered.length);
    saveFranchise(g);
    expect(loadFranchise()!.teams).toEqual(g.teams);
  });

  it('a Season 1 save with Mewtwo on Pewter rebuilds Brock and leaves the user team', () => {
    const f = kanto();
    const mine = [...f.teams[0].roster];
    const userDex = mine.map((u) => f.players[u].dex);
    const brock = f.teams[1];
    f.players[brock.roster[0]].dex = 150;
    brock.boost = 0;
    f.season = 1;
    f.region = 'kanto';
    delete f.titles;
    delete f.gymsRev;
    saveFranchise(f);
    const g = loadFranchise()!;
    expect(g.teams[0].roster).toEqual(mine);
    expect(g.teams[0].roster.map((u) => g.players[u].dex)).toEqual(userDex);
    const dexes = g.teams[1].roster.map((u) => g.players[u].dex);
    expect(dexes).toEqual(rebuilt(g)[0]);
    expect(dexes).not.toContain(150);
    expect(g.teams[1].boost).toBe(KANTO.gyms[0].boost);
    expect(g.freeAgents.some((u) => g.players[u].dex === 150)).toBe(true);
    expect(dexesOf(g, eliteOf(g))).toEqual(rebuilt(g)[8]);
    expect(eliteOf(g).boost).toBe(KANTO.finale.boost);
    expectEliteAboveGiovanni(g);
    const uid = g.teams[1].roster[0];
    g.players[uid].level = 4;
    saveFranchise(g);
    const again = loadFranchise()!;
    expect(again.teams[1].roster).toEqual(g.teams[1].roster);
    expect(again.players[uid].level).toBe(4);
    expect(again.teams[0].roster).toEqual(mine);
  });

  it('a Kanto save with a Sinnoh title sets gym and Elite boosts to the design plus the return bump', () => {
    const f = kanto();
    f.region = 'kanto';
    f.season = 4;
    f.titles = [{ regionId: 'sinnoh', season: 4 }];
    for (const t of f.teams.slice(1)) t.boost = t.elite ? 9 : 16;
    delete f.gymsRev;
    saveFranchise(f);
    const g = loadFranchise()!;
    // All nine are set to the design plus the bump (lowered here).
    expect(g.teams.slice(1).map((t) => t.boost)).toEqual(regionTeams(KANTO).map((t, i) => t.boost + KANTO_RETURN_BUMP[i]));
    expect(eliteOf(g).boost).toBe(KANTO.finale.boost + KANTO_RETURN_BUMP[8]);
    expectEliteAboveGiovanni(g);
    expect(g.teams[0].roster).toEqual(f.teams[0].roster);
  });

  it("the live save: Brock's Mew/Aerodactyl/Zapdos/Omanyte/Muk roster becomes the new Brock, and old boosts come down", () => {
    const f = kanto();
    const brock = f.teams[1];
    // Starters Mew (PG), Aerodactyl (SG), Zapdos (SF), Omanyte (PF), Muk (C), then a bench.
    [151, 142, 145, 138, 89, 74, 75, 111, 140, 51].forEach((dex, i) => { f.players[brock.roster[i]].dex = dex; });
    const old = [10, 7, 8, 13, 13, 13, 15, 16];
    f.teams.filter((t) => t.gym).forEach((t) => { t.boost = old[t.gym! - 1]; });
    delete f.gymsRev;
    eliteOf(f).boost = 7;
    const mine = structuredClone(f.teams[0]);
    const myPlayers = structuredClone(mine.roster.map((u) => f.players[u]));
    saveFranchise(f);

    const g = loadFranchise()!;
    expect(g.teams[1].roster.map((u) => g.players[u].dex)).toEqual(rebuilt(g)[0]);
    const five = lineupOf(g, g.teams[1]).starters.map((u) => g.players[u].dex);
    expect(five).toContain(112);
    for (const gone of [151, 145, 89]) expect(g.teams[1].roster.map((u) => g.players[u].dex)).not.toContain(gone);
    expect(g.teams.filter((t) => t.gym).map((t) => t.boost)).toEqual(KANTO.gyms.map((t) => t.boost));
    expect(g.teams[0]).toEqual(mine);
    expect(g.teams[0].roster.map((u) => g.players[u])).toEqual(myPlayers);
    expect(dexesOf(g, eliteOf(g))).toEqual(rebuilt(g)[8]);
    expect(eliteOf(g).boost).toBe(KANTO.finale.boost);
    expectEliteAboveGiovanni(g);
    // All eight gyms get their fixed rosters back, and each star starts.
    g.teams.filter((t) => t.gym).forEach((t) => {
      expect(t.roster.map((u) => g.players[u].dex)).toEqual(rebuilt(g)[t.gym! - 1]);
      expect(lineupOf(g, t).starters.map((u) => g.players[u].dex)).toContain(KANTO.gyms[t.gym! - 1].star);
    });
    expect(g.gymsRev).toBe(KANTO_GYMS_REV);
  });

  it('the repair runs once, so a later change to a gym roster (a trade, a rookie) sticks', () => {
    const f = kanto();
    delete f.gymsRev;
    saveFranchise(f);
    const g = loadFranchise()!;
    const mine = g.teams[0].roster[9];
    const theirs = g.teams[1].roster[9];
    g.teams[0].roster[9] = theirs;
    g.teams[1].roster[9] = mine;
    saveFranchise(g);
    const again = loadFranchise()!;
    expect(again.teams[0].roster[9]).toBe(theirs);
    expect(again.teams[1].roster[9]).toBe(mine);
  });

  it('a rebuilt gym takes its species from free agency instead of adding a second copy', () => {
    const f = kanto();
    const brock = f.teams[1];
    const rhydon = brock.roster.find((u) => f.players[u].dex === 112)!;
    brock.roster[brock.roster.indexOf(rhydon)] = f.freeAgents.shift()!;
    f.freeAgents.push(rhydon);
    f.players[rhydon].level = 7;
    f.gymsRev = 3;
    saveFranchise(f);
    const g = loadFranchise()!;
    expect(g.teams[1].roster).toContain(rhydon);
    expect(g.players[rhydon].level).toBe(7);
    expect(g.freeAgents).not.toContain(rhydon);
    expect(Object.keys(g.players)).toHaveLength(Object.keys(f.players).length);
  });

  it('a rebuilt Elite takes its species from free agency and keeps its level', () => {
    const f = kanto();
    const elite = eliteOf(f);
    const dragonite = elite.roster.find((u) => f.players[u].dex === 149)!;
    expect(dragonite).toBeTruthy();
    elite.roster[elite.roster.indexOf(dragonite)] = f.freeAgents.shift()!;
    f.freeAgents.push(dragonite);
    f.players[dragonite].level = 6;
    f.gymsRev = 4;
    saveFranchise(f);
    const g = loadFranchise()!;
    expect(eliteOf(g).roster).toContain(dragonite);
    expect(g.players[dragonite].level).toBe(6);
    expect(g.freeAgents).not.toContain(dragonite);
    expect(Object.keys(g.players)).toHaveLength(Object.keys(f.players).length);
  });

  it('a current save is not rebuilt', () => {
    const f = kanto();
    f.players[f.teams[1].roster[0]].dex = 376;
    saveFranchise(f);
    const g = loadFranchise()!;
    expect(g.players[g.teams[1].roster[0]].dex).toBe(376);
  });
});
