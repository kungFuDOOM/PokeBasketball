// Visuals for the special moves: a type-colored splash painted on the floor, a burst of particles, a ring under
// whoever gets hit, a faint trail while a buff lasts and a tiny camera kick. Display only: nothing here is read by
// the simulation. Everything lives in fixed pools and is drawn as whole-pixel rects, so it stays crisp when the
// 480×270 canvas is scaled up, and drawing never allocates.
import { TYPE_COLORS, type PokeType } from '../data/pokemon';
import { clamp, rand, type Player } from './types';

export interface ScreenPt { x: number; y: number; s: number }

/** The camera: writes where a court point lands into `out`. */
export interface FxView {
  projectInto(out: ScreenPt, x: number, y: number, z: number): void;
  /** Screen y of the far sideline: floor effects never climb above it onto the ad board. */
  readonly floorTop: number;
  /** Screen pixels per foot of court depth. */
  readonly depthPx: number;
}

export const MAX_DECALS = 12;
export const MAX_FX_PARTICLES = 160;
const MAX_RINGS = 16;
const MAX_GHOSTS = 48;
const TRAIL_EVERY = 0.05;
const TRAIL_LIFE = 0.26;
const SHAKE_TIME = 0.18;
const SHAKE_PX = 2;
/** The quake's reach in game.ts: its floor splash covers exactly that. */
const QUAKE_FT = 14;
const TAU = Math.PI * 2;
/** Where the String Shot web's cross threads sit, as shares of its radius. */
const WEB_THREADS = [0.36, 0.66] as const;
/** The dark line just outside a bright rim, so it reads on pale wood as well as on indigo. */
const EDGE = '#1a1230';

interface Style {
  /** Floor splash radius in feet and how long it stays, seconds. */
  r: number;
  life: number;
  /** Outline, pool fill and highlight. */
  main: string;
  fill: string;
  light: string;
  /** Bright rim color, for types whose own color sinks into a dark court. */
  glow: string;
}

const style = (type: PokeType, r: number, life: number, fill: string, light: string, glow: string = TYPE_COLORS[type]): Style => ({ r, life, main: TYPE_COLORS[type], fill, light, glow });

/** One look per primary type (a Pokémon's special is set by it). */
export const FX_STYLES: Record<PokeType, Style> = {
  Water: style('Water', QUAKE_FT, 1.2, '#2f63d6', '#e6f4ff'),
  Fire: style('Fire', 8, 1.1, '#e3350d', '#ffcb05'),
  Dragon: style('Dragon', 8, 1.1, '#43209e', '#ff8a2a'),
  Electric: style('Electric', 7, 0.9, '#ffe066', '#ffffff'),
  Normal: style('Normal', 9.5, 0.85, '#e9e7d8', '#ffffff', '#fff3b8'),
  Flying: style('Flying', 9.5, 1, '#cfc2ff', '#ffffff', '#b49cff'),
  Ground: style('Ground', QUAKE_FT, 1.1, '#c49a45', '#f3dda0'),
  Rock: style('Rock', QUAKE_FT, 1.1, '#8a7a2c', '#ddd08a'),
  Fighting: style('Fighting', QUAKE_FT, 0.95, '#e8632a', '#ffd9a0'),
  Psychic: style('Psychic', 9.5, 1.1, '#ff8fb3', '#fff0f6', '#ff4f9a'),
  Fairy: style('Fairy', 9.5, 1.1, '#f4b6d2', '#ffffff', '#ff8fd0'),
  Steel: style('Steel', 9.5, 1, '#8f90ab', '#ffffff', '#c4d4f4'),
  Ghost: style('Ghost', 9.5, 1.1, '#4a3470', '#efe6ff', '#b07cff'),
  Dark: style('Dark', 9.5, 1.1, '#241c20', '#c9b8c8', '#8b1e3f'),
  Poison: style('Poison', 9.5, 1.1, '#6e2470', '#ffd0ff', '#e05ae8'),
  Ice: style('Ice', 12, 1.1, '#bfefff', '#ffffff', '#5fd8f0'),
  Grass: style('Grass', 12, 1.2, '#4f9e3a', '#e4f7a8', '#8fe04a'),
  Bug: style('Bug', 10, 1.1, '#8a9a12', '#f4ffd0'),
};

/** Fast out, soft landing. */
export const easeOut = (k: number) => 1 - (1 - clamp(k, 0, 1)) ** 3;
/** Splash radius as a share of full size, `k` of the way through its life. */
export const decalGrow = (k: number) => 0.2 + 0.8 * easeOut(k / 0.35);
/** Splash opacity: solid, then fading out over the last 45%, in eight hard steps (pixel art doesn't melt). */
export const decalFade = (k: number) => Math.ceil(clamp((1 - k) / 0.45, 0, 1) * 8) / 8;

/** Cheap repeatable noise in 0..1, so ragged edges and sparks don't need stored state. */
const noise = (n: number) => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

interface Decal { on: boolean; type: PokeType; x: number; y: number; age: number; seed: number }
interface Ring { on: boolean; type: PokeType; who: Player | null; age: number; life: number; r: number; strength: number }
interface Ghost { x: number; y: number; z: number; life: number; color: string; wide: number }

type Shape = 'dot' | 'streak' | 'plus' | 'chunk' | 'leaf' | 'bubble';
interface Bit {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; max: number;
  color: string; size: number;
  gravity: number;
  /** Random sideways wobble, feet per second (sparks, leaves, wisps). */
  jitter: number;
  shape: Shape;
}

interface Burst {
  n: number;
  shape: Shape;
  /** Outward speed, upward speed (ft/s), gravity (negative rises), wobble, size in px, lifetime. */
  out: number; up: number; gravity: number; jitter: number; size: number; life: number;
}

