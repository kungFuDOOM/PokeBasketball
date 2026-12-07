import { describe, expect, it } from 'vitest';
import { monByDex, POKEMON, type Mon } from '../data/pokemon';
import { LEAGUE } from '../franchise/league';
import { cpuTeamPick } from '../screens/draft';
import { finishSeasonDraft } from '../screens/season';

// Raichu, Deoxys, Moltres, Blastoise, Reshiram; Venusaur, Infernape, Blaziken, Celebi, Emboar.
const doomSquad = [26, 386, 146, 9, 643, 3, 392, 257, 251, 500].map((d) => monByDex(d)!);
const user = { name: 'Doom Squad', abbr: 'DOO', color: '#e3350d', color2: '#16224a' };

/** The CPU teams snake-draft ten each from everyone the user didn't take. */
function draft(seed: number): Mon[][] {
  let a = seed;
  const rng = () => (a = (a * 48271) % 2147483647) / 2147483647;
  const pool = POKEMON.filter((m) => !doomSquad.includes(m));
  const cpu: Mon[][] = LEAGUE.map(() => []);
  for (let round = 0; round < 10; round++) {
    for (const roster of round % 2 ? [...cpu].reverse() : cpu) {
      const m = cpuTeamPick(pool, roster, rng);
      pool.splice(pool.indexOf(m), 1);
      roster.push(m);
    }
  }
  return [doomSquad, ...cpu];
}

describe('Season Draft CPU strength', () => {
  it('gives the CPU teams no Franchise gym or Elite boost', () => {
    const { input } = finishSeasonDraft(user, draft(1), 1);
    expect(input.teams).toHaveLength(1 + LEAGUE.length);
    for (const t of input.teams) expect(t.boost ?? 0).toBe(0);
  });

  it('lets a strong draft compete over 200 seasons', () => {
    const seasons = 200;
    let wins = 0;
    let last = 0;
    for (let seed = 1; seed <= seasons; seed++) {
      const { result } = finishSeasonDraft(user, draft(seed), seed);
      wins += result.user.w;
      if (result.user.rank === result.user.teams) last++;
    }
    expect(wins / seasons).toBeGreaterThanOrEqual(7);
    expect(last / seasons).toBeLessThan(0.5);
  });
});
