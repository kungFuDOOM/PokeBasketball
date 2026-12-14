import { describe, expect, it } from 'vitest';
import type { PokeType, SpecialKind } from '../data/pokemon';
import { FX_STYLES, MAX_DECALS, MAX_FX_PARTICLES, SpecialFx, decalFade, decalGrow, type FxView } from './specialFx';
import type { Player } from './types';

const player = (type: PokeType = 'Water', special: SpecialKind = 'quake', over: object = {}) => ({
  x: 47, y: 25, z: 0, vx: 0, vy: 0, size: 1, heightFt: 6, fire: false,
  fx: { surge: 0, phase: 0, slow: 0, lockin: false },
  mon: { types: [type], special },
  ...over,
}) as unknown as Player;

const view: FxView = {
  floorTop: 98,
  depthPx: 3.2,
  projectInto(out, x, y, z) { out.x = x * 5; out.y = 98 + y * 3.2 - z * 7; out.s = 7; },
};

/** Records every rect drawn. */
function fakeCtx() {
  const rects: number[][] = [];
  const ctx = { globalAlpha: 1, fillStyle: '', fillRect: (...r: number[]) => void rects.push(r) };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, rects };
}

describe('splash curves', () => {
  it('grows to full size and holds, then fades to nothing', () => {
    expect(decalGrow(0)).toBeLessThan(0.3);
    expect(decalGrow(0.35)).toBeCloseTo(1);
    expect(decalGrow(1)).toBeCloseTo(1);
    expect(decalFade(0.2)).toBe(1);
    expect(decalFade(0.8)).toBeLessThan(1);
    expect(decalFade(1)).toBe(0);
  });
});

describe('SpecialFx', () => {
  it('draws every type in whole pixels, never above the floor', () => {
    for (const type of Object.keys(FX_STYLES) as PokeType[]) {
      const fx = new SpecialFx();
      // Cast by the far sideline, so the splash has to be clipped.
      fx.cast(player(type, 'surge', { y: 2 }), []);
      const { ctx, rects } = fakeCtx();
      for (let i = 0; i < 6; i++) {
        fx.update(0.1, []);
        fx.drawGround(ctx, view);
      }
      expect(rects.length, type).toBeGreaterThan(50);
      for (const [x, y, w, h] of rects) {
        expect(Number.isInteger(x) && Number.isInteger(y), type).toBe(true);
        expect(w > 0 && h > 0, type).toBe(true);
        expect(y, type).toBeGreaterThanOrEqual(view.floorTop);
      }
    }
  });

  it('stays inside its pools and clears itself', () => {
    const fx = new SpecialFx();
    const victims = Array.from({ length: 5 }, () => ({ victim: player(), mult: 1 }));
    for (let i = 0; i < 40; i++) fx.cast(player(), victims);
    expect(fx.activeDecals).toBe(MAX_DECALS);
    expect(fx.liveParticles).toBeLessThanOrEqual(MAX_FX_PARTICLES);
    for (let i = 0; i < 20; i++) fx.update(0.1, []);
    expect(fx.activeDecals + fx.activeRings + fx.liveParticles).toBe(0);
  });

  it('rings each victim of a freeze, or just the caster of a self-buff', () => {
    const fx = new SpecialFx();
    fx.cast(player('Ice', 'freeze'), [{ victim: player(), mult: 1 }, { victim: player(), mult: 0 }]);
    expect(fx.activeRings).toBe(2);
    const self = new SpecialFx();
    self.cast(player('Fire', 'blaze'), []);
    expect(self.activeRings).toBe(1);
  });

  it('kicks the camera briefly, except for quakes (the game shakes those)', () => {
    const quake = new SpecialFx();
    quake.cast(player(), []);
    expect(Math.abs(quake.shakeX) + Math.abs(quake.shakeY)).toBe(0);
    const surge = new SpecialFx();
    surge.cast(player('Electric', 'surge'), []);
    let moved = 0;
    for (let i = 0; i < 15; i++) {
      surge.update(1 / 60, []);
      expect(Math.abs(surge.shakeX)).toBeLessThanOrEqual(2);
      expect(Math.abs(surge.shakeY)).toBeLessThanOrEqual(2);
      if (surge.shakeX || surge.shakeY) moved++;
    }
    expect(moved).toBeGreaterThan(0);
    expect(Math.abs(surge.shakeX) + Math.abs(surge.shakeY)).toBe(0);
  });

  it('trails a buffed runner, and not with reduced motion', () => {
    const runner = player('Electric', 'surge', { vx: 10, fx: { surge: 5, phase: 0, slow: 0, lockin: false } });
    const fx = new SpecialFx();
    fx.update(0.06, [runner]);
    expect(fx.activeGhosts).toBe(1);
    const calm = new SpecialFx(true);
    calm.cast(player('Electric', 'surge'), []);
    calm.update(0.06, [runner]);
    expect(calm.activeGhosts).toBe(0);
    expect(Math.abs(calm.shakeX) + Math.abs(calm.shakeY)).toBe(0);
  });
});