const b = (n: number, shape: Shape, out: number, up: number, gravity: number, jitter: number, size: number, life: number): Burst => ({ n, shape, out, up, gravity, jitter, size, life });

const BURSTS: Record<PokeType, Burst> = {
  Water: b(44, 'dot', 15, 15, 34, 0, 2, 0.8),
  Fire: b(40, 'dot', 8, 13, -5, 5, 3, 0.9),
  Dragon: b(36, 'dot', 8, 8, -5, 6, 2, 0.8),
  Electric: b(30, 'dot', 14, 6, 4, 30, 2, 0.45),
  Normal: b(24, 'streak', 26, 3, 0, 0, 1, 0.4),
  Flying: b(26, 'streak', 18, 7, -2, 8, 1, 0.55),
  Ground: b(34, 'dot', 13, 6, 16, 0, 3, 0.65),
  Rock: b(22, 'chunk', 10, 14, 34, 0, 3, 0.85),
  Fighting: b(30, 'streak', 24, 9, 14, 0, 2, 0.4),
  Psychic: b(26, 'plus', 8, 8, -3, 4, 2, 1),
  Fairy: b(30, 'plus', 8, 8, -2, 5, 2, 1),
  Steel: b(22, 'plus', 11, 7, 6, 0, 2, 0.8),
  Ghost: b(30, 'dot', 7, 9, -6, 8, 3, 1),
  Dark: b(30, 'dot', 9, 6, -4, 5, 3, 0.9),
  Poison: b(28, 'bubble', 8, 8, -4, 6, 3, 1),
  Ice: b(40, 'plus', 16, 12, 14, 3, 2, 0.95),
  Grass: b(44, 'leaf', 13, 11, 9, 12, 2, 1.2),
  Bug: b(28, 'streak', 16, 5, 10, 4, 1, 0.6),
};

