import { describe, expect, it } from 'vitest';
import { POKEMON, monByDex } from '../data/pokemon';
import { RANKED_EXCLUDED, RANKED_LEGENDARIES, isRankedLegal } from '../multiplayer/shared/roster';
import { cpuDraftPool } from './kantoDraft';
import { REGIONS, inPool, isHeldBack, openRegionIds, poolMons } from './regions';

const GEN5 = Array.from({ length: 156 }, (_, i) => 494 + i);
/** Gen 5 Pokémon that were hand-tuned and in every franchise pool before the rest of Gen 5 arrived. */
const ALREADY_IN = [530, 534, 553, 571, 609, 612, 628, 635, 637];
const LEGENDARY = [494, 638, 639, 640, 641, 642, 643, 644, 645, 646, 647, 648, 649];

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

  it('stay out of every franchise pool, free agency and CPU gym draft, except the nine already in', () => {
    const combos = [[], ['johto'], ['johto', 'hoenn'], ['johto', 'hoenn', 'sinnoh']];
    for (const unlocked of combos) {
      const dexes = poolMons(openRegionIds(unlocked)).map((m) => m.dex);
      expect(dexes.filter((d) => d >= 494 && d <= 649).sort((a, b) => a - b)).toEqual(ALREADY_IN.slice().sort((a, b) => a - b));
      for (const dex of GEN5) expect(inPool(dex, openRegionIds(unlocked)), `#${dex}`).toBe(ALREADY_IN.includes(dex));
    }
    for (const dex of GEN5) expect(isHeldBack(dex)).toBe(!ALREADY_IN.includes(dex));
    for (const r of REGIONS) expect(cpuDraftPool(r).filter((m) => m.dex >= 494)).toEqual([]);
  });

  it('are in Quick Play and Social, which deal from the whole game', () => {
    expect(poolMons().filter((m) => m.dex >= 494 && m.dex <= 649)).toHaveLength(156);
  });
});
