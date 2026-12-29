import { describe, expect, it } from 'vitest';
import { POKEMON } from '../data/pokemon';
import { isLegendary } from '../multiplayer/shared/roster';
import { FA_SCRUB_MAX_OVR, FA_STAR_FINAL_OVR, isFaScrub, potentialOf } from './league';
import { REGIONS, inPool, openRegionIds } from './regions';

const POS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
const scrubsFor = (unlocked: string[]) => POKEMON.filter((m) => inPool(m.dex, openRegionIds(unlocked)) && isFaScrub(m.dex));

describe('franchise free-agent scrub rule', () => {
  it('passes base-form low cards', () => {
    for (const d of [19, 10, 13, 161, 265]) expect(isFaScrub(d), String(d)).toBe(true);
  });
  it('rejects mid and final evolutions', () => {
    for (const d of [20 /* Raticate */, 14 /* Kakuna */, 65 /* Alakazam */, 254 /* Sceptile */, 24]) expect(isFaScrub(d), String(d)).toBe(false);
  });
  it('rejects legendaries and strong single-stage cards', () => {
    for (const d of [144, 150, 249, 384, 483, 115 /* Kangaskhan */, 131]) expect(isFaScrub(d), String(d)).toBe(false);
  });
  it('rejects starter and pseudo-legendary lines at the base form', () => {
    const lines = [1, 4, 7, 152, 155, 158, 252, 255, 258, 387, 390, 393, 147, 246, 371, 374, 443, 304, 287];
    for (const d of lines) expect(isFaScrub(d), String(d)).toBe(false);
  });
  it('keeps every accepted card under both caps', () => {
    for (const m of POKEMON.filter((x) => isFaScrub(x.dex))) {
      expect(m.ovr).toBeLessThanOrEqual(FA_SCRUB_MAX_OVR);
      expect(potentialOf(m.dex).ovr).toBeLessThan(FA_STAR_FINAL_OVR);
      expect(isLegendary(m.dex)).toBe(false);
    }
  });
  it('leaves signable options at every position for each unlock set', () => {
    const sets: string[][] = [[], ['johto'], ['johto', 'hoenn'], ['johto', 'hoenn', 'sinnoh'], ['johto', 'hoenn', 'sinnoh', 'unova'], ['johto', 'hoenn', 'sinnoh', 'unova', 'kalos'], ['johto', 'hoenn', 'sinnoh', 'unova', 'kalos', 'alola']];
    expect(REGIONS.map((r) => r.id)).toEqual(['kanto', 'johto', 'hoenn', 'sinnoh', 'unova', 'kalos', 'alola']);
    for (const set of sets) for (const p of POS) expect(scrubsFor(set).filter((m) => m.pos === p).length, `${set.join('+')} ${p}`).toBeGreaterThan(0);
  });
  it('region-locked scrubs are still out of the pool', () => {
    expect(isFaScrub(161)).toBe(true);
    expect(inPool(161, openRegionIds([]))).toBe(false);
    expect(scrubsFor([]).some((m) => m.dex === 161)).toBe(false);
    expect(scrubsFor(['johto']).some((m) => m.dex === 161)).toBe(true);
  });
});