export class SpecialFx {
  private decals: Decal[] = Array.from({ length: MAX_DECALS }, () => ({ on: false, type: 'Normal', x: 0, y: 0, age: 0, seed: 0 }));
  private rings: Ring[] = Array.from({ length: MAX_RINGS }, () => ({ on: false, type: 'Normal', who: null, age: 0, life: 0, r: 0, strength: 1 }));
  private ghosts: Ghost[] = Array.from({ length: MAX_GHOSTS }, () => ({ x: 0, y: 0, z: 0, life: 0, color: '', wide: 0 }));
  private bits: Bit[] = Array.from({ length: MAX_FX_PARTICLES }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, color: '', size: 1, gravity: 0, jitter: 0, shape: 'dot' }));
  private nextDecal = 0;
  private nextRing = 0;
  private nextGhost = 0;
  private nextBit = 0;
  private trailT = 0;
  private shakeT = 0;
  private seed = 0;
  // The splash being drawn: screen center, radii, and the far edge of the floor.
  private cx = 0;
  private cy = 0;
  private rx = 0;
  private ry = 0;
  private top = 0;
  private at: ScreenPt = { x: 0, y: 0, s: 1 };

  /** prefers-reduced-motion (`calm`): no shake, no trails, and splashes that just appear and fade. */
  constructor(public calm = false) {}

  get activeDecals() { return this.decals.reduce((n, d) => n + (d.on ? 1 : 0), 0); }
  get activeRings() { return this.rings.reduce((n, r) => n + (r.on ? 1 : 0), 0); }
  get activeGhosts() { return this.ghosts.reduce((n, g) => n + (g.life > 0 ? 1 : 0), 0); }
  /** Live burst particles (they count against the renderer's particle cap). */
  get liveParticles() {
    let n = 0;
    for (let i = 0; i < this.bits.length; i++) if (this.bits[i].life > 0) n++;
    return n;
  }

  /** A special move was used. */
  cast(player: Player, hits: readonly { victim: Player; mult: number }[]) {
    const type = player.mon.types[0];
    const kind = player.mon.special;
    const d = this.decals[this.nextDecal];
    this.nextDecal = (this.nextDecal + 1) % MAX_DECALS;
    d.on = true; d.type = type; d.x = player.x; d.y = player.y; d.age = 0; d.seed = ++this.seed * 17;

    if (kind === 'quake' || kind === 'freeze') {
      for (const h of hits) this.ring(type, h.victim, kind === 'freeze' ? 0.7 : 0.5, kind === 'freeze' ? 4.8 : 3.8, h.mult > 0 ? 1 : 0.35);
    } else this.ring(type, player, 0.45, 3.5, 1);

    this.burst(type, player.x, player.y);
    // The quake already shakes the whole game; every other special gets a small kick of its own.
    if (kind !== 'quake' && !this.calm) this.shakeT = SHAKE_TIME;
  }

  private ring(type: PokeType, who: Player, life: number, r: number, strength: number) {
    const g = this.rings[this.nextRing];
    this.nextRing = (this.nextRing + 1) % MAX_RINGS;
    g.on = true; g.type = type; g.who = who; g.age = 0; g.life = life; g.r = r; g.strength = strength;
  }

  private burst(type: PokeType, x: number, y: number) {
    const s = BURSTS[type];
    const st = FX_STYLES[type];
    const n = this.calm ? Math.ceil(s.n / 3) : s.n;
    for (let i = 0; i < n; i++) {
      const q = this.bits[this.nextBit];
      this.nextBit = (this.nextBit + 1) % MAX_FX_PARTICLES;
      const a = (i / n) * TAU + rand(-0.25, 0.25);
      const sp = rand(s.out * 0.4, s.out);
      q.x = x + Math.cos(a) * 1.2;
      q.y = y + Math.sin(a) * 1.2;
      q.z = rand(0.2, 2.5);
      q.vx = Math.cos(a) * sp;
      q.vy = Math.sin(a) * sp * 0.7;
      q.vz = rand(s.up * 0.35, s.up);
      q.max = s.life;
      q.life = rand(s.life * 0.55, s.life);
      q.color = i % 3 === 0 ? st.light : i % 3 === 1 ? st.glow : st.fill;
      // These pool colors are too dark for a particle: use the rim color instead.
      if (i % 3 === 2 && (type === 'Dragon' || type === 'Ghost' || type === 'Poison')) q.color = st.glow;
      q.size = s.size + (i % 4 === 0 ? 1 : 0);
      q.gravity = s.gravity;
      q.jitter = this.calm ? 0 : s.jitter;
      q.shape = s.shape;
    }
  }

  /** Ages every effect and lays down buff trails behind whoever is moving. */
  update(dt: number, players: readonly Player[]) {
    if (dt <= 0) return;
    this.shakeT = Math.max(0, this.shakeT - dt);
    for (const d of this.decals) {
      if (!d.on) continue;
      d.age += dt;
      if (d.age >= FX_STYLES[d.type].life) d.on = false;
    }
    for (const r of this.rings) {
      if (!r.on) continue;
      r.age += dt;
      if (r.age >= r.life) { r.on = false; r.who = null; }
    }
    for (const q of this.bits) {
      if (q.life <= 0) continue;
      q.life -= dt;
      q.vz -= q.gravity * dt;
      q.x += (q.vx + (q.jitter ? rand(-q.jitter, q.jitter) : 0)) * dt;
      q.y += q.vy * dt;
      q.z = Math.max(0, q.z + q.vz * dt);
      // Landed water and rubble stop dead instead of sliding.
      if (q.z === 0 && q.gravity > 0) { q.vx *= 0.6; q.vy *= 0.6; q.vz = 0; }
    }
    for (const g of this.ghosts) if (g.life > 0) g.life -= dt;

    if (this.calm) return;
    this.trailT += dt;
    if (this.trailT < TRAIL_EVERY) return;
    this.trailT %= TRAIL_EVERY;
    for (const p of players) {
      const buffed = p.fx.surge > 0 || p.fx.phase > 0 || p.fx.lockin || (p.fire && p.mon.special === 'blaze');
      if (!buffed || Math.hypot(p.vx, p.vy) <= 2) continue;
      const g = this.ghosts[this.nextGhost];
      this.nextGhost = (this.nextGhost + 1) % MAX_GHOSTS;
      g.x = p.x; g.y = p.y; g.z = p.z + p.heightFt * 0.35;
      g.life = TRAIL_LIFE;
      g.color = TYPE_COLORS[p.mon.types[0]];
      g.wide = p.size;
    }
  }

  /** Camera kick in whole pixels, decaying; (0, 0) when idle. */
  get shakeX() { return this.shakeT > 0 ? Math.round(Math.sin(this.shakeT * 140) * SHAKE_PX * (this.shakeT / SHAKE_TIME)) : 0; }
  get shakeY() { return this.shakeT > 0 ? Math.round(Math.cos(this.shakeT * 110) * SHAKE_PX * (this.shakeT / SHAKE_TIME)) : 0; }

  // ---------- floor layer: drawn under every player and the ball ----------

  drawGround(ctx: CanvasRenderingContext2D, view: FxView) {
    this.top = view.floorTop;
    // Oldest first, so the newest splash is on top.
    for (let i = 0; i < MAX_DECALS; i++) {
      const d = this.decals[(this.nextDecal + i) % MAX_DECALS];
      if (d.on) this.drawDecal(ctx, view, d);
    }
    for (const r of this.rings) if (r.on && r.who) this.drawHitRing(ctx, view, r, r.who);
    for (const g of this.ghosts) {
      if (g.life <= 0) continue;
      view.projectInto(this.at, g.x, g.y, g.z);
      const k = g.life / TRAIL_LIFE;
      const w = Math.max(2, Math.round(g.wide * this.at.s * 0.9 * k));
      ctx.globalAlpha = 0.42 * k;
      ctx.fillStyle = g.color;
      ctx.fillRect(Math.round(this.at.x - w / 2), Math.round(this.at.y - w / 2), w, w);
      ctx.fillRect(Math.round(this.at.x - w / 4), Math.round(this.at.y + w / 2 + 2), Math.ceil(w / 2), 2);
    }
    ctx.globalAlpha = 1;
  }

  /** Centers the pixel ellipse on a court point with a radius in feet. */
  private place(view: FxView, x: number, y: number, ft: number) {
    view.projectInto(this.at, x, y, 0);
    this.cx = Math.round(this.at.x);
    this.cy = Math.round(this.at.y);
    this.rx = ft * this.at.s;
    this.ry = this.rx * clamp(view.depthPx / this.at.s, 0.45, 0.55);
  }

  /** A rect on the floor, cut off at the far sideline. */
  private px(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    if (y < this.top) return;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }

  /** A filled pixel ellipse in 2px rows; `ragged` frays the sides for liquid and smoke. */
  private pool(ctx: CanvasRenderingContext2D, color: string, alpha: number, f: number, ragged = 0, phase = 0) {
    const rx = this.rx * f;
    const ry = this.ry * f;
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) {
      const v = (dy + 1) / ry;
      if (v * v >= 1) continue;
      let w = rx * Math.sqrt(1 - v * v);
      if (ragged) w *= 1 + ragged * Math.sin(dy * 0.55 + phase);
      const half = Math.round(w / 2) * 2;
      if (half <= 0) continue;
      this.px(ctx, this.cx - half, this.cy + dy, half * 2, 2);
    }
  }

  /** A ring of chunky pixels at `f` of the radius. `gap` skips every nth one; `wob` ripples the edge. */
  private hoop(ctx: CanvasRenderingContext2D, color: string, alpha: number, f: number, size = 2, gap = 0, wob = 0, phase = 0, solid = false) {
    const rx = this.rx * f;
    const ry = this.ry * f;
    // `solid` packs the pixels close enough to make an unbroken line.
    const n = clamp(Math.round((rx + ry) * (solid ? 4 : 1.5) / size), 12, solid ? 360 : 160);
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    for (let i = 0; i < n; i++) {
      if (gap && i % gap === 0) continue;
      const a = (i / n) * TAU;
      const k = wob ? 1 + wob * Math.sin(a * 7 + phase) : 1;
      this.px(ctx, this.cx + Math.cos(a) * rx * k - size / 2, this.cy + Math.sin(a) * ry * k - size / 2, size, size);
    }
  }

  /** The dark line that sets a bright ring off from the floor, 2px outside `f`. */
  private edge(ctx: CanvasRenderingContext2D, alpha: number, f: number, wob = 0, phase = 0) {
    this.hoop(ctx, EDGE, 0.6 * alpha, f + 2.5 / Math.max(1, this.rx), 2, 0, wob, phase, true);
  }

  /** The bold outline: dark edge, 3px of color, highlight just inside. */
  private rim(ctx: CanvasRenderingContext2D, color: string, light: string, alpha: number, f = 1, wob = 0, phase = 0) {
    this.edge(ctx, alpha, f, wob, phase);
    this.hoop(ctx, color, alpha, f, 3, 0, wob, phase, true);
    this.hoop(ctx, light, alpha, f - 2 / Math.max(1, this.rx), 2, 0, wob, phase, true);
  }

  /** Short glints twinkling across the inside of a splash. */
  private shimmer(ctx: CanvasRenderingContext2D, color: string, alpha: number, t: number, seed: number) {
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    const step = Math.floor(t * 10);
    for (let i = 0; i < 30; i++) {
      if ((step + i) % 3 === 0) continue;
      this.block(ctx, noise(seed + i + 3) * TAU, 0.15 + 0.72 * noise(seed + i + 33), 4 + (i % 3) * 2, 2);
    }
  }

  /** A fat four-point sparkle. */
  private star(ctx: CanvasRenderingContext2D, a: number, f: number, arm: number, lift = 0) {
    const x = this.cx + Math.cos(a) * this.rx * f;
    const y = this.cy + Math.sin(a) * this.ry * f - lift;
    this.px(ctx, x - arm, y - 1, arm * 2, 2);
    this.px(ctx, x - 1, y - arm, 2, arm * 2);
    this.px(ctx, x - 2, y - 2, 4, 4);
  }

  /** Tongues of energy rising off a splash. */
  private wisps(ctx: CanvasRenderingContext2D, color: string, light: string, alpha: number, t: number, seed: number) {
    ctx.globalAlpha = alpha;
    for (let i = 0; i < 10; i++) {
      const an = noise(seed + i) * TAU;
      const f = 0.3 + noise(seed + i + 25) * 0.65;
      const rise = Math.round(((t * 0.9 + noise(seed + i + 50)) % 1) * 24);
      ctx.fillStyle = color;
      this.block(ctx, an, f, 4, 6, rise);
      this.block(ctx, an - 2 / this.rx, f, 2, 5, rise - 4);
      ctx.fillStyle = light;
      this.block(ctx, an, f, 2, 4, rise + 5);
    }
  }

  /** A pixel line between two points given as (angle, share of radius), in the current color and alpha. */
  private ray(ctx: CanvasRenderingContext2D, a0: number, f0: number, a1: number, f1: number, size = 1) {
    const x0 = this.cx + Math.cos(a0) * this.rx * f0;
    const y0 = this.cy + Math.sin(a0) * this.ry * f0;
    const dx = this.cx + Math.cos(a1) * this.rx * f1 - x0;
    const dy = this.cy + Math.sin(a1) * this.ry * f1 - y0;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / size));
    for (let i = 0; i <= n; i++) this.px(ctx, x0 + (dx * i) / n, y0 + (dy * i) / n, size, size);
  }

  /** A block standing on the floor at (angle, share of radius), `lift` px up. */
  private block(ctx: CanvasRenderingContext2D, a: number, f: number, w: number, h: number, lift = 0) {
    this.px(ctx, this.cx + Math.cos(a) * this.rx * f - w / 2, this.cy + Math.sin(a) * this.ry * f - h - lift, w, h);
  }

  private drawDecal(ctx: CanvasRenderingContext2D, view: FxView, d: Decal) {
    const st = FX_STYLES[d.type];
    const k = d.age / st.life;
    const calm = this.calm;
    // Reduced motion holds one full-size frame and only fades it.
    const t = calm ? 0.3 : d.age;
    const grow = calm ? 1 : decalGrow(k);
    const a = decalFade(k);
    this.place(view, d.x, d.y, st.r * grow);
    const s = d.seed;

    switch (d.type) {
      case 'Water': {
        const wave = t * 9;
        this.pool(ctx, st.fill, 0.34 * a, 1, 0.05, wave);
        this.pool(ctx, st.main, 0.3 * a, 0.72, 0.09, -wave);
        this.pool(ctx, '#96c4ff', 0.22 * a, 0.4, 0.12, wave);
        // Ripples running out to a white edge.
        this.edge(ctx, a, 1, 0.03, wave);
        this.hoop(ctx, st.light, 0.9 * a, 1, 3, 9, 0.03, wave);
        this.hoop(ctx, '#bfe0ff', 0.7 * a, calm ? 0.66 : 0.3 + ((t * 1.3) % 0.65), 2, 4, 0.04, -wave);
        this.hoop(ctx, st.light, 0.45 * a, calm ? 0.38 : 0.15 + ((t * 1.3 + 0.35) % 0.65), 1, 3, 0.05, wave);
        // Foam clumps riding the surface.
        ctx.fillStyle = st.light;
        ctx.globalAlpha = 0.75 * a;
        for (let i = 0; i < 18; i++) {
          const an = noise(s + i) * TAU;
          const f = 0.25 + 0.68 * noise(s + i + 40);
          const w = 3 + Math.floor(noise(s + i + 80) * 3) * 2;
          this.block(ctx, an, f, w, 2);
          this.block(ctx, an, f, w - 2, 1, 2);
        }
        // Lumps of foam piled along the rim.
        ctx.fillStyle = st.light;
        ctx.globalAlpha = 0.85 * a;
        for (let i = 0; i < 16; i++) {
          const an = (i / 16) * TAU + noise(s + i + 11) * 0.25;
          this.block(ctx, an, 0.98, 6 + (i % 3) * 2, 3);
          this.block(ctx, an, 0.98, 4, 2, 3);
        }
        // The splash: fat droplets arcing off the rim, each with a smaller one trailing it.
        if (!calm && k < 0.5) {
          ctx.globalAlpha = 0.95;
          for (let i = 0; i < 22; i++) {
            const an = (i / 22) * TAU + noise(s + i) * 0.2;
            const p = k / 0.5;
            const q = Math.max(0, p - 0.14);
            const high = 7 + noise(s + i + 7) * 11;
            const lift = Math.round(Math.sin(p * Math.PI) * high);
            ctx.fillStyle = i % 3 ? '#bfe0ff' : st.light;
            this.block(ctx, an, 0.94 + p * 0.22, 4, 4, lift);
            this.block(ctx, an, 0.94 + p * 0.22, 2, 6, lift - 1);
            this.block(ctx, an, 0.94 + q * 0.22, 3, 2, Math.round(Math.sin(q * Math.PI) * high));
          }
        }
        break;
      }
      case 'Fire': {
        // A hot core inside a wider orange glow, all thin enough to leave the court lines showing.
        this.pool(ctx, '#ff5a0a', 0.26 * a, 1, 0.06, t * 8);
        this.pool(ctx, '#ff9d00', 0.26 * a, 0.72, 0.1, -t * 10);
        this.pool(ctx, '#ffe04a', 0.34 * a, 0.42, 0.16, t * 12);
        this.rim(ctx, '#ff5a0a', '#ffd23a', a, 1, 0.04, t * 14);
        // Chunky flame tongues around the rim, flickering.
        const step = calm ? 0 : Math.floor(t * 14);
        ctx.globalAlpha = 0.92 * a;
        for (let i = 0; i < 20; i++) {
          const an = (i / 20) * TAU;
          const h = 9 + Math.floor(noise(s + i * 3 + step) * 11);
          const half = Math.ceil(h / 2);
          ctx.fillStyle = '#e3350d';
          this.block(ctx, an, 1, 8, half);
          this.block(ctx, an, 1, 4, h);
          ctx.fillStyle = '#ff9d00';
          this.block(ctx, an, 1, 4, half, 1);
          this.block(ctx, an, 1, 2, 4, h - 2);
          ctx.fillStyle = '#ffe866';
          this.block(ctx, an, 1, 2, half - 1, 1);
        }
        // Embers lifting out of the burst.
        for (let i = 0; i < 18; i++) {
          const rise = (t * 1.3 + noise(s + i + 50)) % 1;
          const size = rise < 0.6 ? 3 : 2;
          ctx.fillStyle = i % 2 ? '#ffe866' : '#ff9d00';
          ctx.globalAlpha = a;
          this.block(ctx, noise(s + i) * TAU, 0.15 + noise(s + i + 25) * 0.7, size, size, Math.round(rise * 28));
        }
        break;
      }
      case 'Dragon': {
        this.pool(ctx, '#1d0b08', 0.3 * a, 0.55, 0.12, s);
        this.pool(ctx, st.fill, 0.26 * a, 1, 0.06, t * 8);
        this.pool(ctx, '#ee8130', 0.4 * a, 0.34, 0.15, -t * 11);
        this.edge(ctx, a, 1, 0.04, t * 14);
        this.hoop(ctx, st.main, 0.9 * a, 1, 3, 0, 0.04, t * 14);
        this.hoop(ctx, st.light, 0.8 * a, 0.86, 2, 3, 0.07, -t * 12);
        // Flame tongues licking up off the ring.
        const step = calm ? 0 : Math.floor(t * 14);
        ctx.globalAlpha = 0.8 * a;
        for (let i = 0; i < 18; i++) {
          const an = (i / 18) * TAU;
          const h = 3 + Math.floor(noise(s + i * 3 + step) * 7);
          ctx.fillStyle = st.main;
          this.block(ctx, an, 0.98, 3, h);
          ctx.fillStyle = st.light;
          this.block(ctx, an, 0.98, 1, Math.ceil(h / 2), h - 1);
        }
        break;
      }
      case 'Electric': {
        this.pool(ctx, st.fill, 0.2 * a, 1);
        this.edge(ctx, a, 0.8);
        this.hoop(ctx, st.main, 0.95 * a, 0.8, 2);
        this.hoop(ctx, st.light, 0.7 * a, 0.62, 1, 3);
        const step = calm ? 0 : Math.floor(t * 18);
        for (let i = 0; i < 10; i++) {
          // Each arc jumps to a new jagged path every few frames.
          let an = (i / 10) * TAU + (noise(s + i + step) - 0.5) * 0.5;
          let f = 0.8;
          ctx.fillStyle = (i + step) % 3 ? st.main : st.light;
          ctx.globalAlpha = a;
          for (let j = 0; j < 3; j++) {
            const an2 = an + (noise(s + i * 7 + j + step) - 0.5) * 0.55;
            const f2 = f + 0.13;
            this.ray(ctx, an, f, an2, f2, j === 0 ? 2 : 1);
            an = an2;
            f = f2;
          }
        }
        break;
      }
      case 'Normal': {
        this.pool(ctx, st.glow, 0.24 * a, 0.9);
        this.shimmer(ctx, st.light, 0.8 * a, t, s);
        this.rim(ctx, st.glow, st.light, a, 0.9);
        const slide = calm ? 0 : (t * 2.2) % 0.3;
        for (let i = 0; i < 20; i++) {
          const an = (i / 20) * TAU + noise(s + i) * 0.2;
          const f = 0.55 + noise(s + i + 20) * 0.25 + slide;
          ctx.fillStyle = i % 3 ? st.light : st.glow;
          ctx.globalAlpha = a;
          this.ray(ctx, an, f, an, f + 0.3, i % 2 ? 2 : 3);
        }
        break;
      }
      case 'Flying': {
        this.pool(ctx, st.glow, 0.24 * a, 0.97);
        this.shimmer(ctx, st.light, 0.7 * a, t, s);
        this.rim(ctx, st.glow, st.light, a);
        // Wind arcs corkscrewing outward.
        for (let i = 0; i < 6; i++) {
          const turn = (i / 6) * TAU + t * 7;
          const f0 = 0.3 + (i % 3) * 0.24;
          ctx.fillStyle = i % 2 ? st.light : st.glow;
          ctx.globalAlpha = a;
          for (let j = 0; j < 7; j++) this.ray(ctx, turn + j * 0.2, f0 + j * 0.035, turn + (j + 1) * 0.2, f0 + (j + 1) * 0.035, j > 3 ? 3 : 2);
        }
        break;
      }
      case 'Ground': {
        this.pool(ctx, st.fill, 0.22 * a, 1, 0.04, s);
        this.edge(ctx, a, 1, 0.03, s);
        this.hoop(ctx, st.main, 0.9 * a, 1, 3, 0, 0.03, s);
        this.hoop(ctx, st.light, 0.85 * a, 0.95, 2, 3);
        // Jagged cracks running out from the caster.
        for (let i = 0; i < 9; i++) {
          let an = (i / 9) * TAU + noise(s + i) * 0.4;
          let f = 0.08;
          ctx.fillStyle = '#4a3112';
          ctx.globalAlpha = 0.8 * a;
          for (let j = 0; j < 4; j++) {
            const an2 = (i / 9) * TAU + noise(s + i * 5 + j) * 0.45;
            const f2 = f + 0.16 + noise(s + i + j * 11) * 0.07;
            this.ray(ctx, an, f, an2, f2, j < 2 ? 2 : 1);
            if (j === 1) this.ray(ctx, an2, f2, an2 + (i % 2 ? 0.3 : -0.3), f2 + 0.17);
            an = an2;
            f = f2;
          }
        }
        // Dust kicked up along the front.
        ctx.fillStyle = st.light;
        ctx.globalAlpha = 0.6 * a;
        for (let i = 0; i < 22; i++) this.block(ctx, (i / 22) * TAU, 1.02, 3 + (i % 3), 2 + (i % 2), calm ? 1 : Math.round(k * 5 * noise(s + i)));
        break;
      }
      case 'Rock': {
        this.pool(ctx, st.fill, 0.22 * a, 1, 0.05, s);
        this.edge(ctx, a, 1);
        this.hoop(ctx, st.main, 0.9 * a, 1, 3, 6);
        this.hoop(ctx, st.light, 0.85 * a, 0.95, 2, 3);
        // Chunks heave out of the floor, then settle.
        const hop = calm ? 0 : Math.abs(Math.sin(Math.min(1, k / 0.6) * Math.PI * 2)) * (1 - Math.min(1, k / 0.6));
        for (let i = 0; i < 14; i++) {
          const an = (i / 14) * TAU + noise(s + i) * 0.4;
          const f = 0.45 + noise(s + i + 30) * 0.5;
          const w = 4 + Math.floor(noise(s + i + 60) * 4);
          const lift = Math.round(hop * (14 + noise(s + i + 90) * 10));
          ctx.globalAlpha = 0.95 * a;
          ctx.fillStyle = '#5c4a1e';
          this.block(ctx, an, f, w, w - 1, lift);
          ctx.fillStyle = st.main;
          this.block(ctx, an, f, w - 2, w - 3, lift + 2);
          ctx.fillStyle = st.light;
          this.block(ctx, an, f, 2, 1, lift + w - 2);
        }
        break;
      }
      case 'Fighting': {
        this.pool(ctx, st.fill, 0.22 * a, 0.9);
        this.edge(ctx, a, 0.82);
        this.hoop(ctx, st.main, 0.95 * a, 0.82, 3);
        this.hoop(ctx, st.light, 0.75 * a, 0.58, 2, 4);
        // Comic-book impact spikes: thick at the ring, sharp at the tip.
        for (let i = 0; i < 10; i++) {
          const an = (i / 10) * TAU + 0.2;
          const tip = i % 2 ? 1.02 : 1.2;
          ctx.fillStyle = i % 2 ? '#ff8a00' : st.main;
          ctx.globalAlpha = 0.95 * a;
          this.ray(ctx, an - 0.09, 0.82, an, tip, 2);
          this.ray(ctx, an + 0.09, 0.82, an, tip, 2);
          this.ray(ctx, an, 0.82, an, tip - 0.06, 2);
          ctx.fillStyle = st.light;
          this.ray(ctx, an, 0.86, an, 0.96);
        }
        break;
      }
      case 'Psychic':
      case 'Fairy': {
        const fairy = d.type === 'Fairy';
        this.pool(ctx, st.glow, 0.26 * a, 0.97);
        this.pool(ctx, st.fill, 0.24 * a, 0.62, 0.08, t * 7);
        this.shimmer(ctx, st.light, 0.85 * a, t, s);
        this.rim(ctx, st.glow, st.light, a, 1, 0.025, t * 16);
        this.hoop(ctx, st.light, 0.8 * a, 0.68, 2, fairy ? 2 : 4, 0.05, -t * 12);
        this.wisps(ctx, st.glow, st.light, 0.9 * a, t, s);
        // Sparkles orbiting the rim.
        const count = fairy ? 12 : 8;
        for (let i = 0; i < count; i++) {
          const an = (i / count) * TAU + t * (fairy && i % 2 ? -2.5 : 3.5);
          ctx.fillStyle = fairy && i % 3 === 1 ? '#bfefff' : fairy && i % 3 === 2 ? '#ffe9a8' : st.light;
          ctx.globalAlpha = a;
          this.star(ctx, an, fairy ? 0.6 + (i % 3) * 0.2 : 1, (calm ? i : Math.floor(t * 8) + i) % 2 ? 6 : 4, 4 + (i % 3) * 3);
        }
        break;
      }
      case 'Steel': {
        this.pool(ctx, st.glow, 0.28 * a, 0.95);
        this.shimmer(ctx, st.light, 0.85 * a, t, s);
        this.rim(ctx, st.glow, st.light, a);
        this.hoop(ctx, st.main, 0.85 * a, 0.6, 3, 5);
        // Glints chase round the rim.
        ctx.fillStyle = st.light;
        ctx.globalAlpha = a;
        for (let i = 0; i < 6; i++) this.star(ctx, (i / 6) * TAU + t * 5, 1, 7, 3);
        for (let i = 0; i < 8; i++) this.ray(ctx, (i / 8) * TAU, 0.66, (i / 8) * TAU, 0.84, 2);
        break;
      }
      case 'Ghost':
      case 'Dark':
      case 'Poison': {
        this.pool(ctx, st.fill, (d.type === 'Dark' ? 0.34 : 0.28) * a, 0.97, 0.1, t * 6);
        this.pool(ctx, st.glow, 0.24 * a, 0.72, 0.1, -t * 8);
        this.shimmer(ctx, st.light, 0.75 * a, t, s);
        this.rim(ctx, st.glow, st.light, a, 1, 0.05, t * 9);
        this.hoop(ctx, st.light, 0.75 * a, 0.68, 2, 3, 0.14, -t * 7);
        if (d.type === 'Poison') {
          for (let i = 0; i < 12; i++) {
            const an = (i / 12) * TAU;
            ctx.fillStyle = st.glow;
            ctx.globalAlpha = a;
            this.block(ctx, an, 1, 6, 3);
            this.block(ctx, an, 1, 4, 4, 3);
            this.block(ctx, an, 1, 2, 3, 7);
          }
          // Bubbles welling up.
          for (let i = 0; i < 12; i++) {
            const an = noise(s + i) * TAU;
            const f = 0.25 + noise(s + i + 25) * 0.65;
            const rise = calm ? 4 : Math.round(((t * 0.9 + noise(s + i + 50)) % 1) * 20);
            const w = 4 + (i % 3) * 2;
            ctx.fillStyle = i % 2 ? st.light : st.glow;
            ctx.globalAlpha = 0.9 * a;
            this.block(ctx, an, f, w, 2, rise);
            this.block(ctx, an, f, w, 2, rise + w);
            this.block(ctx, an - (w / 2 + 1) / this.rx, f, 2, w - 2, rise + 2);
            this.block(ctx, an + (w / 2 + 1) / this.rx, f, 2, w - 2, rise + 2);
          }
        } else {
          // Dark's tongues are smoke, not light.
          this.wisps(ctx, d.type === 'Dark' ? st.fill : st.glow, d.type === 'Dark' ? st.glow : st.light, 0.95 * a, t, s);
          // Ghost lights circling the rim; dark energy just smoulders.
          ctx.fillStyle = st.light;
          ctx.globalAlpha = a;
          for (let i = 0; i < 6; i++) this.star(ctx, (i / 6) * TAU + (d.type === 'Ghost' ? t * 3 : 0), 1, 5, 5 + (i % 2) * 5);
        }
        break;
      }
      case 'Ice': {
        this.pool(ctx, st.fill, 0.26 * a, 1, 0.03, s);
        this.pool(ctx, st.glow, 0.2 * a, 0.6);
        this.rim(ctx, st.glow, st.light, a);
        this.hoop(ctx, st.light, 0.85 * a, 0.78, 2, 2);
        ctx.fillStyle = st.light;
        ctx.globalAlpha = 0.75 * a;
        for (let i = 0; i < 8; i++) this.ray(ctx, (i / 8) * TAU, 0.12, (i / 8) * TAU, 0.78, 2);
        // Tall shards standing up around the edge.
        for (let i = 0; i < 18; i++) {
          const an = (i / 18) * TAU + 0.26;
          const h = 10 + Math.floor(noise(s + i) * 10);
          ctx.globalAlpha = a;
          ctx.fillStyle = EDGE;
          this.block(ctx, an, 1.02, 10, 2, -2);
          ctx.fillStyle = st.glow;
          this.block(ctx, an, 1.02, 8, Math.ceil(h / 3));
          this.block(ctx, an, 1.02, 6, Math.ceil((h * 2) / 3));
          this.block(ctx, an, 1.02, 2, h);
          ctx.fillStyle = st.light;
          this.block(ctx, an, 1.02, 2, h - 3, 1);
        }
        // Flakes drifting down over the frost.
        ctx.fillStyle = st.light;
        ctx.globalAlpha = a;
        for (let i = 0; i < 14; i++) {
          const fall = (t * 0.6 + noise(s + i + 50)) % 1;
          this.star(ctx, noise(s + i + 70) * TAU + t, 0.2 + noise(s + i + 25) * 0.7, 3 + (i % 2) * 2, Math.round(22 * (1 - fall)));
        }
        break;
      }
      case 'Grass': {
        this.pool(ctx, st.fill, 0.28 * a, 0.97, 0.06, s);
        this.pool(ctx, st.glow, 0.18 * a, 0.6, 0.1, t * 5);
        this.rim(ctx, st.glow, st.light, a, 1, 0.04, s);
        this.hoop(ctx, st.light, 0.75 * a, 0.7, 2, 2);
        // A storm of leaves circling both ways.
        for (let i = 0; i < 36; i++) {
          const an = (i / 36) * TAU + t * (i % 2 ? 1.6 : -1.1);
          const f = 0.3 + noise(s + i) * 0.75;
          const lift = 3 + Math.round(noise(s + i + 9) * 12 + (calm ? 0 : Math.sin(t * 7 + i) * 3));
          ctx.globalAlpha = a;
          if (i % 4) {
            // A leaf: two offset slivers over a dark underside, with a bright vein.
            ctx.fillStyle = EDGE;
            this.block(ctx, an, f, 8, 2, lift - 2);
            ctx.fillStyle = i % 2 ? st.glow : st.main;
            this.block(ctx, an, f, 8, 4, lift);
            this.block(ctx, an + 3 / this.rx, f, 6, 2, lift + 4);
            ctx.fillStyle = st.light;
            this.block(ctx, an, f, 4, 1, lift + 2);
          } else {
            ctx.fillStyle = st.light;
            this.block(ctx, an, f, 3, 3, lift + 4);
          }
        }
        break;
      }
      case 'Bug': {
        this.pool(ctx, st.fill, 0.18 * a, 0.95);
        this.edge(ctx, a, 0.95);
        this.hoop(ctx, st.main, 0.9 * a, 0.95, 3, 0, 0, 0, true);
        // A web: spokes and two sagging threads.
        ctx.fillStyle = st.light;
        ctx.globalAlpha = 0.75 * a;
        for (let i = 0; i < 10; i++) {
          const an = (i / 10) * TAU;
          const next = ((i + 1) / 10) * TAU;
          this.ray(ctx, an, 0, an, 0.95);
          for (const f of WEB_THREADS) {
            this.ray(ctx, an, f, (an + next) / 2, f * 0.88);
            this.ray(ctx, (an + next) / 2, f * 0.88, next, f);
          }
        }
        break;
      }
    }
    ctx.globalAlpha = 1;
  }

  /** The flash and widening ring under someone a special lands on (or under a self-buff's caster). */
  private drawHitRing(ctx: CanvasRenderingContext2D, view: FxView, r: Ring, who: Player) {
    const st = FX_STYLES[r.type];
    const k = r.age / r.life;
    const a = decalFade(k) * r.strength;
    this.place(view, who.x, who.y, r.r * (this.calm ? 1 : 0.35 + 0.65 * easeOut(k / 0.6)));
    if (k < 0.3) this.pool(ctx, st.light, 0.6 * a, 0.9);
    else this.pool(ctx, st.glow, 0.34 * a, 0.9);
    this.rim(ctx, st.glow, st.light, a);
    if (r.type === 'Ice') {
      // Frost crystals around a chilled player's feet.
      ctx.fillStyle = st.light;
      ctx.globalAlpha = a;
      for (let i = 0; i < 6; i++) this.star(ctx, (i / 6) * TAU + 0.4, 1, 5, 4);
    } else if (r.type === 'Grass') {
      // Leaves snagged round a slowed player's feet.
      ctx.globalAlpha = a;
      for (let i = 0; i < 8; i++) {
        const an = (i / 8) * TAU + 0.4;
        ctx.fillStyle = st.glow;
        this.block(ctx, an, 1, 7, 3, 2);
        ctx.fillStyle = st.light;
        this.block(ctx, an, 1, 3, 2, 5);
      }
    }
    ctx.globalAlpha = 1;
  }

  // ---------- air layer: burst particles, drawn over the players like the other particles ----------

  drawAir(ctx: CanvasRenderingContext2D, view: FxView) {
    for (let i = 0; i < MAX_FX_PARTICLES; i++) {
      const q = this.bits[i];
      if (q.life <= 0) continue;
      view.projectInto(this.at, q.x, q.y, q.z);
      const x = Math.round(this.at.x);
      const y = Math.round(this.at.y);
      const s = q.size;
      ctx.globalAlpha = clamp((q.life / q.max) * 1.8, 0, 1);
      ctx.fillStyle = q.color;
      switch (q.shape) {
        case 'streak': {
          // A short smear pointing back along the motion.
          const dx = Math.abs(q.vx) >= Math.abs(q.vy) ? Math.sign(q.vx) : 0;
          if (dx) ctx.fillRect(dx > 0 ? x - 5 : x, y, 6, s);
          else ctx.fillRect(x, y - 2, s, 4);
          break;
        }
        case 'plus':
          // Bigger sparkles get 2px arms.
          ctx.fillRect(x - s, y, s * 2 + 1, Math.min(s, 2));
          ctx.fillRect(x, y - s, Math.min(s, 2), s * 2 + 1);
          break;
        case 'chunk':
          ctx.fillRect(x, y, s + 1, s);
          ctx.fillStyle = '#ddd08a';
          ctx.fillRect(x, y, 2, 1);
          break;
        case 'leaf': {
          // Flips as it flutters.
          const flip = Math.floor(q.life * 10) % 2;
          ctx.fillRect(x, y, flip ? 3 : 2, flip ? 1 : 2);
          ctx.fillRect(x + 1, y + (flip ? 1 : -1), 2, 1);
          break;
        }
        case 'bubble':
          ctx.fillRect(x - s, y - s, s * 2, 1);
          ctx.fillRect(x - s, y + s, s * 2, 1);
          ctx.fillRect(x - s - 1, y - s + 1, 1, s * 2 - 1);
          ctx.fillRect(x + s, y - s + 1, 1, s * 2 - 1);
          break;
        default:
          ctx.fillRect(x, y, s, s);
      }
    }
    ctx.globalAlpha = 1;
  }
}
