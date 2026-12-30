// Poké Jam trailer #2, rendered from the real game engine.
// Seeded CPU-vs-CPU games on the Indigo Plateau court are scanned for highlights, then replayed frame by
// frame (slow motion on the big moments) between title scenes: the opening jump ball, the 287-Pokémon
// wall, the draft clock, Kyogre vs Groudon, the badge case, evolution and a $PJAM end card.
// scripts/render-trailer.mjs captures the frames and scores the result; open /trailer.html?play in the
// dev server to preview it in real time.
import '../framed';
import '../fonts.css';
import { COURTS, courtFor, type CourtStyle } from '../data/courts';
import { LEAGUE } from '../franchise/league';
import { HOENN, JOHTO, type RegionDef } from '../franchise/regions';
import { POKEMON, monByDex, TYPE_COLORS, type Mon } from '../data/pokemon';
import { Game, IDEAL_RELEASE, type Sfx } from '../game/game';
import { CourtView } from '../screens/threept.view';
import { summarize } from '../threept/contest';
import { ContestRun, type ShootInput } from '../threept/run';
import type { BallResult, RackId } from '../threept/types';
import { Announcer, CLIPS } from '../game/announcer';
import { DUNK_MOVES } from '../game/hud';
import { Renderer, VH, VW } from '../game/render';
import { getSprite, preload } from '../game/sprites';
import { oopSpot, type PracticeDrill } from '../game/practice';
import type { GameConfig, GameEvent, Marker, TeamDef } from '../game/types';
import type { BoardAd } from '../data/ads';
import { badgeSvg } from '../ui/badges';
import { tier } from '../util';

export const FPS = 30;
/**
 * Which cut to render (?cut=…): 'main' (the launch trailer), 'vertical' (9:16 for TikTok / Reels / Shorts),
 * 'franchise' (the season story), 'top5' (a countdown of the best plays), 'online' (a sub-30-second
 * multiplayer announcement: Social is live, Ranked is coming, Pack Battles teased) or 'watch' (an 18-second
 * spot for Play / Watch / Sim: spectate at 1x, 2x or 4x, skip, or sim straight to the final) or 'training'
 * (an 18-second spot for the Training drills and the new Alley-Oop drill, filmed on real practice games with
 * their floor markers) or 'ranked' (a 20-second Season 1 launch spot: placements, the real tier badges up to Zenith).
 */
type Cut = 'main' | 'vertical' | 'franchise' | 'top5' | 'online' | 'watch' | 'training' | 'ranked' | 'challenges' | 'packs' | 'regions' | 'regionslive' | 'threept' | 'ads' | 'holders' | 'hype' | 'gen';
const CUT: Cut = (['vertical', 'franchise', 'top5', 'online', 'watch', 'training', 'ranked', 'challenges', 'packs', 'regions', 'regionslive', 'threept', 'ads', 'holders', 'hype', 'gen'] as const).find((c) => c === new URLSearchParams(location.search).get('cut')) ?? 'main';
const VERTICAL = CUT === 'vertical';
/** The top 5 cut is dressed as a 90s sports highlight show ("POKé CENTER"). */
const RETRO = CUT === 'top5';
const W = VERTICAL ? 1080 : 1920;
const H = VERTICAL ? 1920 : 1080;
/** Game-canvas zoom: 4 shows the whole 480x270 court at 1080p; vertical crops a 135x240 window around the ball. */
const BG_ZOOM = VERTICAL ? 8 : 4;
const STEP = 1 / 60;

// ---------- deterministic simulation ----------

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A game whose every random roll comes from its own seeded stream, so replays match the scan exactly. */
class SeededGame {
  g: Game;
  private rng: () => number;
  step = 0;

  constructor(seed: number, cfg?: GameConfig) {
    this.rng = mulberry32(seed);
    this.g = this.seeded(() => new Game(cfg ?? { home: HOME, away: AWAY, quarterLen: 120, difficulty: 'pro', court: COURT }));
  }

  private seeded<T>(fn: () => T): T {
    const orig = Math.random;
    Math.random = this.rng;
    try {
      return fn();
    } finally {
      Math.random = orig;
    }
  }

  advance(n: number) {
    this.seeded(() => {
      for (let i = 0; i < n; i++) {
        this.g.update(STEP);
        this.step++;
      }
    });
  }
}

const mons = (dexes: number[]) => dexes.map(monByDex);
const gym = (name: string, dexes: number[]): TeamDef => {
  const t = LEAGUE.find((x) => x.name === name)!;
  return { name: t.name, abbr: t.abbr, color: t.color, color2: t.color2, human: false, roster: mons(dexes) };
};
const pallet = (dexes: number[]): TeamDef => ({ name: 'Pallet Town', abbr: 'PAL', color: '#3b6fd8', color2: '#16224a', human: false, roster: mons(dexes) });
/** The online cut's head-to-head draft, in each side's pick order. */
const ONLINE_PICKS = { you: [6, 445, 25, 448, 143], rival: [150, 149, 254, 196, 9] };
/** The update being launched. Change this block for the next generation. */
const GEN = {
  gen: 7,
  region: 'ALOLA',
  dex: [722, 809] as [number, number],
  /** Already in the game before the update (hand-tuned favorites): never featured. */
  old: new Set([724, 730, 745, 778, 807]),
  /** Two all-new fives, PG to C. */
  home: [743, 795, 785, 787, 791],
  away: [802, 786, 798, 763, 792],
  /** The title card's two legends, and the end card's five. */
  art: [791, 792] as [number, number],
  row: [727, 792, 791, 800, 785],
  when: 'OUT NOW',
  wallLine: 'EVERY GEN 7 POKéMON · ILIMA TO CHAMPION KUKUI',
  court: { name: 'Alola Elite', color: '#e07a2f', color2: '#3a1c08', venue: 'Alola League', floor: 'ALOLA' },
};
const genNew = () => POKEMON.filter((m) => m.dex >= GEN.dex[0] && m.dex <= GEN.dex[1] && !GEN.old.has(m.dex));

/** Each cut has its own matchup and floor. */
const MATCHUPS: Record<Cut, { home: TeamDef; away: TeamDef; court: CourtStyle }> = {
  main: { home: pallet([25, 381, 6, 445, 382]), away: gym('Indigo Elite', [151, 94, 150, 383, 149]), court: COURTS['Indigo Elite'] },
  vertical: { home: pallet([25, 6, 448, 445, 143]), away: gym('Saffron Psychics', [65, 94, 150, 376, 248]), court: COURTS['Saffron Psychics'] },
  franchise: { home: pallet([25, 6, 9, 3, 143]), away: gym('Cerulean Cascades', [121, 134, 131, 130, 382]), court: COURTS['Cerulean Cascades'] },
  top5: { home: pallet([151, 381, 384, 149, 249]), away: gym('Cinnabar Volcanoes', [59, 157, 146, 244, 250]), court: COURTS['Cinnabar Volcanoes'] },
  // Two trainers online, each with the five they drafted head to head (one per position).
  online: {
    home: { name: 'You', abbr: 'YOU', color: '#3b6fd8', color2: '#16224a', human: false, roster: mons(ONLINE_PICKS.you) },
    away: { name: 'Rival', abbr: 'RVL', color: '#e3350d', color2: '#4a0d04', human: false, roster: mons(ONLINE_PICKS.rival) },
    court: COURTS['Pallet Town'],
  },
  watch: { home: pallet([25, 6, 9, 3, 143]), away: gym('Viridian Quakes', [34, 31, 112, 51, 76]), court: COURTS['Viridian Quakes'] },
  // Training: your five (PG to C) against Brock's gym, like the real drills.
  ranked: {
    home: { name: 'You', abbr: 'YOU', color: '#3b6fd8', color2: '#16224a', human: false, roster: mons(ONLINE_PICKS.you) },
    away: { name: 'Rival', abbr: 'RVL', color: '#e3350d', color2: '#4a0d04', human: false, roster: mons(ONLINE_PICKS.rival) },
    court: COURTS['Indigo Elite'],
  },
  // Generation launch: two all-new fives on the new region's league floor (see GEN).
  gen: {
    home: { name: `${GEN.court.floor[0]}${GEN.court.floor.slice(1).toLowerCase()} Legends`, abbr: 'LEG', color: GEN.court.color, color2: GEN.court.color2, human: false, roster: mons(GEN.home) },
    away: { name: `${GEN.court.floor[0]}${GEN.court.floor.slice(1).toLowerCase()} Storm`, abbr: 'STM', color: '#e3350d', color2: '#3a0c06', human: false, roster: mons(GEN.away) },
    court: {
      ...courtFor({ name: GEN.court.name, color: GEN.court.color, color2: GEN.court.color2 }),
      venue: GEN.court.venue, logo: 'Elite', floorText: GEN.court.floor,
      board: `GEN ${GEN.gen} ★ ${GEN.region} ★ NEW POKéMON ★ PLAY FREE AT POKEJAM.XYZ`,
    },
  },
  hype: { home: pallet([25, 6, 445, 448, 143]), away: gym('Indigo Elite', [151, 94, 150, 384, 149]), court: COURTS['Indigo Elite'] },
  holders: { home: pallet([25, 6, 9, 3, 143]), away: gym('Indigo Elite', [151, 94, 150, 383, 149]), court: COURTS['Pallet Town'] },
  ads: { home: pallet([25, 6, 9, 3, 143]), away: gym('Indigo Elite', [151, 94, 150, 383, 149]), court: COURTS['Indigo Elite'] },
  threept: { home: pallet([25, 6, 9, 3, 143]), away: gym('Indigo Elite', [151, 94, 150, 383, 149]), court: COURTS['Pallet Town'] },
  regionslive: { home: pallet([25, 6, 9, 3, 143]), away: gym('Indigo Elite', [151, 94, 150, 383, 149]), court: COURTS['Indigo Elite'] },
  regions: { home: pallet([25, 6, 9, 3, 143]), away: gym('Indigo Elite', [151, 94, 150, 383, 149]), court: COURTS['Indigo Elite'] },
  packs: { home: pallet([254, 448, 6, 445, 248]), away: gym('Saffron Psychics', [65, 257, 212, 9, 149]), court: COURTS['Saffron Psychics'] },
  challenges: {
    home: { name: 'You', abbr: 'YOU', color: '#3b6fd8', color2: '#16224a', human: false, roster: mons(ONLINE_PICKS.you) },
    away: { name: 'Rival', abbr: 'RVL', color: '#e3350d', color2: '#4a0d04', human: false, roster: mons(ONLINE_PICKS.rival) },
    court: COURTS['Pallet Town'],
  },
  training: { home: gym('Pewter Boulders', [74, 95, 111, 76, 142]), away: pallet([25, 448, 6, 445, 143]), court: COURTS['Pewter Boulders'] },
};
const { home: HOME, away: AWAY, court: COURT } = MATCHUPS[CUT];

// ---------- highlight scan ----------

interface Highlight {
  seed: number;
  step: number;
  kind: 'dunk' | 'three' | 'block' | 'fire' | 'buzzer';
  player: number;
  oop: boolean;
  spin: boolean;
  dist: number;
  score: number;
}

interface Scan {
  seed: number;
  quarterSteps: number[];
  end: number;
  highlights: Highlight[];
  score: [number, number];
}

function scanGame(seed: number): Scan {
  const sg = new SeededGame(seed);
  const g = sg.g;
  const quarterSteps: number[] = [];
  const highlights: Highlight[] = [];
  const dunkInfo = new Map<number, { spin: boolean; dist: number; oop: boolean }>();
  const lastOop = new Map<number, number>();
  while (g.phase !== 'final' && sg.step < 60 * 60 * 20) {
    const before = new Set(g.players.filter((p) => p.state === 'dunk').map((p) => p.id));
    sg.advance(1);
    for (const p of g.players) {
      if (p.state === 'dunk' && p.dunk && !before.has(p.id)) {
        dunkInfo.set(p.id, { spin: p.dunk.spin, dist: Math.hypot(p.dunk.x1 - p.dunk.x0, p.dunk.y1 - p.dunk.y0), oop: p.dunk.oop });
      }
    }
    for (const e of g.events.splice(0)) {
      const k = sg.step;
      if (e.kind === 'quarter') quarterSteps.push(k);
      else if (e.kind === 'oop') lastOop.set(e.player.id, k);
      else if (e.kind === 'score' && e.how === 'dunk') {
        const d = dunkInfo.get(e.player.id) ?? { spin: false, dist: 0, oop: false };
        const oop = d.oop || k - (lastOop.get(e.player.id) ?? -999) < 90;
        highlights.push({ seed, step: k, kind: 'dunk', player: e.player.id, oop, spin: d.spin, dist: d.dist, score: (oop ? 4 : 0) + (d.spin ? 2 : 0) + d.dist / 4 });
      } else if (e.kind === 'score' && e.points === 3) {
        highlights.push({ seed, step: k, kind: 'three', player: e.player.id, oop: false, spin: false, dist: 0, score: 1 });
      } else if (e.kind === 'block') {
        highlights.push({ seed, step: k, kind: 'block', player: e.player.id, oop: false, spin: false, dist: 0, score: 2 });
      } else if (e.kind === 'fire' && e.on) {
        highlights.push({ seed, step: k, kind: 'fire', player: e.player.id, oop: false, spin: false, dist: 0, score: 2 });
      } else if (e.kind === 'buzzerbeater') {
        highlights.push({ seed, step: k, kind: 'buzzer', player: e.player.id, oop: false, spin: false, dist: 0, score: 3 + e.points });
      }
    }
    g.sfx.length = 0;
  }
  return { seed, quarterSteps, end: sg.step, highlights, score: [g.score[0], g.score[1]] };
}

// ---------- timeline ----------

interface ClipPlan {
  h: Highlight;
  start: number; // first sim step
  per: number[]; // sim steps advanced on each frame (2 = real time, 1 = half-speed replay)
  eventFrame: number;
}

type Scene = 'tipoff' | 'logo' | 'wall' | 'clock' | 'legends' | 'badges' | 'evolve' | 'outro'
  | 'v-hook' | 'v-cards' | 'v-outro'
  | 'f-intro' | 'f-draft' | 'f-subs' | 'f-evolve' | 'f-champs'
  | 't-title' | 't-num'
  | 'o-live' | 'o-match' | 'o-draft' | 'o-ranked' | 'o-packs'
  | 'w-hook' | 'w-choice' | 'w-speed' | 'w-sim'
  | 'tr-hook' | 'tr-menu' | 'tr-stars'
  | 'rk-hook' | 'rk-place' | 'rk-climb' | 'rk-season'
  | 'c-hook' | 'c-list' | 'c-bonus' | 'c-prize'
  | 'p-hook'
  | 'r-hook' | 'r-johto' | 'r-hoenn' | 'r-wall' | 'r-unlock'
  | 'tp-hook' | 'tp-rules' | 'tp-score'
  | 'ad-hook' | 'ad-board' | 'ad-tiers' | 'ad-burn' | 'ad-steps'
  | 'h-hook' | 'h-signin' | 'h-hold' | 'h-free'
  | 'hy-hook' | 'hy-modes'
  | 'gen-hook' | 'gen-wall' | 'gen-outro';
type Segment =
  | { kind: Scene; t0: number; t1: number }
  | { kind: 'tp-clip'; t0: number; t1: number; from: number; label?: string }
  | { kind: 'tr-drill'; t0: number; t1: number; drill: TrainingDrill; seed: number; start: number; events: number[] }
  | { kind: 'clip'; t0: number; t1: number; plan: ClipPlan; style: 'hero' | 'montage'; rank?: number; lower?: string; dex?: number };

/** Builds the per-frame step schedule so the highlight lands on `eventAt` seconds into the slot. */
function plan(h: Highlight, scan: Scan, seconds: number, eventAt: number, slow: boolean): ClipPlan | null {
  const frames = Math.round(seconds * FPS);
  const eventFrame = Math.round(eventAt * FPS);
  const per = Array.from({ length: frames }, (_, f) => (slow && f >= eventFrame - 40 && f < eventFrame + 14 ? 1 : 2));
  const before = per.slice(0, eventFrame).reduce((a, b) => a + b, 0);
  const after = per.slice(eventFrame).reduce((a, b) => a + b, 0);
  const start = h.step - before;
  const end = h.step + after;
  if (start < 120 || end > scan.end - 30) return null;
  // A buzzer beater ends its quarter: the horn may come after the shot, never before the clip starts.
  const stop = h.kind === 'buzzer' ? h.step : end;
  if (scan.quarterSteps.some((q) => q > start - 200 && q < stop)) return null;
  return { h, start, per, eventFrame };
}

// ---------- drawing helpers ----------

const stage = document.querySelector<HTMLCanvasElement>('#stage')!;
stage.width = W;
stage.height = H;
const ctx = stage.getContext('2d')!;
ctx.imageSmoothingEnabled = false;

const PIXEL = '"Press Start 2P", monospace';
const SPORT = '"Barlow Condensed", "Arial Narrow", sans-serif';

function fireGradient(c: CanvasRenderingContext2D, size: number) {
  const g = c.createLinearGradient(0, -size / 2, 0, size / 2);
  g.addColorStop(0, '#fff7a8');
  g.addColorStop(0.35, '#ffcb05');
  g.addColorStop(0.75, '#ff7a00');
  g.addColorStop(1, '#e3350d');
  return g;
}

/** Chunky italic arcade text with a thick outline and drop shadow. */
function jamText(text: string, x: number, y: number, size: number, opts: { fill?: string | CanvasGradient; scale?: number; alpha?: number; maxW?: number } = {}) {
  ctx.save();
  ctx.font = `${size}px ${PIXEL}`;
  const w = ctx.measureText(text).width;
  const fit = Math.min(1, (opts.maxW ?? W - 160) / w);
  ctx.translate(x, y);
  ctx.scale((opts.scale ?? 1) * fit, (opts.scale ?? 1) * fit);
  ctx.transform(1, 0, -0.16, 1, 0, 0);
  ctx.globalAlpha = opts.alpha ?? 1;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#000';
  ctx.fillText(text, size * 0.14, size * 0.16);
  ctx.lineWidth = size * 0.3;
  ctx.strokeStyle = '#000';
  ctx.strokeText(text, 0, 0);
  ctx.lineWidth = size * 0.12;
  ctx.strokeStyle = '#e3350d';
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = opts.fill ?? fireGradient(ctx, size);
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function plainText(text: string, x: number, y: number, size: number, color = '#f2f0e6', font = SPORT, weight = 800, align: CanvasTextAlign = 'center') {
  ctx.save();
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#000';
  ctx.fillText(text, x + 4, y + 4);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** Pokémon battle text box, typed out over `typeDur` seconds. */
function battleBox(lines: string[], age: number, typeDur = 0.9) {
  const bx = VERTICAL ? 60 : 260;
  const by = H - (VERTICAL ? 330 : 250);
  const bw = W - 2 * bx;
  const bh = 170;
  ctx.save();
  ctx.fillStyle = '#f8f8f0';
  ctx.fillRect(bx - 10, by - 10, bw + 20, bh + 20);
  ctx.strokeStyle = '#2a3170';
  ctx.lineWidth = 6;
  ctx.strokeRect(bx, by, bw, bh);
  ctx.strokeRect(bx + 12, by + 12, bw - 24, bh - 24);
  ctx.font = `34px ${PIXEL}`;
  ctx.fillStyle = '#1c1c28';
  ctx.textBaseline = 'middle';
  let remaining = Math.floor((age / typeDur) * lines.reduce((a, l) => a + l.length, 0));
  lines.forEach((l, i) => {
    const shown = l.slice(0, Math.max(0, remaining));
    remaining -= l.length;
    ctx.fillText(shown, bx + 50, by + 60 + i * 56);
  });
  ctx.restore();
}

function sprite(dex: number, x: number, y: number, h: number, opts: { flip?: boolean; alpha?: number; white?: number } = {}) {
  const s = getSprite(dex, false);
  if (!s) return;
  const k = h / Math.max(s.w, s.h);
  const w = s.w * k;
  const hh = s.h * k;
  ctx.save();
  ctx.globalAlpha = opts.alpha ?? 1;
  ctx.translate(x, y);
  if (opts.flip) ctx.scale(-1, 1);
  ctx.drawImage(s.img, -w / 2, -hh, w, hh);
  if (opts.white) {
    ctx.globalAlpha = (opts.alpha ?? 1) * opts.white;
    ctx.drawImage(silhouette(dex), -w / 2, -hh, w, hh);
  }
  ctx.restore();
}

const silhouettes = new Map<number, HTMLCanvasElement>();
function silhouette(dex: number): HTMLCanvasElement {
  let c = silhouettes.get(dex);
  if (c) return c;
  const s = getSprite(dex, false)!;
  c = document.createElement('canvas');
  c.width = s.w;
  c.height = s.h;
  const g = c.getContext('2d')!;
  g.drawImage(s.img, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, s.w, s.h);
  silhouettes.set(dex, c);
  return c;
}

const TIER_COLORS: Record<string, [string, string]> = {
  dmd: ['#c084fc', '#f0abfc'], ame: ['#8b5cf6', '#a78bfa'], rby: ['#e3350d', '#ff7a59'],
  sap: ['#3b6fd8', '#7aa2ff'], emr: ['#21a366', '#5fe0a0'], gld: ['#d4a017', '#ffd866'], brz: ['#9a6a3a', '#c89a6a'],
};

function card(m: Mon, x: number, y: number, rot: number, scale: number) {
  const cw = 300;
  const ch = 420;
  const [c1, c2] = TIER_COLORS[tier(m.ovr)];
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(scale, scale);
  const g = ctx.createLinearGradient(-cw / 2, -ch / 2, cw / 2, ch / 2);
  g.addColorStop(0, c1);
  g.addColorStop(0.55, '#121736');
  g.addColorStop(1, '#0a0d1f');
  ctx.fillStyle = '#000';
  ctx.fillRect(-cw / 2 + 10, -ch / 2 + 12, cw, ch);
  ctx.fillStyle = g;
  ctx.fillRect(-cw / 2, -ch / 2, cw, ch);
  ctx.strokeStyle = c2;
  ctx.lineWidth = 6;
  ctx.strokeRect(-cw / 2, -ch / 2, cw, ch);
  ctx.restore();
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(scale, scale);
  ctx.font = `800 84px ${SPORT}`;
  ctx.fillStyle = c2;
  ctx.textBaseline = 'top';
  ctx.fillText(String(m.ovr), -cw / 2 + 20, -ch / 2 + 14);
  ctx.font = `800 40px ${SPORT}`;
  ctx.fillStyle = '#c9cdf0';
  ctx.textAlign = 'right';
  ctx.fillText(m.pos, cw / 2 - 20, -ch / 2 + 24);
  ctx.restore();
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(scale, scale);
  const s = getSprite(m.dex, false);
  if (s) {
    const k = 190 / Math.max(s.w, s.h);
    ctx.drawImage(s.img, -s.w * k / 2, 70 - s.h * k, s.w * k, s.h * k);
  }
  ctx.font = `800 48px ${SPORT}`;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(m.name.toUpperCase(), 0, 120);
  const types = m.types;
  types.forEach((t, i) => {
    const tw = 110;
    const tx = (i - (types.length - 1) / 2) * (tw + 10);
    ctx.fillStyle = TYPE_COLORS[t];
    ctx.fillRect(tx - tw / 2, 158, tw, 34);
    ctx.font = `800 24px ${SPORT}`;
    ctx.fillStyle = '#111';
    ctx.fillText(t.toUpperCase(), tx, 176);
  });
  ctx.restore();
}

function scanlines() {
  ctx.save();
  ctx.globalAlpha = 0.07;
  ctx.fillStyle = '#000';
  for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 2);
  ctx.restore();
}

const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

// ---------- callouts ----------

interface Callout {
  text: string;
  t0: number;
  dur: number;
  y: number;
  size: number;
  fill?: string;
  /** Chrome 90s-show lettering instead of the pixel font. */
  retro?: boolean;
}
let callouts: Callout[] = [];

function drawCallouts(t: number) {
  callouts = callouts.filter((c) => t < c.t0 + c.dur);
  for (const c of callouts) {
    const a = t - c.t0;
    if (a < 0) continue;
    const pop = a < 0.22 ? easeOutBack(a / 0.22) : 1;
    const shake = a < 0.45 ? (Math.random() - 0.5) * 18 : 0;
    const fade = clamp01((c.t0 + c.dur - t) / 0.2);
    if (c.retro) chromeText(c.text, W / 2 + shake, c.y + shake, c.size, { scale: 0.2 + 0.8 * pop, alpha: fade });
    else jamText(c.text, W / 2 + shake, c.y + shake, c.size, { scale: 0.2 + 0.8 * pop, alpha: fade, fill: c.fill });
  }
}

// ---------- announcer ----------

const announcer = new Announcer(mulberry32(31));
const clipLength = new Map<string, number>();
/** Clip lengths, so the announcer never talks over himself (the audio pass mixes the recordings in). */
async function loadAnnouncer() {
  const ac = new OfflineAudioContext(1, 1, 44100);
  await Promise.all(CLIPS.map(async (c) => {
    try {
      const buf = await (await fetch(`${import.meta.env.BASE_URL}announcer/${c}.mp3`)).arrayBuffer();
      clipLength.set(c, (await ac.decodeAudioData(buf)).duration);
    } catch { /* missing clip: he skips that line */ }
  }));
}

/** Scenes that aren't a filmed game call the announcer themselves; he never talks over himself. */
let annBusy = -Infinity;
function say(t: number, clip: string, force = false) {
  const len = clipLength.get(clip);
  if (len === undefined || (!force && t < annBusy)) return;
  cue(t, `ann:${clip}`);
  annBusy = t + len + 0.08;
}
/** A line that must be said: it waits for him to finish the current one instead of talking over it. */
function sayNext(t: number, clip: string) {
  const len = clipLength.get(clip);
  if (len === undefined) return;
  const at = Math.max(t, annBusy);
  cue(at, `ann:${clip}`);
  annBusy = at + len + 0.08;
}

// ---------- cue sheet for the audio pass ----------

export interface Cue { t: number; sound: string }
const cues: Cue[] = [];
const cue = (t: number, sound: string) => cues.push({ t: Math.round(t * 1000) / 1000, sound });

// ---------- live games ----------

const fps = FPS;
let segments: Segment[] = [];
let total = 0;
const bgCanvas = document.createElement('canvas');
const clipCanvas = document.createElement('canvas');
let bg: { sg: SeededGame; r: Renderer } | null = null;
let clip: { sg: SeededGame; r: Renderer; seg: Segment & { kind: 'clip' }; f: number } | null = null;

/** Crop window that follows the ball; zoom must divide 1920 evenly so pixels stay square. */
const crop = { x: VW / 2, y: VH / 2 };

function drawGame(r: Renderer, sg: SeededGame, canvas: HTMLCanvasElement, steps: number, t: number, onEvents?: (e: GameEvent[], t: number) => void, sfxOut = false, zoom = 4) {
  sg.advance(steps);
  const events = sg.g.events.splice(0);
  const sfx = sg.g.sfx.splice(0) as Sfx[];
  r.handle(events, sg.g);
  onEvents?.(events, t);
  if (sfxOut) {
    for (const s of sfx) cue(t, s);
    // The arena announcer calls the filmed games, on the same moments he calls in the real game.
    const call = announcer.next(events, t, (c) => clipLength.get(c) ?? 1.5);
    if (call) cue(t, `ann:${call.clip}`);
  }
  r.draw(sg.g, steps * STEP);
  const cw = W / zoom;
  const ch = H / zoom;
  if (zoom === 4 && !VERTICAL) {
    ctx.drawImage(canvas, 0, 0, VW, VH, 0, 0, W, H);
    return;
  }
  const b = sg.g.ball;
  const at = r.screenOf(b.x, b.y, Math.min(b.z, 6));
  crop.x += (at.x - crop.x) * 0.2;
  crop.y += (at.y - 10 - crop.y) * 0.2;
  const sx = Math.round(Math.max(0, Math.min(VW - cw, crop.x - cw / 2)));
  const sy = Math.round(Math.max(0, Math.min(VH - ch, crop.y - ch / 2)));
  ctx.drawImage(canvas, sx, sy, cw, ch, 0, 0, W, H);
}

function scorebug(g: Game) {
  ctx.save();
  const x = W / 2 - 330;
  const y = 28;
  ctx.fillStyle = '#05060f';
  ctx.fillRect(x, y, 660, 70);
  ctx.strokeStyle = '#2a3170';
  ctx.lineWidth = 4;
  ctx.strokeRect(x, y, 660, 70);
  const team = (i: 0 | 1, tx: number) => {
    ctx.fillStyle = g.teams[i].color;
    ctx.fillRect(tx, y + 4, 10, 62);
    ctx.font = `800 40px ${SPORT}`;
    ctx.fillStyle = '#f2f0e6';
    ctx.textBaseline = 'middle';
    ctx.fillText(g.teams[i].abbr, tx + 22, y + 36);
    ctx.font = `30px ${PIXEL}`;
    ctx.textAlign = 'right';
    ctx.fillText(String(g.score[i]), tx + 190, y + 38);
    ctx.textAlign = 'left';
  };
  team(0, x + 8);
  team(1, x + 218);
  ctx.fillStyle = '#1a2050';
  ctx.fillRect(x + 430, y + 4, 226, 62);
  ctx.font = `800 36px ${SPORT}`;
  ctx.fillStyle = '#f2f0e6';
  const q = ['1ST', '2ND', '3RD', '4TH'][Math.min(3, g.quarter - 1)];
  const c = Math.max(0, g.clock);
  ctx.fillText(`${q}  ${Math.floor(c / 60)}:${String(Math.floor(c % 60)).padStart(2, '0')}`, x + 448, y + 36);
  ctx.restore();
}

function replayTag(t: number) {
  if (RETRO) {
    // A 90s "INSTANT REPLAY" chyron, top left.
    ctx.save();
    const g = ctx.createLinearGradient(0, 40, 0, 104);
    g.addColorStop(0, '#2a56c6');
    g.addColorStop(1, '#0a1a4a');
    ctx.fillStyle = g;
    ctx.fillRect(40, 40, 400, 64);
    ctx.fillStyle = '#c8102e';
    ctx.fillRect(40, 100, 400, 6);
    ctx.font = `italic 800 44px ${SPORT}`;
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'middle';
    ctx.fillText('INSTANT REPLAY', 62, 73);
    ctx.restore();
    return;
  }
  if (Math.floor(t * 3) % 2) return;
  ctx.save();
  ctx.fillStyle = '#e3350d';
  ctx.beginPath();
  ctx.arc(80, 70, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = `30px ${PIXEL}`;
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.fillText('REPLAY', 106, 72);
  ctx.restore();
}

// ---------- segment renderers ----------

const nameOf = (g: Game, id: number) => g.players.find((p) => p.id === id)!.mon;
const MONTAGE_WORDS = ['KABOOM!', 'SLAM!', 'FACIALIZED!', 'JAM!'];
const montageIndex = (seg: Segment) => segments.filter((s) => s.kind === 'clip' && s.style === 'montage').indexOf(seg);

function renderClip(seg: Segment & { kind: 'clip' }, t: number, first: boolean) {
  if (first || !clip || clip.seg !== seg) {
    const sg = new SeededGame(seg.plan.h.seed);
    sg.advance(seg.plan.start);
    sg.g.events.length = 0;
    sg.g.sfx.length = 0;
    const r = new Renderer(clipCanvas);
    if (CUT === 'ads') r.ads = () => SAMPLE_ADS;
    r.snap(sg.g);
    // Let the camera and particles settle for a few frames before filming.
    for (let i = 0; i < 4; i++) r.draw(sg.g, STEP);
    const b = sg.g.ball;
    const at = r.screenOf(b.x, b.y, Math.min(b.z, 6));
    crop.x = at.x;
    crop.y = at.y - 10;
    clip = { sg, r, seg, f: 0 };
    cue(t, 'whoosh');
  }
  const c = clip;
  const p = seg.plan;
  const steps = p.per[c.f] ?? 2;
  const slow = steps === 1;
  const h = p.h;
  drawGame(c.r, c.sg, clipCanvas, steps, t, (events, tt) => {
    for (const e of events) {
      if (seg.style === 'montage') {
        if ((e.kind === 'score' || e.kind === 'block') && e.player.id === h.player && Math.abs(c.f - p.eventFrame) < 6) {
          const word = e.kind === 'block' ? 'DENIED!' : e.kind === 'score' && e.points === 3 ? 'SPLASH!' : MONTAGE_WORDS[montageIndex(seg) % MONTAGE_WORDS.length];
          callouts.push({ text: word, t0: tt, dur: 0.8, y: 220, size: 150 });
          cue(tt, 'crowd');
        }
        continue;
      }
      if (RETRO) {
        retroCallout(e, h, tt);
        continue;
      }
      if (e.kind === 'oop' && e.player.id === h.player) {
        callouts.push({ text: 'ALLEY-OOP!', t0: tt, dur: 1.1, y: 200, size: 96, fill: '#7aa2ff' });
      } else if (e.kind === 'score' && e.player.id === h.player && h.kind === 'dunk') {
        const m = nameOf(c.sg.g, h.player);
        callouts.push({ text: `${DUNK_MOVES[m.types[0]]}!`, t0: tt, dur: 1.5, y: 200, size: 130 });
        if (!seg.lower) callouts.push({ text: "IT'S SUPER EFFECTIVE!", t0: tt + 0.65, dur: 1.4, y: H - 130, size: 72, fill: '#f8f8f0' });
        cue(tt, 'crowd');
      } else if (e.kind === 'block' && h.kind === 'block' && e.player.id === h.player) {
        callouts.push({ text: 'REJECTED!', t0: tt, dur: 1.5, y: 210, size: 150 });
        if (!seg.lower) callouts.push({ text: `${e.player.mon.name.toUpperCase()} USED PROTECT!`, t0: tt + 0.5, dur: 1.3, y: H - 130, size: 56, fill: '#f8f8f0' });
        cue(tt, 'crowd');
      } else if (e.kind === 'buzzerbeater' && h.kind === 'buzzer' && e.player.id === h.player) {
        callouts.push({ text: 'BUZZER BEATER!', t0: tt, dur: 1.8, y: VERTICAL ? 300 : 200, size: 130 });
        if (!seg.lower) callouts.push({ text: `${e.player.mon.name.toUpperCase()} AT THE HORN!`, t0: tt + 0.45, dur: 1.5, y: H - (VERTICAL ? 420 : 140), size: 64, fill: '#f8f8f0' });
        cue(tt, 'buzzer');
        cue(tt + 0.1, 'crowd_big');
      } else if (e.kind === 'fire' && e.on && h.kind === 'fire' && e.player.id === h.player) {
        callouts.push({ text: e.player.mon.name.toUpperCase(), t0: tt, dur: 2.2, y: 190, size: 110 });
        callouts.push({ text: 'IS ON FIRE!', t0: tt + 0.3, dur: 1.9, y: seg.lower ? 330 : H - 150, size: 130 });
        cue(tt, 'crowd');
      }
    }
  }, true, VERTICAL ? (slow ? 9 : 8) : slow ? 6 : 5);
  if (seg.style === 'hero' && !RETRO) scorebug(c.sg.g);
  if (CUT === 'online') onlineTag(t);
  if (CUT === 'watch') spectatorBar(1);
  if (CUT === 'ranked') rankedTag();
  if (CUT === 'challenges') weeklyTag();
  if (RETRO) {
    retroBug();
    ticker(t);
  }
  if (slow) replayTag(t);
  if (seg.lower) (CUT === 'gen' ? genLower : lowerThird)(seg, c.f);
  c.f++;
}

function renderBackground(t: number, dim = 0.6) {
  if (!bg) {
    const sg = new SeededGame(5151);
    sg.advance(900);
    const r = new Renderer(bgCanvas);
    if (CUT === 'ads') r.ads = () => SAMPLE_ADS;
    r.snap(sg.g);
    bg = { sg, r };
  }
  drawGame(bg.r, bg.sg, bgCanvas, 2, t, undefined, false, BG_ZOOM);
  ctx.fillStyle = `rgba(5, 6, 15, ${dim})`;
  ctx.fillRect(0, 0, W, H);
}

function logo(x: number, y: number, size: number, scale = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.font = `${size}px ${PIXEL}`;
  ctx.textBaseline = 'middle';
  const poke = 'POKé';
  const jam = 'JAM';
  const gap = size * 0.35;
  const w1 = ctx.measureText(poke).width;
  const w2 = ctx.measureText(jam).width;
  const x0 = -(w1 + gap + w2) / 2;
  const layer = (txt: string, tx: number, front: string, mid: string, back: string) => {
    ctx.fillStyle = back;
    ctx.fillText(txt, tx + size * 0.12, size * 0.12);
    ctx.fillStyle = mid;
    ctx.fillText(txt, tx + size * 0.06, size * 0.06);
    ctx.fillStyle = front;
    ctx.fillText(txt, tx, 0);
  };
  layer(poke, x0, '#ffcb05', '#3b6fd8', '#0b1a46');
  layer(jam, x0 + w1 + gap, '#f2f0e6', '#e3350d', '#4a0d04');
  ctx.restore();
}

let flash = 0;
const fired = new Set<string>();
/** Fires a one-time effect when the timeline passes `at`. */
function once(key: string, t: number, at: number, fn: () => void) {
  if (t >= at && !fired.has(key)) {
    fired.add(key);
    fn();
  }
}


// ---------- new scenes ----------

const images = new Map<string, HTMLImageElement>();
function loadImage(key: string, src: string): Promise<void> {
  const img = new Image();
  images.set(key, img);
  img.src = src;
  return img.decode().catch(() => undefined);
}
const BADGES = ['Boulder', 'Cascade', 'Thunder', 'Rainbow', 'Soul', 'Marsh', 'Volcano', 'Earth'];

let tip: { sg: SeededGame; r: Renderer } | null = null;
const tipCanvas = document.createElement('canvas');

/** Cold open: the real opening jump ball, close up. */
function renderTipoff(seg: Segment, t: number, a: number) {
  if (!tip) {
    const sg = new SeededGame(77);
    const r = new Renderer(tipCanvas);
    r.snap(sg.g);
    crop.x = VW / 2;
    crop.y = VH / 2;
    tip = { sg, r };
  }
  drawGame(tip.r, tip.sg, tipCanvas, 2, t, (events, tt) => {
    for (const e of events) {
      if (e.kind === 'jumpball') {
        callouts.push({ text: `${e.winner.mon.name.toUpperCase()} WINS THE TIP!`, t0: tt, dur: 1.2, y: H - 150, size: 70, fill: '#f8f8f0' });
        cue(tt, 'crowd');
      }
    }
  }, true, 6);
  once('tip-open', t, seg.t0, () => { cue(t, 'crowd_low'); });
  once('tip-call', t, seg.t0 + 0.5, () => callouts.push({ text: 'JUMP BALL!', t0: t, dur: 1.4, y: 190, size: 130 }));
  if (a < 0.4) {
    ctx.fillStyle = `rgba(0,0,0,${1 - a / 0.4})`;
    ctx.fillRect(0, 0, W, H);
  }
}

/** The icon spins in and slams, then the wordmark. */
function renderLogo(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.62);
  const icon = images.get('icon');
  const k = clamp01(a / 0.3);
  once('logo-hit', t, seg.t0 + 0.3, () => { flash = 0.25; cue(t, 'slam'); cue(t, 'crowd'); });
  if (icon) {
    ctx.save();
    ctx.translate(W / 2, H / 2 - 230);
    ctx.rotate((1 - k) * Math.PI * 3);
    const s = (a < 0.3 ? 0.2 + 0.8 * k : 1 + Math.max(0, 0.08 - (a - 0.3) * 0.3)) * 240;
    ctx.drawImage(icon, -s / 2, -s / 2, s, s);
    ctx.restore();
  }
  const shake = a > 0.3 && a < 0.65 ? (Math.random() - 0.5) * 22 : 0;
  if (a > 0.3) logo(W / 2 + shake, H / 2 + 40 + shake, 150, 1 + Math.max(0, 0.25 - (a - 0.3)) );
  if (a > 0.75) plainText('DRAFT POKéMON. PLAY ARCADE HOOPS.', W / 2, H / 2 + 200, 64, '#f2f0e6');
}

/** Every Pokémon in the game scrolling past, a counter running to 287, then the number one. */
function renderWall(seg: Segment, t: number, a: number) {
  ctx.fillStyle = '#070a1c';
  ctx.fillRect(0, 0, W, H);
  const cell = 150;
  const cols = Math.ceil(W / cell) + 2;
  const rows = Math.ceil(H / cell) + 1;
  const speed = 900 * (1 - clamp01((a - 2.0) / 0.6) * 0.9);
  const off = (a * speed) % cell;
  const dim = clamp01((a - 2.0) / 0.5);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = (r * 17 + c * 5 + Math.floor((a * speed) / cell) * 3) % POKEMON.length;
      const m = POKEMON[idx];
      const x = c * cell - off + (r % 2 ? cell / 2 : 0) - cell;
      const y = r * cell + 30;
      ctx.globalAlpha = 0.85 - dim * 0.6;
      ctx.fillStyle = TIER_COLORS[tier(m.ovr)][0] + '33';
      ctx.fillRect(x + 6, y + 6, cell - 12, cell - 12);
      ctx.globalAlpha = 1 - dim * 0.7;
      sprite(m.dex, x + cell / 2, y + cell - 18, 120);
    }
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(5,6,15,0.45)';
  ctx.fillRect(0, 0, W, H);
  const n = Math.min(POKEMON.length, Math.round(POKEMON.length * clamp01(a / 1.6) ** 0.7));
  if (a < 2.1) {
    jamText(`${n} POKéMON`, W / 2, H / 2 - 40, 150, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1 });
    if (a > 0.6) plainText(CUT === 'main' ? 'EVERY ONE OF GEN 1 & 2 · FAN FAVORITES FROM GEN 3-5' : 'EVERY GEN 1-3 POKéMON · FAN FAVORITES FROM GEN 4-5', W / 2, H / 2 + 110, 56, '#ffcb05');
  } else {
    const ca = a - 2.1;
    once('wall-card', t, seg.t0 + 2.1, () => { flash = 0.2; cue(t, 'slam'); cue(t, 'crowd'); });
    card(monByDex(150), W / 2, H / 2 + 40, 0, ca < 0.15 ? 1.6 - ca * 4 : 1);
    jamText('#1 OVERALL', W / 2, 140, 96, { scale: ca < 0.2 ? easeOutBack(ca / 0.2) : 1 });
  }
}

/** The draft clock runs down, then the pick is in. */
function renderClock(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.8);
  jamText('60 SECONDS ON THE CLOCK', W / 2, 130, 84, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1 });
  const left = Math.max(0, 5 - Math.floor(a / 0.38));
  const picked = a > 0.38 * 5 + 0.1;
  for (let s = 1; s <= 5; s++) once(`tick${s}`, t, seg.t0 + 0.38 * (5 - s), () => cue(t, 'tick'));
  ctx.save();
  ctx.translate(W / 2 - 430, 560);
  const r = 170;
  ctx.fillStyle = picked ? '#21a366' : left <= 3 ? '#c0281b' : '#1a2050';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 12;
  ctx.strokeStyle = '#f8f8f0';
  ctx.stroke();
  ctx.font = `110px ${PIXEL}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.fillText(picked ? '✓' : `:0${left}`, 0, 8);
  ctx.restore();
  const m = monByDex(6);
  if (picked) {
    const pa = a - (0.38 * 5 + 0.1);
    once('pick-in', t, seg.t0 + 0.38 * 5 + 0.1, () => { flash = 0.15; cue(t, 'card'); cue(t, 'crowd'); });
    card(m, W / 2 + 330, 600, 0, pa < 0.15 ? 1.4 - pa * 2.6 : 1);
    plainText('THE PICK IS IN', W / 2 + 330, 140 + 110, 60, '#ffcb05');
  } else {
    // The board flips through candidates while the clock runs.
    const pool = [9, 3, 149, 248, 143, 25, 6];
    const cand = monByDex(pool[Math.floor(a * 7) % pool.length]);
    card(cand, W / 2 + 330, 600, Math.sin(a * 20) * 0.02, 1);
  }
}

/** Kyogre vs Groudon, with a real type matchup. */
function renderLegends(seg: Segment, t: number, a: number) {
  ctx.fillStyle = '#05060f';
  ctx.fillRect(0, 0, W, H);
  const split = W / 2 + Math.sin(a * 3) * 10;
  ctx.fillStyle = '#123b8c';
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(split + 120, 0); ctx.lineTo(split - 120, H); ctx.lineTo(0, H);
  ctx.fill();
  ctx.fillStyle = '#7a1a0e';
  ctx.beginPath();
  ctx.moveTo(split + 120, 0); ctx.lineTo(W, 0); ctx.lineTo(W, H); ctx.lineTo(split - 120, H);
  ctx.fill();
  const inL = easeOutBack(clamp01(a / 0.35));
  const surf = a > 1.1;
  const hit = surf && a < 1.6;
  sprite(382, -300 + inL * 780, 760, 520);
  sprite(383, W + 300 - inL * 780, 760, 520, { flip: true, white: hit && Math.floor(a * 16) % 2 ? 0.9 : 0 });
  once('legends-in', t, seg.t0 + 0.3, () => { flash = 0.15; cue(t, 'slam'); });
  jamText('VS', W / 2, 330, 160, { scale: a < 0.45 ? easeOutBack(clamp01((a - 0.25) / 0.2)) : 1 });
  plainText('KYOGRE 92', 470, 150, 70, '#7aa2ff');
  plainText('GROUDON 92', W - 470, 150, 70, '#ff7a59');
  once('surf', t, seg.t0 + 1.1, () => { cue(t, 'block'); cue(t, 'crowd'); });
  battleBox(surf ? ['KYOGRE used SURF!', "It's super effective!"] : ['KYOGRE used SURF!'], surf ? 0.6 + (a - 1.1) : a - 0.5, surf ? 1.2 : 0.6);
}

/** The badge case fills, then the Elite Four crown. */
function renderBadges(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.82);
  jamText('WIN ALL 8 BADGES', W / 2, 140, 96, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1 });
  const size = 150;
  BADGES.forEach((name, i) => {
    const at = 0.25 + i * 0.16;
    const x = W / 2 + (i - 3.5) * 200;
    const y = 470;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(x - 85, y - 85, 170, 170);
    if (a < at) return;
    once(`badge${i}`, t, seg.t0 + at, () => cue(t, 'badge'));
    const k = easeOutBack(clamp01((a - at) / 0.18));
    const img = images.get(`badge-${name}`);
    if (img) ctx.drawImage(img, x - (size / 2) * k, y - (size / 2) * k, size * k, size * k);
  });
  const crownAt = 0.25 + 8 * 0.16 + 0.15;
  if (a > crownAt) {
    once('crown', t, seg.t0 + crownAt, () => { flash = 0.2; cue(t, 'slam'); cue(t, 'crowd_big'); });
    const k = easeOutBack(clamp01((a - crownAt) / 0.25));
    const img = images.get('badge-Elite');
    if (img) ctx.drawImage(img, W / 2 - 110 * k, 640 - 110 * k, 220 * k, 220 * k);
    jamText('THEN BEAT THE ELITE FOUR', W / 2, 930, 72, { fill: '#f8f8f0' });
  }
}

/** Dragonair evolving into Dragonite. */
function renderEvolve(seg: Segment, t: number, a: number) {
  ctx.fillStyle = '#05060f';
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, 520, 50, W / 2, 520, 700);
  glow.addColorStop(0, 'rgba(122,162,255,0.35)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  jamText('LEVEL UP. EVOLVE.', W / 2, 120, 92);
  const evolved = a > 1.3;
  const flick = !evolved && a > 0.2 && Math.floor(Math.pow(a, 2.2) * 14) % 2 === 1;
  sprite(evolved ? 149 : 148, W / 2, 760, evolved ? 500 : 420, { white: flick ? 1 : 0 });
  once('evo-start', t, seg.t0 + 0.2, () => cue(t, 'evolve'));
  once('evo-done', t, seg.t0 + 1.3, () => { flash = 0.3; cue(t, 'slam'); cue(t, 'crowd'); });
  battleBox(evolved ? ['DRAGONAIR evolved', 'into DRAGONITE!'] : ['What? DRAGONAIR', 'is evolving!'], evolved ? a - 1.3 : a, 0.6);
}

/** Logo, where to play, then $PJAM. */
function renderOutro(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.66);
  const k = clamp01(a / 0.25);
  once('outro-hit', t, seg.t0 + 0.25, () => { flash = 0.3; cue(t, 'slam'); cue(t, 'crowd_big'); });
  const pjAt = CUT === 'online' || CUT === 'watch' || CUT === 'training' || CUT === 'ranked' || CUT === 'challenges' ? 1.6 : CUT === 'packs' ? 1.7 : CUT === 'regions' || CUT === 'regionslive' || CUT === 'threept' || CUT === 'ads' || CUT === 'holders' || CUT === 'hype' ? 1.6 : 2.2;
  const pj = a - pjAt;
  if (pj < 0) {
    logo(W / 2, H / 2 - 150, 170, a < 0.25 ? 3 - 2 * k * k : 1);
    if (a > 0.6) jamText(CUT === 'online' ? 'PLAY ONLINE NOW. FREE.' : CUT === 'watch' ? 'PLAY IT. WATCH IT. SIM IT.' : CUT === 'training' ? 'TRAIN UP. THEN JAM.' : CUT === 'ranked' ? 'RANKED IS LIVE. CLIMB NOW.' : CUT === 'challenges' ? 'PLAY. CLIMB. ENTER.' : CUT === 'packs' ? 'PACK BATTLES. COMING SOON.' : CUT === 'regions' ? 'NEW REGIONS. COMING SOON.' : CUT === 'regionslive' ? 'JOHTO + HOENN. OUT NOW.' : CUT === 'threept' ? '3-POINT CONTEST. PLAY NOW.' : CUT === 'ads' ? 'COURTSIDE ADS. BOOK NOW.' : CUT === 'holders' ? 'SIGN IN. LINK. HOLD.' : CUT === 'hype' ? 'FREE. IN YOUR BROWSER. NOW.' : 'PLAY FREE IN YOUR BROWSER', W / 2, H / 2 + 40, 64, { fill: '#f8f8f0' });
    if (a > 1.0) plainText(CUT === 'ads' ? 'pokejam.xyz/#advertise' : 'pokejam.xyz', W / 2, H / 2 + 170, 80, '#ffcb05');
  } else {
    // $PJAM: gold, glinting, center stage.
    once('pjam', t, seg.t0 + pjAt, () => { flash = 0.35; cue(t, 'slam'); cue(t, 'coin'); cue(t, 'crowd_big'); });
    const s = pj < 0.25 ? 3.2 - 2.2 * easeOutBack(pj / 0.25) : 1 + 0.03 * Math.sin(pj * 6);
    const gold = ctx.createLinearGradient(0, -110, 0, 110);
    gold.addColorStop(0, '#fff7c2');
    gold.addColorStop(0.45, '#ffcb05');
    gold.addColorStop(1, '#b37400');
    const shake = pj > 0.25 && pj < 0.55 ? (Math.random() - 0.5) * 26 : 0;
    jamText('$PJAM', W / 2 + shake, H / 2 - 20 + shake, 230, { scale: s, fill: gold });
    // A glint sweeping across.
    const gx = ((pj * 900) % 2600) - 400;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createLinearGradient(gx - 120, 0, gx + 120, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(gx - 120, H / 2 - 200, 240, 360);
    ctx.restore();
    if (pj > 0.5) logo(W / 2, H - 170, 70);
  }
  if (seg.t1 - t < 0.5) {
    ctx.fillStyle = `rgba(0,0,0,${clamp01(1 - (seg.t1 - t) / 0.5)})`;
    ctx.fillRect(0, 0, W, H);
  }
}

// ---------- cut: vertical (9:16) ----------

/** "POKéMON. BUT IT'S NBA JAM." stacked over close-up gameplay. */
function renderVHook(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.5);
  once('vhook', t, seg.t0, () => { cue(t, 'crowd_low'); cue(t + 0.05, 'whistle'); });
  const line = (txt: string, at: number, y: number, size: number, fill?: string) => {
    if (a < at) return;
    once(`vh-${txt}`, t, seg.t0 + at, () => { cue(t, 'slam'); flash = 0.12; });
    const k = easeOutBack(clamp01((a - at) / 0.2));
    jamText(txt, W / 2, y, size, { scale: 0.3 + 0.7 * k, fill, maxW: W - 100 });
  };
  line('POKéMON.', 0.15, H / 2 - 300, 120);
  line("BUT IT'S", 0.6, H / 2 - 110, 90, '#f8f8f0');
  line('NBA JAM.', 1.05, H / 2 + 80, 140);
  if (a > 1.6) plainText('DRAFT · DUNK · EVOLVE', W / 2, H / 2 + 300, 64, '#ffcb05');
}

/** Cards flipping past, slowing down, landing on Mewtwo. */
function renderVCards(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.8);
  jamText(`${POKEMON.length} POKéMON`, W / 2, 280, 120, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1, maxW: W - 100 });
  plainText('TO DRAFT', W / 2, 420, 80, '#f8f8f0');
  const land = 2.0;
  if (a < land) {
    // Flip rate slows from ~14/s to ~3/s.
    const n = Math.floor(14 * a - 2.75 * a * a);
    const pool = [...POKEMON].sort((x, y) => y.ovr - x.ovr).slice(0, 60);
    const m = pool[(n * 7) % pool.length];
    once(`vc${n}`, t, t, () => cue(t, 'tick'));
    card(m, W / 2, H / 2 + 120, Math.sin(n) * 0.04, 1.7);
  } else {
    once('vc-land', t, seg.t0 + land, () => { flash = 0.2; cue(t, 'slam'); cue(t, 'crowd'); });
    const k = a - land;
    card(monByDex(150), W / 2, H / 2 + 120, 0, k < 0.15 ? 2.2 - k * 3.4 : 1.7);
    jamText('#1 OVERALL', W / 2, H - 320, 100, { maxW: W - 100 });
  }
}

/** Logo, where to play, then $PJAM: stacked for a tall screen. */
function renderVOutro(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.68);
  once('vout-hit', t, seg.t0 + 0.2, () => { flash = 0.3; cue(t, 'slam'); cue(t, 'crowd_big'); });
  const icon = images.get('icon');
  if (icon) {
    const k = easeOutBack(clamp01(a / 0.3));
    ctx.drawImage(icon, W / 2 - 130 * k, 260 - 130 * k, 260 * k, 260 * k);
  }
  logo(W / 2, 560, 104);
  if (a > 0.5) jamText('PLAY FREE', W / 2, 760, 96, { fill: '#f8f8f0', maxW: W - 100 });
  if (a > 0.8) plainText('IN YOUR BROWSER', W / 2, 870, 64, '#f8f8f0');
  if (a > 1.1) plainText('pokejam.xyz', W / 2, 990, 84, '#ffcb05');
  const pj = a - 2.0;
  if (pj >= 0) {
    once('vpjam', t, seg.t0 + 2.0, () => { flash = 0.35; cue(t, 'slam'); cue(t, 'coin'); cue(t, 'crowd_big'); });
    pjam(W / 2, 1320, 200, pj);
  }
  fadeOut(seg, t, 0.5);
}

// ---------- cut: franchise ----------

function renderFIntro(seg: Segment, t: number, a: number) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  once('fintro', t, seg.t0, () => { cue(t, 'crowd_low'); cue(t + 0.1, 'whistle'); });
  const img = images.get('badge-Boulder');
  if (img && a > 0.2) {
    const k = easeOutBack(clamp01((a - 0.2) / 0.3));
    ctx.drawImage(img, W / 2 - 150 * k, 330 - 150 * k, 300 * k, 300 * k);
  }
  if (a > 0.3) battleBox(['GYM LEADER BROCK', 'wants to ball!'], a - 0.3, 1.0);
}

/** Ten teams snake-drafting ten Pokémon each, picks landing fast. */
const DRAFT_TEAMS = [{ abbr: 'PAL', color: '#3b6fd8' }, ...LEAGUE.map((t) => ({ abbr: t.abbr, color: t.color }))];
let draftPicks: number[][] | null = null;
function renderFDraft(t: number, a: number) {
  renderBackground(t, 0.86);
  jamText('DRAFT 10. BUILD A DYNASTY.', W / 2, 110, 76);
  if (!draftPicks) {
    const pool = [...POKEMON].sort((x, y) => y.ovr - x.ovr);
    draftPicks = DRAFT_TEAMS.map(() => []);
    let i = 0;
    for (let r = 0; r < 10; r++) {
      const order = r % 2 ? [...DRAFT_TEAMS.keys()].reverse() : [...DRAFT_TEAMS.keys()];
      for (const ti of order) draftPicks[ti].push(pool[i++].dex);
    }
  }
  const made = Math.floor(clamp01((a - 0.2) / 2.6) * 100);
  const rowH = 76;
  const top = 200;
  DRAFT_TEAMS.forEach((tm, ti) => {
    const y = top + ti * rowH;
    ctx.fillStyle = 'rgba(18,22,58,0.85)';
    ctx.fillRect(220, y, W - 440, rowH - 8);
    ctx.fillStyle = tm.color;
    ctx.fillRect(220, y, 12, rowH - 8);
    ctx.font = `800 40px ${SPORT}`;
    ctx.fillStyle = ti === 0 ? '#ffcb05' : '#f2f0e6';
    ctx.textBaseline = 'middle';
    ctx.fillText(ti === 0 ? 'YOU' : tm.abbr, 250, y + rowH / 2 - 4);
    for (let r = 0; r < 10; r++) {
      // Pick number of team ti in round r (snake order).
      const idx = r * 10 + (r % 2 ? 9 - ti : ti);
      const x = 380 + r * 128;
      if (idx < made) sprite(draftPicks![ti][r], x + 50, y + rowH - 6, 72);
      else {
        ctx.strokeStyle = 'rgba(255,255,255,0.15)';
        ctx.strokeRect(x + 20, y + 10, 60, 48);
      }
    }
  });
  if (made > 0 && made < 100) once(`fd${Math.floor(made / 4)}`, t, t, () => cue(t, 'card'));
}

/** A tired starter heads to the bench and the 6th man checks in. */
function renderFSubs(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.82);
  jamText('STARTERS TIRE.', W / 2, 110, 84);
  if (a > 0.5) jamText('THE BENCH STEPS IN.', W / 2, 220, 84, { fill: '#f8f8f0' });
  const swap = 1.5;
  const energy = a < swap ? 1 - 0.85 * clamp01(a / 1.3) : 1;
  const out = clamp01((a - swap) / 0.35);
  const inn = easeOutBack(clamp01((a - swap - 0.15) / 0.35));
  if (out < 1) sprite(25, W / 2 - out * 900, 760, 330, { alpha: 1 - out });
  if (a > swap) sprite(26, W / 2 + (1 - inn) * 900, 760, 360);
  // Energy bar
  const bw = 520;
  const bx = W / 2 - bw / 2;
  ctx.fillStyle = '#05060f';
  ctx.fillRect(bx - 6, 330, bw + 12, 44);
  ctx.fillStyle = energy < 0.3 ? '#e3350d' : '#21d07a';
  ctx.fillRect(bx, 336, bw * energy, 32);
  plainText('ENERGY', bx - 20, 352, 40, '#f2f0e6', SPORT, 800, 'right');
  once('fsub', t, seg.t0 + swap, () => { cue(t, 'whistle'); cue(t + 0.2, 'card'); });
  battleBox(a < swap ? ['Come back, PIKACHU!'] : ['Come back, PIKACHU!', 'Go! RAICHU!'], a < swap ? a : 0.6 + (a - swap), a < swap ? 0.5 : 1.0);
}

/** Charmander to Charmeleon to Charizard. */
function renderFEvolve(seg: Segment, t: number, a: number) {
  ctx.fillStyle = '#05060f';
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, 520, 50, W / 2, 520, 700);
  glow.addColorStop(0, 'rgba(238,129,48,0.35)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  jamText('LEVEL UP. EVOLVE. AGAIN.', W / 2, 120, 84);
  const stage = a < 1.2 ? 0 : a < 2.4 ? 1 : 2;
  const local = stage === 0 ? a : stage === 1 ? a - 1.2 : a - 2.4;
  const flick = stage < 2 && local > 0.25 && Math.floor(Math.pow(local, 2.2) * 16) % 2 === 1;
  const dex = [4, 5, 6][stage];
  sprite(dex, W / 2, 770, [300, 400, 520][stage], { white: flick ? 1 : 0 });
  once('fe0', t, seg.t0 + 0.2, () => cue(t, 'evolve'));
  once('fe1', t, seg.t0 + 1.2, () => { flash = 0.25; cue(t, 'slam'); cue(t + 0.15, 'evolve'); });
  once('fe2', t, seg.t0 + 2.4, () => { flash = 0.3; cue(t, 'slam'); cue(t, 'crowd'); });
  const lines = stage === 0 ? ['What? CHARMANDER', 'is evolving!'] : stage === 1 ? ['CHARMANDER evolved into', 'CHARMELEON! ...and again?!'] : ['CHARMELEON evolved', 'into CHARIZARD!'];
  battleBox(lines, local, 0.6);
}

/** Title night: confetti, the trophy, and the season's awards. */
function renderFChamps(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.7);
  once('champs', t, seg.t0 + 0.2, () => { flash = 0.3; cue(t, 'slam'); cue(t, 'crowd_big'); });
  // Confetti
  const colors = ['#ffcb05', '#3b6fd8', '#e3350d', '#21d07a', '#f8f8f0'];
  for (let i = 0; i < 140; i++) {
    const x = ((i * 137.5) % W) + Math.sin(a * 2 + i) * 30;
    const y = ((i * 71) % 400) - 400 + a * (380 + (i % 7) * 40);
    ctx.fillStyle = colors[i % colors.length];
    ctx.save();
    ctx.translate(x, y % (H + 60));
    ctx.rotate(a * 4 + i);
    ctx.fillRect(-7, -4, 14, 8);
    ctx.restore();
  }
  const k = easeOutBack(clamp01((a - 0.2) / 0.3));
  jamText('CHAMPIONS!', W / 2, 240, 150, { scale: 0.3 + 0.7 * k });
  const crown = images.get('badge-Elite');
  if (crown) ctx.drawImage(crown, W / 2 - 120 * k, 520 - 120 * k, 240 * k, 240 * k);
  if (a > 1.0) plainText('MVP · DEFENSIVE PLAYER · SIXTH MAN · MOST IMPROVED', W / 2, 760, 54, '#ffcb05');
  if (a > 1.6) plainText('THEN THE ROOKIE DRAFT. AND RUN IT BACK.', W / 2, 860, 54, '#f2f0e6');
}

// ---------- cut: top 5 ----------

// The look: chrome italic lettering, navy and red chyrons, a 3D grid, lens flares and VHS fuzz.

const CHROME = ['#ffffff', '#dfe3ea', '#7c8596', '#f5f7fb', '#a5adbd'];
const GOLD = ['#fff7c2', '#ffd84d', '#9a6400', '#ffe58a', '#c98a00'];

/** Chrome (or gold) italic lettering with a navy outline, a red keyline and a drop shadow. */
function chromeText(text: string, x: number, y: number, size: number, opts: { scale?: number; alpha?: number; gold?: boolean; maxW?: number } = {}) {
  ctx.save();
  ctx.font = `italic 800 ${size}px ${SPORT}`;
  const w = ctx.measureText(text).width;
  const fit = Math.min(1, (opts.maxW ?? W - 140) / w);
  ctx.translate(x, y);
  ctx.scale((opts.scale ?? 1) * fit, (opts.scale ?? 1) * fit);
  ctx.transform(1, 0, -0.12, 1, 0, 0);
  ctx.globalAlpha = opts.alpha ?? 1;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.fillStyle = 'rgba(0,0,0,0.8)';
  ctx.fillText(text, size * 0.06, size * 0.09);
  ctx.lineWidth = size * 0.17;
  ctx.strokeStyle = '#0a1440';
  ctx.strokeText(text, 0, 0);
  ctx.lineWidth = size * 0.07;
  ctx.strokeStyle = '#c8102e';
  ctx.strokeText(text, 0, 0);
  const stops = opts.gold ? GOLD : CHROME;
  const g = ctx.createLinearGradient(0, -size * 0.45, 0, size * 0.45);
  [0, 0.44, 0.5, 0.6, 1].forEach((o, i) => g.addColorStop(o, stops[i]));
  ctx.fillStyle = g;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

/** A horizontal lens flare: a streak and a glow. */
function flare(x: number, y: number, strength: number) {
  if (strength <= 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const glow = ctx.createRadialGradient(x, y, 0, x, y, 260);
  glow.addColorStop(0, `rgba(255,255,255,${0.9 * strength})`);
  glow.addColorStop(0.2, `rgba(160,200,255,${0.35 * strength})`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - 260, y - 260, 520, 520);
  const streak = ctx.createLinearGradient(x - W * 0.6, 0, x + W * 0.6, 0);
  streak.addColorStop(0, 'rgba(120,170,255,0)');
  streak.addColorStop(0.5, `rgba(220,235,255,${0.8 * strength})`);
  streak.addColorStop(1, 'rgba(120,170,255,0)');
  ctx.fillStyle = streak;
  ctx.fillRect(x - W * 0.6, y - 3, W * 1.2, 6);
  ctx.restore();
}

/** Navy studio backdrop with a scrolling neon 3D grid floor. */
function retroBackdrop(a: number) {
  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, '#02040f');
  bgGrad.addColorStop(0.55, '#0a1a4a');
  bgGrad.addColorStop(1, '#1b0730');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);
  const horizon = H * 0.58;
  ctx.save();
  ctx.strokeStyle = 'rgba(80,140,255,0.55)';
  ctx.lineWidth = 2;
  for (let i = -14; i <= 14; i++) {
    ctx.beginPath();
    ctx.moveTo(W / 2 + i * 40, horizon);
    ctx.lineTo(W / 2 + i * 260, H);
    ctx.stroke();
  }
  for (let j = 0; j < 12; j++) {
    const k = ((j + (a * 1.6) % 1) / 12) ** 2;
    const y = horizon + k * (H - horizon);
    ctx.globalAlpha = 0.25 + 0.6 * k;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  ctx.restore();
}

function renderTTitle(seg: Segment, t: number, a: number) {
  retroBackdrop(a);
  once('ttitle', t, seg.t0 + 0.25, () => { flash = 0.25; cue(t, 'slam'); cue(t, 'crowd'); });
  const k = easeOutBack(clamp01((a - 0.25) / 0.25));
  if (a > 0.25) chromeText('POKé CENTER', W / 2, H / 2 - 120, 190, { scale: 0.3 + 0.7 * k });
  flare(W * (0.15 + 0.7 * clamp01((a - 0.3) / 0.9)), H / 2 - 170, a > 0.3 && a < 1.3 ? 1 : 0);
  if (a > 0.9) {
    const s = easeOutBack(clamp01((a - 0.9) / 0.25));
    ctx.save();
    ctx.translate(W / 2, H / 2 + 110);
    ctx.scale(s, 1);
    ctx.fillStyle = '#c8102e';
    ctx.fillRect(-430, -62, 860, 124);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-430, 56, 860, 6);
    ctx.restore();
    chromeText('TOP 5 PLAYS', W / 2, H / 2 + 108, 104, { scale: s });
  }
  if (a > 1.4) plainText(`${HOME.name.toUpperCase()} vs ${AWAY.name.toUpperCase()}`, W / 2, H - 150, 48, '#ffd84d', SPORT, 800);
}

function renderTNum(seg: Segment & { rank?: number }, t: number, a: number) {
  retroBackdrop(a + (seg.rank ?? 0));
  const rank = seg.rank ?? 1;
  once(`tnum${rank}`, t, seg.t0, () => { cue(t, 'whoosh'); });
  once(`tnum-hit${rank}`, t, seg.t0 + 0.32, () => { cue(t, 'slam'); if (rank === 1) cue(t, 'crowd'); });
  // The numeral spins in like a 90s 3D logo, then lands with a flare.
  const spin = clamp01(a / 0.32);
  const sx = Math.cos((1 - spin) * Math.PI * 3);
  ctx.save();
  ctx.translate(W / 2, H / 2 - 20);
  ctx.scale(Math.max(0.04, Math.abs(sx)), 1);
  chromeText(`${rank}`, 0, 0, 470, { gold: rank === 1 });
  ctx.restore();
  flare(W / 2 + 160, H / 2 - 170, a > 0.32 && a < 0.8 ? 1 - (a - 0.32) / 0.48 : 0);
  if (a > 0.3) chromeText(rank === 1 ? 'THE NUMBER ONE PLAY' : `NUMBER ${['', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE'][rank]}`, W / 2, H - 170, 70);
}

/** A 90s chyron above the ticker: red rank box, navy-to-blue bar, white italic caption. */
function lowerThird(seg: Segment & { kind: 'clip' }, f: number) {
  const k = clamp01((f - 6) / 7);
  if (k <= 0) return;
  const x = 60 - (1 - k) * 1200;
  const y = H - 230;
  ctx.save();
  ctx.fillStyle = '#c8102e';
  ctx.fillRect(x, y, 150, 120);
  ctx.restore();
  chromeText(`${seg.rank ?? ''}`, x + 75, y + 60, 100);
  ctx.save();
  const g = ctx.createLinearGradient(0, y, 0, y + 120);
  g.addColorStop(0, '#3a6ae0');
  g.addColorStop(0.5, '#1b3fa0');
  g.addColorStop(1, '#0a1a4a');
  ctx.fillStyle = g;
  ctx.fillRect(x + 150, y, 1050, 120);
  ctx.fillStyle = '#ffd84d';
  ctx.fillRect(x + 150, y, 1050, 5);
  ctx.font = `italic 800 66px ${SPORT}`;
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'middle';
  ctx.fillText(seg.lower ?? '', x + 194, y + 66);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(seg.lower ?? '', x + 190, y + 62);
  // A white wipe right as it lands.
  if (k < 1) {
    ctx.globalAlpha = 1 - k;
    ctx.fillStyle = '#fff';
    ctx.fillRect(x, y, 1200, 120);
  }
  ctx.restore();
}

/** "POKé CENTER" bug, top right. */
function retroBug() {
  ctx.save();
  const x = W - 380;
  const y = 40;
  const g = ctx.createLinearGradient(0, y, 0, y + 80);
  g.addColorStop(0, '#2a56c6');
  g.addColorStop(1, '#0a1a4a');
  ctx.globalAlpha = 0.92;
  ctx.fillStyle = g;
  ctx.fillRect(x, y, 340, 80);
  ctx.fillStyle = '#c8102e';
  ctx.fillRect(x, y + 74, 340, 6);
  ctx.restore();
  chromeText('POKé CENTER', x + 170, y + 38, 50);
}

const TICKER = `POKé JAM · FREE IN YOUR BROWSER · DRAFT ${POKEMON.length} POKéMON · RUN A FRANCHISE · BEAT THE ELITE FOUR · PLAY AT POKEJAM.XYZ · $PJAM · `;
/** Scrolling ticker along the bottom. */
function ticker(t: number) {
  ctx.save();
  const y = H - 78;
  ctx.fillStyle = '#0a1a4a';
  ctx.fillRect(0, y, W, 78);
  ctx.fillStyle = '#c8102e';
  ctx.fillRect(0, y, W, 5);
  ctx.font = `800 44px ${SPORT}`;
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(TICKER).width;
  const off = (t * 260) % w;
  ctx.fillStyle = '#ffd84d';
  for (let x = 250 - off; x < W; x += w) ctx.fillText(TICKER, x, y + 42);
  ctx.fillStyle = '#c8102e';
  ctx.fillRect(0, y + 5, 230, 73);
  ctx.font = `italic 800 40px ${SPORT}`;
  ctx.fillStyle = '#fff';
  ctx.fillText('LATEST', 34, y + 42);
  ctx.restore();
}

/** VHS: color bleed, a rolling tracking band, snow and a vignette. */
function vhs(t: number) {
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = 0.16;
  ctx.drawImage(stage, 6, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  const band = ((t * 170) % (H + 300)) - 150;
  ctx.drawImage(stage, 0, band, W, 22, 14, band, W, 22);
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  ctx.fillRect(0, band, W, 22);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  for (let i = 0; i < 260; i++) ctx.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 3, 1);
  const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 1.05);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.5)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

/** 90s highlight-show calls for the featured play. */
function retroCallout(e: GameEvent, h: Highlight, tt: number) {
  const say = (text: string, size = 140, dur = 1.5) => callouts.push({ text, t0: tt, dur, y: 220, size, retro: true });
  if (e.kind === 'oop' && e.player.id === h.player) say('ALLEY-OOP!', 120, 1.1);
  else if (e.kind === 'buzzerbeater' && e.player.id === h.player) { say('AT THE BUZZER!', 130, 1.8); cue(tt, 'buzzer'); cue(tt + 0.1, 'crowd_big'); }
  else if (e.kind === 'score' && e.player.id === h.player && h.kind !== 'buzzer') {
    say(e.how === 'dunk' ? 'BOO-YAH!' : e.points === 3 ? 'FROM WAY DOWNTOWN!' : 'BANG!', e.points === 3 ? 120 : 160);
    cue(tt, 'crowd');
  } else if (e.kind === 'block' && e.player.id === h.player) { say('GET THAT OUTTA HERE!', 110); cue(tt, 'crowd'); }
  else if (e.kind === 'fire' && e.on && e.player.id === h.player) { say('EN FUEGO!', 170, 2); cue(tt, 'crowd'); }
}

/** Sign-off: the show logo, where to play, then $PJAM in gold. */
function renderROutro(seg: Segment, t: number, a: number) {
  retroBackdrop(a);
  once('rout', t, seg.t0 + 0.2, () => { flash = 0.25; cue(t, 'slam'); cue(t, 'crowd_big'); });
  const pj = a - 2.2;
  if (pj < 0) {
    chromeText('POKé CENTER', W / 2, H / 2 - 190, 150, { scale: easeOutBack(clamp01(a / 0.3)) });
    flare(W / 2 + 300, H / 2 - 230, a < 0.9 ? 1 - a / 0.9 : 0);
    if (a > 0.5) {
      ctx.fillStyle = '#c8102e';
      ctx.fillRect(W / 2 - 520, H / 2 - 40, 1040, 110);
      chromeText('PLAY FREE IN YOUR BROWSER', W / 2, H / 2 + 14, 74);
    }
    if (a > 0.9) plainText('pokejam.xyz', W / 2, H / 2 + 170, 80, '#ffd84d');
  } else {
    once('rpjam', t, seg.t0 + 2.2, () => { flash = 0.35; cue(t, 'slam'); cue(t, 'coin'); });
    const s = pj < 0.3 ? 0.3 + 0.7 * easeOutBack(pj / 0.3) : 1 + 0.02 * Math.sin(pj * 6);
    chromeText('$PJAM', W / 2, H / 2 - 40, 260, { scale: s, gold: true });
    flare(W / 2 + 280, H / 2 - 120, pj > 0.25 && pj < 1.2 ? 1 - (pj - 0.25) / 0.95 : 0);
    if (pj > 0.5) chromeText('POKé JAM', W / 2, H - 200, 70);
  }
  fadeOut(seg, t, 0.5);
}

// ---------- cut: online ----------

const RANK_TIERS: [string, string][] = [
  ['BRONZE', '#b0703a'], ['SILVER', '#aab4c0'], ['GOLD', '#e6b422'], ['PLATINUM', '#3fbfb0'], ['DIAMOND', '#5aa8ff'], ['POKEJAM MASTER', '#e0473f'],
];
const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;

function roundRect(x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient, stroke?: string, lw = 6) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.lineWidth = lw;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function pokeball(x: number, y: number, r: number, rot: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = '#e3350d';
  ctx.beginPath();
  ctx.arc(0, 0, r, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = '#f8f8f0';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI);
  ctx.fill();
  ctx.lineWidth = r * 0.14;
  ctx.strokeStyle = '#111';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.moveTo(-r, 0);
  ctx.lineTo(r, 0);
  ctx.stroke();
  ctx.fillStyle = '#f8f8f0';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** A blinking "● ONLINE" chip over the filmed games. */
function onlineTag(t: number) {
  ctx.save();
  roundRect(W - 300, 38, 250, 58, 29, 'rgba(5,6,15,0.85)', '#21d07a', 4);
  ctx.fillStyle = Math.floor(t * 2) % 2 ? '#21d07a' : '#0f6b3d';
  ctx.beginPath();
  ctx.arc(W - 266, 67, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = `800 36px ${SPORT}`;
  ctx.fillStyle = '#f2f0e6';
  ctx.textBaseline = 'middle';
  ctx.fillText('ONLINE 1v1', W - 242, 68);
  ctx.restore();
}

/** MULTIPLAYER IS HERE, and the LIVE light for Social. */
function renderOLive(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.8);
  const pop = (at: number) => easeOutBack(clamp01((a - at) / 0.22));
  once('olive1', t, seg.t0 + 0.05, () => { flash = 0.12; cue(t, 'slam'); cue(t, 'crowd_low'); });
  jamText('MULTIPLAYER', W / 2, 220, 160, { scale: 0.3 + 0.7 * pop(0.05) });
  if (a > 0.4) {
    once('olive2', t, seg.t0 + 0.4, () => cue(t, 'slam'));
    jamText('IS HERE.', W / 2, 400, 120, { fill: '#f8f8f0', scale: 0.3 + 0.7 * pop(0.4) });
  }
  if (a > 0.8) {
    once('olive3', t, seg.t0 + 0.8, () => { flash = 0.2; cue(t, 'slam'); cue(t, 'crowd_big'); });
    const s = 0.3 + 0.7 * pop(0.8);
    ctx.save();
    ctx.translate(W / 2, 640);
    ctx.scale(s, s);
    roundRect(-470, -85, 940, 170, 85, '#c0281b', '#fff', 8);
    const on = Math.floor(a * 3) % 2 === 0;
    ctx.fillStyle = on ? '#fff' : 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.arc(-370, 0, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `86px ${PIXEL}`;
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SOCIAL', 40, 6);
    ctx.restore();
    jamText('IS LIVE', W / 2, 840, 120);
  }
  if (a > 1.3) plainText('CASUAL  ·  UNRANKED  ·  PLAY ANYONE, ANYWHERE', W / 2, 990, 54, '#ffcb05');
}

function trainerPanel(x: number, label: string, color: string, dex: number | null, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  roundRect(x - 260, 260, 520, 520, 24, 'rgba(10,13,31,0.9)', color, 8);
  ctx.fillStyle = color;
  ctx.fillRect(x - 256, 264, 512, 90);
  ctx.font = `800 64px ${SPORT}`;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, 312);
  ctx.restore();
  if (dex) sprite(dex, x, 730, 330, { alpha });
}

/** Quick match: searching, then MATCH FOUND. Room codes get a line under it. */
function renderOMatch(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.86);
  jamText('QUICK MATCH', W / 2, 140, 110, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1 });
  const found = 1.0;
  trainerPanel(W / 2 - 480, 'YOU', '#3b6fd8', 25);
  if (a < found) {
    ctx.save();
    roundRect(W / 2 + 480 - 260, 260, 520, 520, 24, 'rgba(10,13,31,0.9)', 'rgba(255,255,255,0.25)', 8);
    ctx.restore();
    pokeball(W / 2 + 480, 520, 90, a * 9);
    plainText(`SEARCHING${'.'.repeat(1 + (Math.floor(a * 5) % 3))}`, W / 2 + 480, 690, 56, '#f2f0e6');
    for (let i = 0; i < 3; i++) once(`om-tick${i}`, t, seg.t0 + 0.2 + i * 0.3, () => cue(t, 'tick'));
  } else {
    once('om-found', t, seg.t0 + found, () => { flash = 0.25; cue(t, 'slam'); cue(t, 'crowd'); });
    const k = easeOutBack(clamp01((a - found) / 0.25));
    trainerPanel(W / 2 + 480, 'RIVAL', '#e3350d', 150, clamp01((a - found) / 0.12));
    jamText('VS', W / 2, 520, 150, { scale: 0.3 + 0.7 * k });
    jamText('MATCH FOUND!', W / 2, 900, 96, { fill: '#f8f8f0', scale: 0.3 + 0.7 * k });
  }
  if (a > 1.4) plainText('OR SEND A FRIEND A ROOM CODE', W / 2, 1010, 54, '#ffcb05');
}

/** The head-to-head snake draft: A B B A A B B A A B, one Pokémon per position, 12 seconds a pick. */
function renderODraft(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.88);
  jamText('DRAFT HEAD TO HEAD', W / 2, 110, 96, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1 });
  const order = [0, 1, 1, 0, 0, 1, 1, 0, 0, 1];
  const picks = [ONLINE_PICKS.you, ONLINE_PICKS.rival];
  const per = 0.2;
  const start = 0.3;
  const made = Math.max(0, Math.min(10, Math.floor((a - start) / per) + 1));
  const slots = [new Array<number | null>(5).fill(null), new Array<number | null>(5).fill(null)];
  const landed = [new Array<number>(5).fill(0), new Array<number>(5).fill(0)];
  const count = [0, 0];
  for (let i = 0; i < made; i++) {
    const side = order[i];
    const dex = picks[side][count[side]++];
    let slot = POSITIONS.indexOf(monByDex(dex).pos as typeof POSITIONS[number]);
    if (slot < 0 || slots[side][slot] !== null) slot = slots[side].indexOf(null);
    slots[side][slot] = dex;
    landed[side][slot] = start + i * per;
    once(`od${i}`, t, seg.t0 + start + i * per, () => cue(t, 'card'));
  }
  const onClock = made < 10 ? order[made] : -1;
  const rows: [string, string, number][] = [['YOU', '#3b6fd8', 300], ['RIVAL', '#e3350d', 600]];
  rows.forEach(([name, color, y], side) => {
    ctx.save();
    ctx.font = `800 64px ${SPORT}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(name, W / 2 - 590, y + 110);
    ctx.restore();
    POSITIONS.forEach((pos, i) => {
      const x = W / 2 + (i - 2) * 230 - 100;
      const lit = onClock === side;
      roundRect(x, y, 200, 220, 14, 'rgba(10,13,31,0.92)', slots[side][i] !== null ? color : lit ? 'rgba(255,203,5,0.7)' : 'rgba(255,255,255,0.2)', 5);
      ctx.font = `800 38px ${SPORT}`;
      ctx.fillStyle = '#c9cdf0';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pos, x + 100, y + 32);
      const dex = slots[side][i];
      if (dex !== null) {
        const k = easeOutBack(clamp01((a - landed[side][i]) / 0.18));
        sprite(dex, x + 100, y + 208, 150 * k);
      }
    });
  });
  // The pick clock rides with whoever is on the clock.
  if (onClock >= 0) {
    const y = rows[onClock][2] + 110;
    const left = 12 - Math.floor(((a - start) % per) / per * 4);
    ctx.save();
    ctx.translate(W / 2 + 680, y);
    ctx.fillStyle = left <= 9 ? '#c0281b' : '#1a2050';
    ctx.beginPath();
    ctx.arc(0, 0, 70, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#f8f8f0';
    ctx.stroke();
    ctx.font = `40px ${PIXEL}`;
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`:${String(Math.max(0, left)).padStart(2, '0')}`, 2, 4);
    ctx.restore();
  }
  if (a > 0.5) plainText('LIVE SNAKE DRAFT  ·  ONE PER POSITION  ·  12 SECONDS A PICK', W / 2, 950, 52, '#ffcb05');
}

function tierBadge(x: number, y: number, size: number, name: string, color: string, k: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  if (name === 'POKEJAM MASTER') {
    const crown = images.get('badge-Elite');
    if (crown) ctx.drawImage(crown, -size * 0.62, -size * 0.62, size * 1.24, size * 1.24);
  } else {
    // A shield in the tier's colour.
    const s = size / 2;
    const g = ctx.createLinearGradient(0, -s, 0, s);
    g.addColorStop(0, '#fff');
    g.addColorStop(0.25, color);
    g.addColorStop(1, '#111');
    ctx.beginPath();
    ctx.moveTo(-s * 0.85, -s * 0.8);
    ctx.lineTo(s * 0.85, -s * 0.8);
    ctx.lineTo(s * 0.85, s * 0.1);
    ctx.quadraticCurveTo(s * 0.6, s * 0.75, 0, s);
    ctx.quadraticCurveTo(-s * 0.6, s * 0.75, -s * 0.85, s * 0.1);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#000';
    ctx.stroke();
    ctx.font = `${Math.round(size * 0.42)}px ${PIXEL}`;
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name[0], 4, -s * 0.05);
  }
  ctx.font = `800 ${Math.round(size * 0.26)}px ${SPORT}`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 0, size * 0.78);
  ctx.restore();
}

/** Ranked: the ladder from Bronze to PokeJam Master, stamped ONE WEEK OR LESS. */
function renderORanked(seg: Segment, t: number, a: number) {
  ctx.fillStyle = '#0a0620';
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, 470, 60, W / 2, 470, 900);
  glow.addColorStop(0, 'rgba(139,92,246,0.4)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  jamText('RANKED', W / 2, 140, 150, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1 });
  RANK_TIERS.forEach(([name, color], i) => {
    const at = 0.25 + i * 0.12;
    if (a < at) return;
    once(`ork${i}`, t, seg.t0 + at, () => cue(t, i === 5 ? 'slam' : 'badge'));
    tierBadge(W / 2 + (i - 2.5) * 290, 440, 190, name, color, easeOutBack(clamp01((a - at) / 0.2)));
  });
  const stampAt = 1.2;
  if (a > stampAt) {
    once('ork-stamp', t, seg.t0 + stampAt, () => { flash = 0.25; cue(t, 'slam'); cue(t, 'crowd_big'); });
    const p = clamp01((a - stampAt) / 0.18);
    const s = 2.6 - 1.6 * p;
    const shake = p >= 1 && a < stampAt + 0.45 ? (Math.random() - 0.5) * 16 : 0;
    ctx.save();
    ctx.translate(W / 2 + shake, 745 + shake);
    ctx.rotate(-0.05);
    ctx.scale(s, s);
    ctx.globalAlpha = 0.4 + 0.6 * p;
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#e3350d';
    ctx.strokeRect(-560, -95, 1120, 190);
    ctx.font = `76px ${PIXEL}`;
    ctx.fillStyle = '#ff5a3c';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('IN ONE WEEK', 0, -32);
    ctx.font = `800 64px ${SPORT}`;
    ctx.fillStyle = '#f8f8f0';
    ctx.fillText('OR LESS', 0, 52);
    ctx.restore();
  }
  if (a > 1.7) plainText('5 PLACEMENT MATCHES. THEN CLIMB TO POKEJAM MASTER.', W / 2, 980, 56, '#ffcb05');
}

/** A foil booster pack: crimped ends, a holo sheen and a question mark. */
function boosterPack(x: number, y: number, s: number, rot: number, t: number, glow: number) {
  const pw = 260;
  const ph = 400;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(s, s);
  if (glow > 0) {
    ctx.shadowColor = `rgba(255,203,5,${glow})`;
    ctx.shadowBlur = 80 * glow;
  }
  const g = ctx.createLinearGradient(-pw / 2, -ph / 2, pw / 2, ph / 2);
  const hue = (t * 120) % 360;
  g.addColorStop(0, `hsl(${hue}, 80%, 55%)`);
  g.addColorStop(0.35, '#2a1a5e');
  g.addColorStop(0.65, '#14102e');
  g.addColorStop(1, `hsl(${(hue + 140) % 360}, 80%, 50%)`);
  ctx.beginPath();
  // Crimped top and bottom.
  const teeth = 13;
  ctx.moveTo(-pw / 2, -ph / 2 + 10);
  for (let i = 0; i <= teeth; i++) ctx.lineTo(-pw / 2 + (i * pw) / teeth, -ph / 2 + (i % 2 ? 0 : 10));
  ctx.lineTo(pw / 2, ph / 2 - 10);
  for (let i = teeth; i >= 0; i--) ctx.lineTo(-pw / 2 + (i * pw) / teeth, ph / 2 - (i % 2 ? 0 : 10));
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#000';
  ctx.stroke();
  // Holo sheen.
  const sx = ((t * 260) % (pw * 2.4)) - pw * 1.2;
  ctx.save();
  ctx.clip();
  ctx.globalCompositeOperation = 'lighter';
  const sh = ctx.createLinearGradient(sx - 60, 0, sx + 60, 0);
  sh.addColorStop(0, 'rgba(255,255,255,0)');
  sh.addColorStop(0.5, 'rgba(255,255,255,0.35)');
  sh.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sh;
  ctx.fillRect(-pw / 2, -ph / 2, pw, ph);
  ctx.restore();
  ctx.font = `30px ${PIXEL}`;
  ctx.fillStyle = '#ffcb05';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('POKé JAM', 0, -ph / 2 + 60);
  ctx.font = `150px ${PIXEL}`;
  ctx.fillStyle = '#000';
  ctx.fillText('?', 8, 28);
  ctx.fillStyle = '#f8f8f0';
  ctx.fillText('?', 0, 20);
  ctx.restore();
}

/** Two preset Pack Battles teams: everyone gets an even roster, so it's down to skill. */
const PACK_TEAMS = [[254, 448, 6, 445, 248], [65, 257, 212, 9, 149]];

/** Pack Battles: two preset, evenly matched teams square off with the pack on the line. Coming soon. */
function renderOPacks(seg: Segment, t: number, a: number) {
  ctx.fillStyle = '#05060f';
  ctx.fillRect(0, 0, W, H);
  // Light rays turning behind the pack.
  ctx.save();
  ctx.translate(W / 2, 470);
  ctx.rotate(a * 0.4);
  for (let i = 0; i < 16; i++) {
    ctx.rotate((Math.PI * 2) / 16);
    ctx.fillStyle = i % 2 ? 'rgba(122,92,246,0.10)' : 'rgba(255,203,5,0.07)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-90, -1200);
    ctx.lineTo(90, -1200);
    ctx.fill();
  }
  ctx.restore();
  once('opk', t, seg.t0 + 0.05, () => { flash = 0.12; cue(t, 'slam'); });
  jamText('PACK BATTLES', W / 2, 110, 140, { scale: a < 0.25 ? easeOutBack(a / 0.25) : 1 });
  // The two teams slide in from the sides and face off.
  const slide = 1 - easeOutBack(clamp01((a - 0.2) / 0.4));
  once('opk-teams', t, seg.t0 + 0.4, () => cue(t, 'whoosh'));
  PACK_TEAMS.forEach((team, side) => {
    const dir = side ? 1 : -1;
    team.forEach((dex, i) => {
      const x = W / 2 + dir * (330 + i * 125) + dir * slide * 900;
      const y = 650 - (i % 2) * 60;
      ctx.save();
      ctx.strokeStyle = side ? '#e3350d' : '#3b6fd8';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(x, y, 60, 16, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      sprite(dex, x, y + 8, 190, { flip: !side });
    });
  });
  // The pack drops in between them.
  const packAt = 0.7;
  if (a > packAt) {
    once('opk-pack', t, seg.t0 + packAt, () => { flash = 0.25; cue(t, 'slam'); cue(t, 'crowd'); });
    const k = easeOutBack(clamp01((a - packAt) / 0.25));
    boosterPack(W / 2, 450 + Math.sin(a * 3) * 8, 0.85 * k, Math.sin(a * 2) * 0.04, t, 0.8);
  }
  if (a > 1.0) {
    once('opk-even', t, seg.t0 + 1.0, () => cue(t, 'slam'));
    jamText('PRESET EVEN TEAMS', W / 2, 790, 84, { fill: '#f8f8f0', scale: 0.3 + 0.7 * easeOutBack(clamp01((a - 1.0) / 0.2)) });
  }
  if (a > 1.4) plainText('NO EDGE. NO EXCUSES. PURE SKILL.', W / 2, 895, 56, '#ffcb05');
  if (a > 1.9) jamText('COMING SOON', W / 2, 995, 80);
}

// ---------- cut: watch ----------

/** A seeded game's real final (home, away), shown by the Sim scene. */
let simFinal: [number, number] = [0, 0];

/** The spectator HUD from the game: the speed button and Skip to result, bottom right. */
function spectatorBar(speed: number, skipLit = false) {
  ctx.save();
  const y = H - 120;
  const btn = (x: number, w: number, label: string, lit: boolean) => {
    roundRect(x, y, w, 76, 14, lit ? '#ffcb05' : 'rgba(10,13,31,0.88)', lit ? '#fff' : 'rgba(255,255,255,0.45)', 4);
    ctx.font = `800 44px ${SPORT}`;
    ctx.fillStyle = lit ? '#14122a' : '#f2f0e6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + 40);
  };
  btn(W - 520, 120, `${speed}x`, speed > 1);
  btn(W - 380, 330, 'SKIP TO RESULT', skipLit);
  // "WATCHING" chip, top right.
  roundRect(W - 300, 38, 250, 58, 29, 'rgba(5,6,15,0.85)', '#7aa2ff', 4);
  ctx.font = `800 36px ${SPORT}`;
  ctx.fillStyle = '#f2f0e6';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('WATCHING', W - 160, 68);
  ctx.fillStyle = '#7aa2ff';
  ctx.beginPath();
  ctx.arc(W - 262, 67, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** "DON'T FEEL LIKE PLAYING?" then "JUST WATCH." */
function renderWHook(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.7);
  const pop = (at: number) => 0.3 + 0.7 * easeOutBack(clamp01((a - at) / 0.22));
  once('wh1', t, seg.t0 + 0.05, () => { flash = 0.12; cue(t, 'slam'); cue(t, 'crowd_low'); });
  jamText("DON'T FEEL", W / 2, 230, 130, { scale: pop(0.05), fill: '#f8f8f0' });
  if (a > 0.4) {
    once('wh2', t, seg.t0 + 0.4, () => cue(t, 'slam'));
    jamText('LIKE PLAYING?', W / 2, 440, 130, { scale: pop(0.4), fill: '#f8f8f0' });
  }
  if (a > 1.1) {
    once('wh3', t, seg.t0 + 1.1, () => { flash = 0.25; cue(t, 'slam'); cue(t, 'crowd_big'); });
    const shake = a < 1.5 ? (Math.random() - 0.5) * 20 : 0;
    jamText('JUST WATCH.', W / 2 + shake, 720 + shake, 190, { scale: pop(1.1) });
  }
}

/** The matchup screen's three buttons; WATCH gets pressed. */
function renderWChoice(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.86);
  jamText('NEW ON EVERY GAME', W / 2, 140, 96, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1 });
  const labels: [string, string][] = [['PLAY GAME', 'You take the sticks'], ['WATCH', 'Both teams on CPU'], ['SIM GAME', 'Straight to the final']];
  const press = 1.3;
  labels.forEach(([label, note], i) => {
    const at = 0.25 + i * 0.18;
    if (a < at) return;
    once(`wc${i}`, t, seg.t0 + at, () => cue(t, 'card'));
    const k = easeOutBack(clamp01((a - at) / 0.2));
    const x = W / 2 + (i - 1) * 560;
    const watch = i === 1;
    const lit = watch && a > press;
    const pushed = watch && a > press && a < press + 0.12 ? 0.94 : 1;
    ctx.save();
    ctx.translate(x, 520);
    ctx.scale(k * pushed * (lit ? 1.08 : 1), k * pushed * (lit ? 1.08 : 1));
    if (lit) {
      ctx.shadowColor = 'rgba(255,203,5,0.8)';
      ctx.shadowBlur = 60;
    }
    roundRect(-240, -110, 480, 220, 22, lit ? '#ffcb05' : i === 0 ? '#1d2a66' : 'rgba(10,13,31,0.92)', lit ? '#fff' : 'rgba(255,255,255,0.4)', 6);
    ctx.shadowBlur = 0;
    ctx.font = `800 80px ${SPORT}`;
    ctx.fillStyle = lit ? '#14122a' : '#f2f0e6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 0, -18);
    ctx.font = `800 40px ${SPORT}`;
    ctx.fillStyle = lit ? '#3a2a00' : '#aab0d8';
    ctx.fillText(note, 0, 56);
    ctx.restore();
  });
  once('wc-press', t, seg.t0 + press, () => { flash = 0.15; cue(t, 'slam'); cue(t, 'crowd'); });
  if (a > 1.6) plainText('IN QUICK PLAY AND FRANCHISE', W / 2, 860, 60, '#ffcb05');
}

/** The game on fast forward: 1x, 2x, then 4x. */
let fast: { sg: SeededGame; r: Renderer } | null = null;
const fastCanvas = document.createElement('canvas');
function renderWSpeed(seg: Segment, t: number, a: number) {
  if (!fast) {
    const sg = new SeededGame(808);
    sg.advance(1200);
    sg.g.events.length = 0;
    sg.g.sfx.length = 0;
    const r = new Renderer(fastCanvas);
    r.snap(sg.g);
    fast = { sg, r };
  }
  const speed = a < 0.8 ? 1 : a < 1.7 ? 2 : 4;
  drawGame(fast.r, fast.sg, fastCanvas, 2 * speed, t, undefined, false, 4);
  scorebug(fast.sg.g);
  spectatorBar(speed);
  if (speed > 1) {
    const at = speed === 2 ? 0.8 : 1.7;
    once(`ws${speed}`, t, seg.t0 + at, () => { flash = 0.1; cue(t, 'whoosh'); cue(t, 'tick'); });
    // Fast-forward streaks.
    ctx.save();
    ctx.globalAlpha = speed === 4 ? 0.22 : 0.12;
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 14; i++) {
      const y = ((i * 97 + Math.floor(a * 30) * 41) % H);
      ctx.fillRect(((i * 211 + a * 4000 * speed) % (W + 600)) - 600, y, 420, 3);
    }
    ctx.restore();
    jamText(`${speed}x SPEED`, W / 2, 200, 130, { scale: 0.3 + 0.7 * easeOutBack(clamp01((a - at) / 0.2)) });
    // Fast-forward arrows: one pair per doubling.
    const n = speed === 2 ? 2 : 4;
    ctx.save();
    ctx.lineJoin = 'round';
    for (let i = 0; i < n; i++) {
      const x = W / 2 + (i - (n - 1) / 2) * 70;
      ctx.beginPath();
      ctx.moveTo(x - 30, 320);
      ctx.lineTo(x + 34, 360);
      ctx.lineTo(x - 30, 400);
      ctx.closePath();
      ctx.lineWidth = 12;
      ctx.strokeStyle = '#000';
      ctx.stroke();
      ctx.fillStyle = '#f8f8f0';
      ctx.fill();
    }
    ctx.restore();
  } else {
    jamText('1x', W / 2, 200, 130, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1 });
  }
}

/** Skip or Sim: straight to the final. */
function renderWSim(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.88);
  jamText('OR SIM IT.', W / 2, 150, 130, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1 });
  const done = 1.0;
  if (a < done) {
    pokeball(W / 2, 520, 100, a * 10);
    plainText(`SIMULATING YOUR GAME${'.'.repeat(1 + (Math.floor(a * 6) % 3))}`, W / 2, 700, 60, '#f2f0e6');
    for (let i = 0; i < 3; i++) once(`wsim${i}`, t, seg.t0 + 0.15 + i * 0.28, () => cue(t, 'tick'));
    return;
  }
  once('wsim-final', t, seg.t0 + done, () => { flash = 0.3; cue(t, 'buzzer'); cue(t + 0.1, 'crowd_big'); });
  const k = easeOutBack(clamp01((a - done) / 0.25));
  ctx.save();
  ctx.translate(W / 2, 540);
  ctx.scale(k, k);
  roundRect(-560, -170, 1120, 340, 26, 'rgba(5,6,15,0.94)', '#ffcb05', 8);
  ctx.font = `800 54px ${SPORT}`;
  ctx.fillStyle = '#ffcb05';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('FINAL', 0, -118);
  const side = (abbr: string, color: string, score: number, x: number, win: boolean) => {
    ctx.fillStyle = color;
    ctx.fillRect(x - 200, -60, 16, 160);
    ctx.font = `800 70px ${SPORT}`;
    ctx.fillStyle = '#f2f0e6';
    ctx.textAlign = 'left';
    ctx.fillText(abbr, x - 170, -34);
    ctx.font = `110px ${PIXEL}`;
    ctx.fillStyle = win ? '#ffcb05' : '#f2f0e6';
    ctx.textAlign = 'left';
    ctx.fillText(String(score), x - 170, 80);
  };
  side(HOME.abbr, HOME.color, simFinal[0], -260, simFinal[0] > simFinal[1]);
  side(AWAY.abbr, AWAY.color, simFinal[1], 300, simFinal[1] > simFinal[0]);
  ctx.restore();
  if (a > 1.5) plainText('SKIP ANY GAME STRAIGHT TO THE RESULT', W / 2, 840, 60, '#ffcb05');
}

// ---------- cut: training ----------

type TrainingDrill = Extract<PracticeDrill, 'layups' | 'jumpshots' | 'passing' | 'alleyoop'>;
/** What each filmed drill shows: its slot in the six, title, coach lines and points per rep (as the real drills score). */
const TR_DRILLS: Record<TrainingDrill, { n: number; title: string; intro: string; rep: string; pts: number }> = {
  layups: { n: 2, title: 'LAYUPS', intro: 'Attack the rim. Make as many as you can!', rep: 'Bucket!', pts: 2 },
  jumpshots: { n: 3, title: 'JUMP SHOTS', intro: 'Shoot from the rings. Timing is everything.', rep: 'Splash!', pts: 150 },
  passing: { n: 4, title: 'PASSING', intro: 'Move the ball. Follow the arrows!', rep: 'Dime!', pts: 100 },
  alleyoop: { n: 5, title: 'ALLEY-OOP', intro: 'Throw it up! Lob it to your big on the spot.', rep: 'Alley-oop!', pts: 100 },
};
const TR_ALL = ['MOVEMENT', 'LAYUPS', 'JUMP SHOTS', 'PASSING', 'ALLEY-OOP', 'DEFENSE', 'STEALS'];
/** The drill the spot shows off as new. */
const TR_NEW = 'ALLEY-OOP';
/** The drills' user team is the away side (team 1): the side a practice game treats as yours when neither is human. */
const TR_USER = 1;

/** A practice game staging `drill`: both teams CPU, so the engine plays your side through the drill. */
function drillConfig(drill: TrainingDrill, seed: number): GameConfig {
  return { home: HOME, away: AWAY, court: COURT, quarterLen: 600, difficulty: 'rookie', stamina: false, practice: true, drill, seed };
}

/**
 * True when this step shows the drill's rep: a user layup or jumper, a user pass leaving the hands, or a dunk
 * off a lob the user threw in the last second and a half.
 */
function drillRep(drill: TrainingDrill, sg: SeededGame, events: GameEvent[], passing: boolean, sinceOop: number): boolean {
  if (drill === 'passing') return !passing && sg.g.ball.mode === 'pass' && sg.g.ball.pass?.from.team === TR_USER;
  const how = drill === 'jumpshots' ? 'jump' : drill === 'layups' ? 'layup' : 'dunk';
  if (drill === 'alleyoop' && sinceOop > 90) return false;
  return events.some((e) => e.kind === 'score' && e.player.team === TR_USER && e.how === how);
}

/** Finds a seed and start step so the drill's first rep lands `at` seconds into a `sec`-second shot. */
function drillPlan(drill: TrainingDrill, at: number, sec: number): { seed: number; start: number; events: number[] } {
  const lead = Math.round(at * 60);
  for (let seed = 1; seed <= 40; seed++) {
    const sg = new SeededGame(seed, drillConfig(drill, seed));
    const reps: number[] = [];
    let passing = false;
    let lastOop = -999;
    while (sg.step < 60 * 30) {
      sg.advance(1);
      const ev = sg.g.events.splice(0);
      sg.g.sfx.length = 0;
      if (ev.some((e) => e.kind === 'oop' && e.player.team === TR_USER)) lastOop = sg.step;
      if (drillRep(drill, sg, ev, passing, sg.step - lastOop)) reps.push(sg.step);
      passing = sg.g.ball.mode === 'pass';
    }
    const first = reps.find((k) => k >= lead + 30);
    if (first !== undefined) {
      const start = first - lead;
      return { seed, start, events: reps.filter((k) => k >= first && k < start + sec * 60) };
    }
  }
  throw new Error(`No ${drill} rep found`);
}

/** The markers the real drill paints: shot-zone rings, or a lane from the ball handler to the most open teammate. */
function drillMarkers(drill: TrainingDrill, sg: SeededGame): Marker[] {
  const g = sg.g;
  if (drill === 'layups') return [{ kind: 'zone', zone: 'layup', team: TR_USER }];
  if (drill === 'jumpshots') return [{ kind: 'zone', zone: 'mid', team: TR_USER }];
  const me = g.ball.owner?.team === TR_USER ? g.ball.owner : null;
  if (drill === 'alleyoop') {
    // The glowing spot by the rim, and an arrow from the ball handler to the teammate nearest it.
    const spot = oopSpot(TR_USER);
    const out: Marker[] = [{ kind: 'spot', x: spot.x, y: spot.y }];
    if (!me) return out;
    const near = (p: { x: number; y: number }) => Math.hypot(p.x - spot.x, p.y - spot.y);
    const to = g.teamPlayers(TR_USER).filter((p) => p !== me).reduce<typeof me | null>((a, b) => (!a || near(b) < near(a) ? b : a), null);
    return to ? [{ kind: 'lane', from: me.id, to: to.id }, ...out] : out;
  }
  if (!me) return [];
  const to = g.teamPlayers(TR_USER).filter((p) => p !== me).reduce<typeof me | null>((a, b) => (!a || g.openness(b) > g.openness(a) ? b : a), null);
  return to ? [{ kind: 'lane', from: me.id, to: to.id }] : [];
}

/** "NEW TO POKé JAM?" then "TRAINING IS HERE." */
function renderTrHook(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.72);
  const pop = (at: number) => 0.3 + 0.7 * easeOutBack(clamp01((a - at) / 0.22));
  once('trh1', t, seg.t0 + 0.05, () => { flash = 0.12; cue(t, 'slam'); cue(t, 'crowd_low'); });
  jamText('NEW TO POKé JAM?', W / 2, 300, 130, { scale: pop(0.05), fill: '#f8f8f0' });
  if (a > 0.8) {
    once('trh2', t, seg.t0 + 0.8, () => { flash = 0.25; cue(t, 'slam'); cue(t, 'crowd_big'); });
    const shake = a < 1.2 ? (Math.random() - 0.5) * 20 : 0;
    jamText('TRAINING', W / 2 + shake, 560 + shake, 200, { scale: pop(0.8) });
    if (a > 1.1) jamText('IS HERE.', W / 2, 760, 120, { fill: '#f8f8f0', scale: pop(1.1) });
  }
}

/** The Training menu: six drills, stars filling in. */
function renderTrMenu(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.88);
  jamText('7 DRILLS. 3 STARS EACH.', W / 2, 120, 96, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1 });
  const rowW = 900;
  const x0 = W / 2 - rowW / 2;
  TR_ALL.forEach((name, i) => {
    const at = 0.15 + i * 0.09;
    if (a < at) return;
    const y = 214 + i * 104;
    const k = clamp01((a - at) / 0.15);
    ctx.save();
    ctx.globalAlpha = k;
    ctx.translate((1 - k) * 120, 0);
    const isNew = name === TR_NEW;
    roundRect(x0, y, rowW, 88, 16, isNew ? 'rgba(60,40,0,0.92)' : 'rgba(10,13,31,0.92)', isNew ? '#ffcb05' : 'rgba(255,255,255,0.3)', isNew ? 6 : 4);
    ctx.font = `800 52px ${SPORT}`;
    ctx.fillStyle = isNew ? '#ffcb05' : '#f2f0e6';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, x0 + 36, y + 47);
    ctx.font = `800 30px ${SPORT}`;
    ctx.fillStyle = '#8f95c0';
    ctx.fillText(`DRILL ${i + 1}`, x0 + 340, y + 47);
    if (isNew) {
      const pulse = 1 + 0.08 * Math.sin(a * 12);
      ctx.save();
      ctx.translate(x0 - 70, y + 44);
      ctx.scale(pulse, pulse);
      roundRect(-56, -26, 112, 52, 26, '#e3350d', '#fff', 4);
      ctx.font = `800 34px ${SPORT}`;
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.fillText('NEW', 0, 2);
      ctx.restore();
    }
    // Stars fill left to right, row by row.
    for (let st = 0; st < 3; st++) {
      const sa = 0.6 + i * 0.12 + st * 0.06;
      const lit = a > sa;
      if (lit) once(`trm${i}-${st}`, t, seg.t0 + sa, () => { if (st === 2) cue(t, 'badge'); });
      starShape(x0 + rowW - 230 + st * 76, y + 44, 30, lit ? '#ffcb05' : 'rgba(255,255,255,0.18)', lit ? easeOutBack(clamp01((a - sa) / 0.15)) : 1);
    }
    ctx.restore();
  });
}

function starShape(x: number, y: number, r: number, fill: string, k = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? r * 0.45 : r;
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    ctx[i ? 'lineTo' : 'moveTo'](Math.cos(ang) * rr, Math.sin(ang) * rr);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#000';
  ctx.stroke();
  ctx.restore();
}

/** The coach strip, as in the game: your top player at the left, saying the drill's lines. */
function coachStrip(title: string, line: string, pop: number) {
  const coach = AWAY.roster.reduce((a, b) => (b.ovr > a.ovr ? b : a));
  const w = 1240;
  const x = W / 2 - w / 2;
  const y = H - 190;
  ctx.save();
  roundRect(x, y, w, 150, 22, 'rgba(5,6,15,0.92)', '#ffcb05', 5);
  ctx.restore();
  sprite(coach.dex, x + 95, y + 140, 150);
  ctx.save();
  ctx.font = `800 32px ${SPORT}`;
  ctx.fillStyle = '#ffcb05';
  ctx.textBaseline = 'middle';
  ctx.fillText(`COACH ${coach.name.toUpperCase()} · ${title}`, x + 200, y + 42);
  ctx.translate(x + 200, y + 100);
  ctx.scale(pop, pop);
  ctx.font = `800 54px ${SPORT}`;
  ctx.fillStyle = '#f8f8f0';
  ctx.fillText(line, 0, 0);
  ctx.restore();
}

let trClip: { sg: SeededGame; r: Renderer; seg: Segment; f: number } | null = null;
const trCanvas = document.createElement('canvas');
/** One drill, filmed on a real practice game with its floor markers, the drill banner, score and coach. */
function renderTrDrill(seg: Segment & { kind: 'tr-drill' }, t: number, first: boolean) {
  if (first || !trClip || trClip.seg !== seg) {
    const sg = new SeededGame(seg.seed, drillConfig(seg.drill, seg.seed));
    sg.advance(seg.start);
    sg.g.events.length = 0;
    sg.g.sfx.length = 0;
    const r = new Renderer(trCanvas);
    r.snap(sg.g);
    for (let i = 0; i < 4; i++) r.draw(sg.g, STEP);
    const b = sg.g.ball;
    const at = r.screenOf(b.x, b.y, Math.min(b.z, 6));
    crop.x = at.x;
    crop.y = at.y - 10;
    trClip = { sg, r, seg, f: 0 };
  }
  const c = trClip;
  c.sg.g.markers = drillMarkers(seg.drill, c.sg);
  const info = TR_DRILLS[seg.drill];
  drawGame(c.r, c.sg, trCanvas, 2, t, undefined, true, 5);
  const step = c.sg.step;
  const done = seg.events.filter((k) => k <= step);
  const last = done.length ? done[done.length - 1] : -1;
  if (done.length) once(`trd-${seg.drill}-${done.length}`, t, t, () => { cue(t, 'crowd'); if (seg.drill === 'passing') cue(t, 'card'); });
  // Drill banner, top left.
  ctx.save();
  roundRect(40, 36, 640, 128, 18, 'rgba(5,6,15,0.9)', '#ffcb05', 5);
  ctx.font = `800 34px ${SPORT}`;
  ctx.fillStyle = '#ffcb05';
  ctx.textBaseline = 'middle';
  ctx.fillText(`TRAINING · DRILL ${info.n} OF ${TR_ALL.length}`, 70, 74);
  ctx.font = `56px ${PIXEL}`;
  ctx.fillStyle = '#f8f8f0';
  ctx.fillText(info.title, 70, 128);
  // Score, top right.
  const score = done.length * info.pts;
  roundRect(W - 400, 36, 360, 128, 18, 'rgba(5,6,15,0.9)', 'rgba(255,255,255,0.4)', 5);
  ctx.font = `800 34px ${SPORT}`;
  ctx.fillStyle = '#aab0d8';
  ctx.textAlign = 'right';
  ctx.fillText('SCORE', W - 70, 74);
  const bump = last >= 0 && step - last < 20 ? 1 + 0.25 * (1 - (step - last) / 20) : 1;
  ctx.translate(W - 70, 128);
  ctx.scale(bump, bump);
  ctx.font = `56px ${PIXEL}`;
  ctx.fillStyle = bump > 1 ? '#ffcb05' : '#f8f8f0';
  ctx.fillText(String(score), 0, 0);
  ctx.restore();
  const praising = last >= 0 && step - last < 75;
  const pop = praising ? easeOutBack(clamp01((step - last) / 12)) : 1;
  coachStrip(info.title, praising ? info.rep : info.intro, 0.6 + 0.4 * pop);
  if (praising && step - last < 40) jamText(`${info.rep.toUpperCase()}`, W / 2, 330, 130, { scale: 0.3 + 0.7 * easeOutBack(clamp01((step - last) / 10)) });
  c.f++;
}

/** The results card: score, three stars, and a new best. */
function renderTrStars(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.88);
  const k = easeOutBack(clamp01(a / 0.22));
  ctx.save();
  ctx.translate(W / 2, 470);
  ctx.scale(k, k);
  roundRect(-480, -300, 960, 600, 30, 'rgba(10,13,31,0.96)', '#ffcb05', 8);
  ctx.font = `64px ${PIXEL}`;
  ctx.fillStyle = '#f8f8f0';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ALLEY-OOP', 0, -210);
  ctx.font = `800 60px ${SPORT}`;
  ctx.fillStyle = '#aab0d8';
  ctx.fillText('SCORE', -90, -110);
  ctx.fillStyle = '#ffcb05';
  ctx.fillText(String(Math.round(750 * clamp01((a - 0.15) / 0.5))), 110, -110);
  ctx.restore();
  for (let i = 0; i < 3; i++) {
    const at = 0.45 + i * 0.18;
    if (a < at) continue;
    once(`trs${i}`, t, seg.t0 + at, () => { cue(t, i === 2 ? 'slam' : 'badge'); if (i === 2) { flash = 0.2; cue(t, 'crowd_big'); } });
    starShape(W / 2 + (i - 1) * 190, 520, 80, '#ffcb05', easeOutBack(clamp01((a - at) / 0.18)));
  }
  if (a > 1.0) {
    plainText('Showtime! Perfect lobs every time.', W / 2, 660, 56, '#f8f8f0');
    jamText('NEW BEST!', W / 2, 900, 100, { scale: 0.3 + 0.7 * easeOutBack(clamp01((a - 1.0) / 0.2)) });
  }
}

// ---------- cut: ranked ----------

/** Season 1 tiers in climbing order: name (the top ordinary tier is branded PokeJam Master), badge file stem (public/ranks), and the game's tier colour (style.css). */
const RK_TIERS: [string, string, string][] = [
  ['BRONZE', 'bronze', '#c9824a'], ['SILVER', 'silver', '#b8c2cf'], ['GOLD', 'gold', '#f2c53d'], ['PLATINUM', 'platinum', '#5fd4c4'],
  ['DIAMOND', 'diamond', '#6fb6ff'], ['PRISM', 'prism', '#c58bff'], ['ECLIPSE', 'eclipse', '#ff7a59'], ['POKEJAM MASTER', 'master', '#ff5db1'],
  ['ZENITH', 'zenith', '#ffe27a'],
];

function rankBadge(stem: string, x: number, y: number, size: number, k = 1, glow = 0) {
  const img = images.get(`rank-${stem}`);
  if (!img) return;
  ctx.save();
  if (glow > 0) {
    ctx.shadowColor = `rgba(255,226,122,${glow})`;
    ctx.shadowBlur = 90 * glow;
  }
  const s = size * k;
  ctx.drawImage(img, x - s / 2, y - s / 2, s, s);
  ctx.restore();
}

/** "RANKED · SEASON 1" chip over the filmed games. */
function rankedTag() {
  ctx.save();
  roundRect(W - 400, 38, 350, 58, 29, 'rgba(5,6,15,0.85)', '#ffe27a', 4);
  ctx.font = `800 36px ${SPORT}`;
  ctx.fillStyle = '#ffe27a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('RANKED · SEASON 1', W - 225, 68);
  ctx.restore();
}

/** RANKED IS LIVE, Season 1. */
function renderRkHook(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.72);
  const pop = (at: number) => 0.3 + 0.7 * easeOutBack(clamp01((a - at) / 0.22));
  once('rkh1', t, seg.t0 + 0.05, () => { flash = 0.2; cue(t, 'slam'); cue(t, 'crowd_big'); });
  const shake = a < 0.45 ? (Math.random() - 0.5) * 22 : 0;
  jamText('RANKED', W / 2 + shake, 300 + shake, 220, { scale: pop(0.05) });
  if (a > 0.5) {
    once('rkh2', t, seg.t0 + 0.5, () => cue(t, 'slam'));
    const s = pop(0.5);
    ctx.save();
    ctx.translate(W / 2, 560);
    ctx.scale(s, s);
    roundRect(-400, -80, 800, 160, 80, '#c0281b', '#fff', 8);
    ctx.fillStyle = Math.floor(a * 3) % 2 === 0 ? '#fff' : 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.arc(-310, 0, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `76px ${PIXEL}`;
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('IS LIVE', 40, 6);
    ctx.restore();
  }
  if (a > 1.0) {
    once('rkh3', t, seg.t0 + 1.0, () => cue(t, 'coin'));
    jamText('SEASON 1', W / 2, 800, 120, { fill: '#ffe27a', scale: pop(1.0) });
  }
}

/** Five placement matches, then the rank reveal. */
function renderRkPlace(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.88);
  jamText('5 PLACEMENT MATCHES', W / 2, 140, 100, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1 });
  const results = ['W', 'W', 'L', 'W', 'W'];
  results.forEach((r, i) => {
    const at = 0.2 + i * 0.2;
    const x = W / 2 + (i - 2) * 190;
    ctx.save();
    ctx.globalAlpha = a > at ? 1 : 0.35;
    roundRect(x - 75, 250, 150, 150, 75, a > at ? (r === 'W' ? '#21a366' : '#c0281b') : 'rgba(10,13,31,0.9)', '#fff', 5);
    ctx.restore();
    if (a < at) return;
    once(`rkp${i}`, t, seg.t0 + at, () => cue(t, r === 'W' ? 'card' : 'tick'));
    ctx.save();
    ctx.font = `80px ${PIXEL}`;
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(r, x + 4, 330);
    ctx.restore();
  });
  const reveal = 1.4;
  if (a > reveal) {
    once('rkp-reveal', t, seg.t0 + reveal, () => { flash = 0.3; cue(t, 'slam'); cue(t, 'crowd_big'); });
    const k = easeOutBack(clamp01((a - reveal) / 0.3));
    rankBadge('gold', W / 2 - 380, 700, 320, k, 0.6);
    plainText('YOU PLACED', W / 2 + 160, 590, 56, '#aab0d8');
    jamText('GOLD 2', W / 2 + 160, 730, 140, { fill: '#f2c53d', scale: 0.3 + 0.7 * k, maxW: 760 });
  }
}

/** The ladder: eight tiers light up one by one, then Zenith above them all. */
function renderRkClimb(seg: Segment, t: number, a: number) {
  ctx.fillStyle = '#07051a';
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, 520, 60, W / 2, 520, 1000);
  glow.addColorStop(0, 'rgba(139,92,246,0.35)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  const zAt = 1.9;
  if (a < zAt) {
    jamText('CLIMB THE LADDER', W / 2, 130, 110, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1 });
    // A rising staircase: each tier a step higher.
    RK_TIERS.slice(0, 8).forEach(([name, stem, color], i) => {
      const at = 0.2 + i * 0.17;
      const x = 150 + i * 231;
      const y = 820 - i * 62;
      if (a < at) {
        ctx.save();
        ctx.globalAlpha = 0.18;
        rankBadge(stem, x, y, 170);
        ctx.restore();
        return;
      }
      once(`rkc${i}`, t, seg.t0 + at, () => cue(t, i === 7 ? 'slam' : 'badge'));
      const k = easeOutBack(clamp01((a - at) / 0.2));
      rankBadge(stem, x, y, 190, k);
      ctx.save();
      ctx.font = `800 ${name.length > 9 ? 30 : 36}px ${SPORT}`;
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(name, x, y + 120);
      ctx.restore();
    });
    return;
  }
  // Zenith.
  const za = a - zAt;
  once('rkc-z', t, seg.t0 + zAt, () => { flash = 0.45; cue(t, 'slam'); cue(t, 'evolve'); cue(t, 'crowd_big'); });
  ctx.save();
  ctx.translate(W / 2, 470);
  ctx.rotate(za * 0.5);
  for (let i = 0; i < 18; i++) {
    ctx.rotate((Math.PI * 2) / 18);
    ctx.fillStyle = i % 2 ? 'rgba(255,226,122,0.10)' : 'rgba(255,255,255,0.05)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-80, -1200);
    ctx.lineTo(80, -1200);
    ctx.fill();
  }
  ctx.restore();
  const k = za < 0.3 ? 2.2 - 1.2 * easeOutBack(za / 0.3) : 1 + 0.03 * Math.sin(za * 5);
  rankBadge('zenith', W / 2, 450, 420, k, 1);
  jamText('ZENITH', W / 2, 780, 170, { fill: '#ffe27a', scale: za < 0.25 ? 0.3 + 0.7 * easeOutBack(za / 0.25) : 1 });
  if (za > 0.6) plainText('ABOVE POKEJAM MASTER. ONLY THE BEST.', W / 2, 950, 60, '#f8f8f0');
}

/** Season 1, six weeks, and no rage quitting. */
function renderRkSeason(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.86);
  const pop = (at: number) => 0.3 + 0.7 * easeOutBack(clamp01((a - at) / 0.22));
  once('rks1', t, seg.t0 + 0.05, () => { flash = 0.15; cue(t, 'slam'); });
  jamText('SEASON 1', W / 2, 260, 170, { fill: '#ffe27a', scale: pop(0.05) });
  if (a > 0.4) {
    once('rks2', t, seg.t0 + 0.4, () => cue(t, 'slam'));
    jamText('6 WEEKS. GO.', W / 2, 470, 130, { fill: '#f8f8f0', scale: pop(0.4) });
  }
  if (a > 1.0) plainText("DON'T RAGE QUIT. QUITTERS GET BANNED.", W / 2, 700, 64, '#ff7a59');
}

// ---------- cut: hype ----------

/** Cold open on the milestone. */
function renderHyHook(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.72);
  const pop = (at: number) => 0.3 + 0.7 * easeOutBack(clamp01((a - at) / 0.22));
  once('hy0', t, seg.t0 + 0.05, () => { cue(t, 'crowd_low'); cue(t + 0.05, 'whistle'); });
  if (a > 0.2) {
    once('hy1', t, seg.t0 + 0.2, () => { flash = 0.3; cue(t, 'slam'); cue(t, 'crowd_big'); say(t, 'fire_2', true); });
    const n = Math.round(100000 * clamp01((a - 0.2) / 0.6) ** 0.6);
    const shake = a > 0.8 && a < 1.1 ? (Math.random() - 0.5) * 22 : 0;
    jamText(`${n.toLocaleString('en-US')}${a > 0.8 ? '+' : ''}`, W / 2 + shake, 380 + shake, 210, { scale: pop(0.2), maxW: W - 100 });
  }
  if (a > 0.9) jamText('GAMES PLAYED', W / 2, 600, 120, { fill: '#f8f8f0', scale: pop(0.9) });
  if (a > 1.5) plainText('THIS IS POKé JAM.', W / 2, 790, 72, '#ffcb05');
}

/** Every mode, fast. */
function renderHyModes(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.86);
  const modes: [string, string][] = [
    ['QUICK PLAY', '#3b6fd8'], ['FRANCHISE', '#e8b923'], ['ONLINE', '#21d07a'], ['RANKED', '#c58bff'],
    ['3-POINT CONTEST', '#ff7a59'], ['TRAINING', '#7fd0e8'], ['WEEKLY CHALLENGES', '#ffcb05'],
  ];
  modes.forEach(([name, color], i) => {
    const at = 0.1 + i * 0.3;
    if (a < at) return;
    once(`hym${i}`, t, seg.t0 + at, () => cue(t, i === modes.length - 1 ? 'slam' : 'card'));
    const k = easeOutBack(clamp01((a - at) / 0.18));
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = modes.length % 2 && i === modes.length - 1 ? W / 2 : W / 2 + (col ? 1 : -1) * 440;
    const y = 200 + row * 200;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(k, k);
    roundRect(-400, -75, 800, 150, 75, 'rgba(10,13,31,0.95)', color, 7);
    ctx.font = `${name.length > 12 ? 44 : 64}px ${PIXEL}`;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, 4, 6);
    ctx.restore();
  });
}

// ---------- cut: holders ----------

/** GOT $PJAM? Then sign in with the wallet that holds it. */
function renderHHook(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.72);
  const pop = (at: number) => 0.3 + 0.7 * easeOutBack(clamp01((a - at) / 0.22));
  once('hh1', t, seg.t0 + 0.05, () => { flash = 0.2; cue(t, 'slam'); cue(t, 'coin'); cue(t, 'crowd_low'); });
  jamText('GOT', W / 2, 200, 130, { fill: '#f8f8f0', scale: pop(0.05) });
  if (a > 0.3) pjam(W / 2, 400, 220, a - 0.3);
  if (a > 1.0) {
    once('hh2', t, seg.t0 + 1.0, () => { flash = 0.15; cue(t, 'slam'); });
    const s = pop(1.0);
    ctx.save();
    ctx.translate(W / 2, 700);
    ctx.scale(s, s);
    roundRect(-560, -80, 1120, 160, 80, '#7c5cff', '#fff', 8);
    ctx.font = `800 72px ${SPORT}`;
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SIGN IN WITH YOUR WALLET', 0, 4);
    ctx.restore();
  }
}

/** Sign in, link the wallet, and the profile is made. */
function renderHSignin(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.88);
  jamText('MAKE YOUR PROFILE', W / 2, 120, 110, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1 });
  // A profile card building itself (placeholder trainer and wallet).
  const k = easeOutBack(clamp01((a - 0.2) / 0.3));
  ctx.save();
  ctx.translate(W / 2 - 360, 560);
  ctx.scale(k, k);
  roundRect(-300, -260, 600, 520, 28, 'rgba(10,13,31,0.96)', '#7c5cff', 6);
  ctx.restore();
  if (k > 0.5) sprite(25, W / 2 - 360, 500, 220);
  if (a > 0.6) plainText('TRAINER', W / 2 - 360, 560, 60, '#f8f8f0');
  if (a > 0.9) plainText('WALLET 7xKX…9fQ2', W / 2 - 360, 640, 44, '#aab0d8');
  if (a > 1.3) {
    once('hs-ok', t, seg.t0 + 1.3, () => { flash = 0.15; cue(t, 'card'); cue(t, 'crowd'); });
    roundRect(W / 2 - 560, 690, 400, 70, 35, '#21a366', '#fff', 4);
    plainText('PROFILE MADE!', W / 2 - 360, 726, 44, '#fff');
  }
  const steps = ['SIGN IN (NOT AS A GUEST)', 'LINK YOUR WALLET', "YOUR GAMES COUNT"];
  steps.forEach((label, i) => {
    const at = 0.4 + i * 0.4;
    if (a < at) return;
    once(`hs${i}`, t, seg.t0 + at, () => cue(t, 'tick'));
    const kk = easeOutBack(clamp01((a - at) / 0.22));
    const y = 330 + i * 170;
    ctx.save();
    ctx.translate((1 - kk) * 300, 0);
    roundRect(W / 2 + 20, y - 60, 760, 120, 22, 'rgba(10,13,31,0.95)', '#ffcb05', 5);
    ctx.beginPath();
    ctx.arc(W / 2 + 100, y, 40, 0, Math.PI * 2);
    ctx.fillStyle = '#ffcb05';
    ctx.fill();
    ctx.font = `48px ${PIXEL}`;
    ctx.fillStyle = '#14122a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), W / 2 + 104, y + 3);
    ctx.font = `800 ${label.length > 18 ? 46 : 54}px ${SPORT}`;
    ctx.fillStyle = '#f8f8f0';
    ctx.textAlign = 'left';
    ctx.fillText(label, W / 2 + 165, y + 3);
    ctx.restore();
  });
}

/** Hold 1M: auto-entered every week. 1 entry per 1M, up to 5M counted. */
function renderHHold(seg: Segment, t: number, a: number) {
  ctx.fillStyle = '#0a0612';
  ctx.fillRect(0, 0, W, H);
  goldRays(a, 460);
  once('hd', t, seg.t0 + 0.05, () => { flash = 0.2; cue(t, 'slam'); cue(t, 'coin'); say(t, 'heating_1', true); });
  jamText('HOLD 1M $PJAM', W / 2, 120, 130, { scale: a < 0.22 ? 0.3 + 0.7 * easeOutBack(a / 0.22) : 1, maxW: W - 120 });
  if (a > 0.4) plainText('AUTO-ENTERED IN THE WEEKLY RAFFLE. NO CHALLENGES NEEDED.', W / 2, 250, 54, '#f8f8f0');
  // 1M .. 5M, a ticket for each.
  for (let i = 0; i < 5; i++) {
    const at = 0.8 + i * 0.3;
    if (a < at) continue;
    once(`hdt${i}`, t, seg.t0 + at, () => cue(t, i === 4 ? 'slam' : 'card'));
    const k = easeOutBack(clamp01((a - at) / 0.2));
    const x = W / 2 + (i - 2) * 220;
    ctx.save();
    ctx.translate(x, 540);
    ctx.scale(k, k);
    roundRect(-95, -150, 190, 300, 18, '#ffcb05', '#fff', 6);
    ctx.font = `800 34px ${SPORT}`;
    ctx.fillStyle = '#14122a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ENTRY', 0, -90);
    ctx.font = `110px ${PIXEL}`;
    ctx.fillText(String(i + 1), 6, 10);
    ctx.font = `800 40px ${SPORT}`;
    ctx.fillText(`${i + 1}M`, 0, 100);
    ctx.restore();
  }
  if (a > 2.4) jamText('UP TO 5 ENTRIES', W / 2, 820, 100, { fill: '#ffe27a', scale: 0.3 + 0.7 * easeOutBack(clamp01((a - 2.4) / 0.22)) });
  if (a > 2.8) plainText('1 ENTRY PER 1M · 5M COUNTED · PLUS YOUR CHALLENGE ENTRIES', W / 2, 950, 48, '#aab0d8');
}

/** No purchase needed: the challenges still get you in. */
function renderHFree(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.88);
  const pop = (at: number) => 0.3 + 0.7 * easeOutBack(clamp01((a - at) / 0.22));
  once('hf', t, seg.t0 + 0.05, () => { flash = 0.15; cue(t, 'slam'); });
  jamText('NO $PJAM?', W / 2, 260, 150, { fill: '#f8f8f0', scale: pop(0.05) });
  if (a > 0.4) {
    once('hf2', t, seg.t0 + 0.4, () => cue(t, 'slam'));
    jamText('NO PROBLEM.', W / 2, 450, 150, { scale: pop(0.4) });
  }
  if (a > 0.9) plainText('FINISH THE WEEKLY CHALLENGES TO ENTER. NO PURCHASE NEEDED.', W / 2, 650, 54, '#ffcb05');
  if (a > 1.3) plainText('RULES AT POKEJAM.XYZ', W / 2, 760, 54, '#f8f8f0');
}

// ---------- cut: ads ----------

/** Placeholder bookings for the trailer's boards: generic copy only, never a real brand. */
const SAMPLE_ADS: BoardAd[] = [
  { text: 'YOUR BRAND HERE', theme: 'fire' },
  { text: 'YOUR TOKEN HERE', theme: 'electric' },
  { text: 'YOUR PROJECT HERE', theme: 'water' },
  { text: 'GM FROM THE COURT', theme: 'psychic' },
];
/**
 * The plans and USDC prices on the Advertise page (pokejam_live_ad_plans, #125), with the page's own badges:
 * "Save N%" per hour against the hourly plan (savePercent in src/ads/plans.ts), "Best value" on the month.
 */
const AD_PLANS: [string, string, string][] = [['1 HOUR', '$15', ''], ['1 DAY', '$40', 'SAVE 88%'], ['1 WEEK', '$150', 'SAVE 94%'], ['1 MONTH', '$500', 'BEST VALUE']];

function renderAdHook(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.7);
  const pop = (at: number) => 0.3 + 0.7 * easeOutBack(clamp01((a - at) / 0.22));
  once('adh1', t, seg.t0 + 0.05, () => { flash = 0.2; cue(t, 'slam'); cue(t, 'crowd_low'); });
  jamText('YOUR BRAND', W / 2, 300, 190, { scale: pop(0.05), maxW: W - 120 });
  if (a > 0.45) {
    once('adh2', t, seg.t0 + 0.45, () => { flash = 0.25; cue(t, 'slam'); cue(t, 'crowd_big'); });
    const shake = a < 0.8 ? (Math.random() - 0.5) * 20 : 0;
    jamText('ON THE COURT', W / 2 + shake, 520 + shake, 150, { fill: '#f8f8f0', scale: pop(0.45), maxW: W - 120 });
  }
  if (a > 1.0) plainText('COURTSIDE ADS ARE LIVE', W / 2, 720, 64, '#ffcb05');
}

/** A close-up of the real courtside LED board, the booked ads taking turns. */
function renderAdBoard(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.86);
  // The board is the canvas's top band (top Y_FAR-22, 20px tall): blow up its left half, crisp.
  const zoom = 1 + 0.06 * clamp01(a / 2.8);
  const bw = W * zoom;
  const bh = (W / 240) * 30 * zoom;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#05060f';
  ctx.fillRect(0, 430 - bh / 2 - 12, W, bh + 24);
  ctx.drawImage(bgCanvas, 0, 72, 240, 30, (W - bw) / 2, 430 - bh / 2, bw, bh);
  ctx.restore();
  once('adb', t, seg.t0 + 0.05, () => { flash = 0.15; cue(t, 'whoosh'); });
  jamText('EVERY GAME. EVERY PLAYER.', W / 2, 110, 92, { scale: a < 0.22 ? 0.3 + 0.7 * easeOutBack(a / 0.22) : 1, maxW: W - 120 });
  if (a > 0.7) plainText('QUICK PLAY · FRANCHISE · ONLINE · RANKED', W / 2, 720, 60, '#f8f8f0');
  if (a > 1.3) {
    once('adb2', t, seg.t0 + 1.3, () => cue(t, 'slam'));
    jamText('ON THE LED BOARD', W / 2, 870, 110, { scale: 0.3 + 0.7 * easeOutBack(clamp01((a - 1.3) / 0.22)) });
  }
}

/** The four plans with their USDC prices. */
function renderAdTiers(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.88);
  jamText('PICK YOUR SLOT', W / 2, 120, 110, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1 });
  AD_PLANS.forEach(([name, price, badge], i) => {
    const at = 0.25 + i * 0.28;
    if (a < at) return;
    once(`adt${i}`, t, seg.t0 + at, () => cue(t, i === 3 ? 'slam' : 'card'));
    const k = easeOutBack(clamp01((a - at) / 0.22));
    const x = W / 2 + (i - 1.5) * 430;
    const best = i === 3;
    ctx.save();
    ctx.translate(x, 540);
    ctx.scale(k, k);
    if (best) {
      ctx.shadowColor = 'rgba(255,203,5,0.8)';
      ctx.shadowBlur = 60;
    }
    roundRect(-190, -240, 380, 480, 26, best ? '#2a1f05' : 'rgba(10,13,31,0.95)', best ? '#ffcb05' : 'rgba(255,255,255,0.4)', best ? 8 : 5);
    ctx.shadowBlur = 0;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 64px ${SPORT}`;
    ctx.fillStyle = '#f2f0e6';
    ctx.fillText(name, 0, -150);
    ctx.font = `${price.length > 3 ? 78 : 96}px ${PIXEL}`;
    ctx.fillStyle = best ? '#ffcb05' : '#f8f8f0';
    ctx.fillText(price, 6, 10);
    ctx.font = `800 40px ${SPORT}`;
    ctx.fillStyle = '#aab0d8';
    ctx.fillText('USDC', 0, 110);
    if (badge) {
      roundRect(-140, 150, 280, 60, 30, best ? '#ffcb05' : '#e3350d', '#fff', 4);
      ctx.font = `800 36px ${SPORT}`;
      ctx.fillStyle = best ? '#14122a' : '#fff';
      ctx.fillText(badge, 0, 182);
    }
    ctx.restore();
  });
}

/** Or buy and burn $PJAM, 20% off the USDC price at the live token price. */
function renderAdBurn(seg: Segment, t: number, a: number) {
  ctx.fillStyle = '#120403';
  ctx.fillRect(0, 0, W, H);
  // Flames licking up from the bottom.
  for (let i = 0; i < 70; i++) {
    const x = ((i * 137.5) % W);
    const life = ((a * (0.9 + (i % 5) * 0.15) + i * 0.13) % 1);
    const y = H + 40 - life * (420 + (i % 7) * 50);
    const r = (1 - life) * (40 + (i % 4) * 14);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,${200 - life * 120},40,${0.75 * (1 - life)})`);
    g.addColorStop(1, 'rgba(227,53,13,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  once('adbu', t, seg.t0 + 0.05, () => { flash = 0.25; cue(t, 'slam'); cue(t, 'fire'); cue(t, 'crowd'); say(t, 'fire_1', true); });
  jamText('OR BUY & BURN', W / 2, 200, 150, { scale: a < 0.22 ? 0.3 + 0.7 * easeOutBack(a / 0.22) : 1, maxW: W - 120 });
  if (a > 0.4) pjam(W / 2, 430, 200, a - 0.4);
  if (a > 1.0) {
    once('adbu2', t, seg.t0 + 1.0, () => { flash = 0.2; cue(t, 'slam'); cue(t, 'coin'); });
    const p = clamp01((a - 1.0) / 0.18);
    ctx.save();
    ctx.translate(W / 2, 680);
    ctx.rotate(-0.06);
    ctx.scale(2.4 - 1.4 * p, 2.4 - 1.4 * p);
    ctx.globalAlpha = 0.4 + 0.6 * p;
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#ffcb05';
    ctx.strokeRect(-300, -70, 600, 140);
    ctx.font = `80px ${PIXEL}`;
    ctx.fillStyle = '#ffcb05';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('20% OFF', 6, 6);
    ctx.restore();
  }
  if (a > 1.6) plainText('PRICED LIVE IN $PJAM. BURNED TOKENS LEAVE THE SUPPLY.', W / 2, 880, 54, '#f2f0e6');
}

/** Booking in three steps. */
function renderAdSteps(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.88);
  jamText('BOOK IT IN 3 STEPS', W / 2, 120, 110, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1 });
  const steps = ['PICK A PLAN', 'WRITE YOUR AD', 'PAY FROM YOUR WALLET'];
  steps.forEach((label, i) => {
    const at = 0.3 + i * 0.4;
    if (a < at) return;
    once(`ads${i}`, t, seg.t0 + at, () => cue(t, i === 2 ? 'slam' : 'card'));
    const k = easeOutBack(clamp01((a - at) / 0.22));
    const y = 330 + i * 190;
    ctx.save();
    ctx.translate((1 - k) * 300, 0);
    roundRect(W / 2 - 560, y - 75, 1120, 150, 24, 'rgba(10,13,31,0.95)', '#ffcb05', 5);
    ctx.beginPath();
    ctx.arc(W / 2 - 460, y, 52, 0, Math.PI * 2);
    ctx.fillStyle = '#ffcb05';
    ctx.fill();
    ctx.font = `64px ${PIXEL}`;
    ctx.fillStyle = '#14122a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), W / 2 - 456, y + 4);
    ctx.font = `800 70px ${SPORT}`;
    ctx.fillStyle = '#f8f8f0';
    ctx.textAlign = 'left';
    ctx.fillText(label, W / 2 - 370, y + 4);
    ctx.restore();
  });
  if (a > 1.7) plainText('THEN WATCH IT RUN COURTSIDE.', W / 2, 960, 60, '#ffcb05');
}

// ---------- shared: gold rays ----------

function goldRays(a: number, cy = 480) {
  ctx.save();
  ctx.translate(W / 2, cy);
  ctx.rotate(a * 0.35);
  for (let i = 0; i < 18; i++) {
    ctx.rotate((Math.PI * 2) / 18);
    ctx.fillStyle = i % 2 ? 'rgba(255,203,5,0.10)' : 'rgba(255,255,255,0.04)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-90, -1300);
    ctx.lineTo(90, -1300);
    ctx.fill();
  }
  ctx.restore();
}

// ---------- cut: threept ----------

/** The filmed contest: Pikachu, money rack in the far corner, a fixed seed, and the balls released late (missed). */
const TP_SEED = 4242;
const TP_MONEY_RACK: RackId = 4;
const TP_LATE = new Set([2, 8, 13, 17]);
/** Clips play the contest at this speed (game seconds per video second). */
const TP_SPEED = 1.5;
let tpResults: { t: number; ball: BallResult }[] = [];
let tpFinal = { score: 0, makes: 0 };

const tpShooter = () => monByDex(25);
const newTpRun = () => new ContestRun(tpShooter(), TP_MONEY_RACK, undefined, TP_SEED);

/** The scripted thumb: press when aiming, let go at the ideal release (or late, on the planned misses). */
function tpInput(run: ContestRun): ShootInput {
  if (run.stage === 'aim' && run.s.phase !== 'done') return { pressed: true, held: true };
  if (run.stage === 'hold') return { pressed: false, held: run.meter < (TP_LATE.has(run.s.ballIndex) ? IDEAL_RELEASE + 0.32 : IDEAL_RELEASE) };
  return { pressed: false, held: false };
}

/** Plays the whole contest once to find when each ball lands, so the clips can be cut around them. */
function tpScan() {
  const run = newTpRun();
  let gt = 0;
  tpResults = [];
  while (run.stage !== 'over' && gt < 75) {
    for (const ev of run.step(STEP, tpInput(run))) if (ev.kind === 'result') tpResults.push({ t: gt, ball: ev.ball });
    run.game.events.length = 0;
    run.game.sfx.length = 0;
    gt += STEP;
  }
  const sum = summarize(run.s);
  tpFinal = { score: sum.score, makes: sum.makes };
}

function renderTpHook(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.72);
  const pop = (at: number) => 0.3 + 0.7 * easeOutBack(clamp01((a - at) / 0.22));
  once('tph1', t, seg.t0 + 0.05, () => { flash = 0.15; cue(t, 'slam'); cue(t, 'crowd_low'); });
  jamText('3-POINT', W / 2, 260, 210, { scale: pop(0.05) });
  if (a > 0.4) {
    once('tph2', t, seg.t0 + 0.4, () => { flash = 0.25; cue(t, 'slam'); cue(t, 'crowd_big'); });
    jamText('CONTEST', W / 2, 480, 170, { fill: '#f8f8f0', scale: pop(0.4) });
  }
  if (a > 0.9) plainText('NEW MODE. PICK ANY POKéMON. LET IT FLY.', W / 2, 690, 60, '#ffcb05');
}

/** Five racks of five, the gold balls worth two, the money rack all gold. */
function renderTpRules(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.88);
  jamText('5 RACKS · 25 BALLS · 60 SECONDS', W / 2, 140, 84, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1, maxW: W - 120 });
  for (let r = 0; r < 5; r++) {
    const cx = W / 2 + (r - 2) * 350;
    const money = r === TP_MONEY_RACK;
    const at = 0.2 + r * 0.22;
    if (a < at) continue;
    once(`tpr${r}`, t, seg.t0 + at, () => cue(t, money ? 'coin' : 'card'));
    const k = easeOutBack(clamp01((a - at) / 0.2));
    ctx.save();
    ctx.translate(cx, 470);
    ctx.scale(k, k);
    roundRect(-150, 10, 300, 26, 8, '#20243a', money ? '#ffcb05' : '#3a3f5c', 4);
    for (let i = 0; i < 5; i++) {
      const gold = money || i === 4;
      ctx.beginPath();
      ctx.arc(-120 + i * 60, -18, 26, 0, Math.PI * 2);
      ctx.fillStyle = gold ? '#ffcb05' : '#e8762c';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = gold ? '#fff6d6' : '#5a2a0a';
      ctx.stroke();
    }
    ctx.font = `800 40px ${SPORT}`;
    ctx.fillStyle = money ? '#ffcb05' : '#f2f0e6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(money ? 'MONEY RACK' : `RACK ${r + 1}`, 0, 90);
    ctx.restore();
  }
  if (a > 1.4) plainText('GOLD BALLS = 2 POINTS. PICK YOUR MONEY RACK.', W / 2, 760, 60, '#ffcb05');
  if (a > 1.9) plainText('MAX SCORE: 34', W / 2, 880, 64, '#f8f8f0');
}

let tpClip: { run: ContestRun; view: CourtView; seg: Segment } | null = null;
const tpCanvas = document.createElement('canvas');
/** A stretch of the real contest, with the time and score up top. */
function renderTpClip(seg: Segment & { kind: 'tp-clip' }, t: number, first: boolean) {
  if (first || !tpClip || tpClip.seg !== seg) {
    const run = newTpRun();
    let gt = 0;
    while (gt < seg.from - 1e-9 && run.stage !== 'over') {
      run.step(STEP, tpInput(run));
      run.game.events.length = 0;
      run.game.sfx.length = 0;
      gt += STEP;
    }
    tpClip = { run, view: new CourtView(tpCanvas, run), seg };
  }
  const { run, view } = tpClip;
  const steps = Math.round((TP_SPEED / FPS) / STEP);
  for (let i = 0; i < steps; i++) {
    for (const ev of run.step(STEP, tpInput(run))) {
      if (ev.kind === 'release') view.released(ev.grade);
      else if (ev.kind === 'result') {
        const make = ev.ball.result === 'make';
        view.landed(ev.ball.points, ev.ball.money, make);
        if (make) {
          cue(t, ev.ball.money ? 'crowd_big' : 'crowd');
          if (ev.ball.money) cue(t, 'coin');
          // The announcer: a three call on a make, and he's on fire once the money rack starts falling.
          say(t, ev.ball.rack === TP_MONEY_RACK && ev.ball.money ? `fire_${1 + (ev.ball.index % 2)}` : `three_${1 + (ev.ball.index % 3)}`);
        }
      } else if (ev.kind === 'buzzer') cue(t, 'buzzer');
    }
    view.handle(run.game.events.splice(0), run);
    for (const x of run.game.sfx.splice(0)) cue(t, x);
  }
  view.draw(run, steps * STEP);
  // Closer than the mode's own framing: the shooting half of the court, the racks and the hoop.
  ctx.drawImage(tpCanvas, 112, 54, 368, 207, 0, 0, W, H);
  // Time and score.
  const sum = summarize(run.s);
  // Time and score sit in the dark space right of the court, clear of every rack.
  const box = (y: number, label: string, value: string, color: string) => {
    const x = W - 200;
    roundRect(x - 150, y, 300, 130, 18, 'rgba(5,6,15,0.9)', color, 5);
    ctx.save();
    ctx.font = `800 34px ${SPORT}`;
    ctx.fillStyle = '#aab0d8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y + 34);
    ctx.font = `60px ${PIXEL}`;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y + 92);
    ctx.restore();
  };
  const left = Math.max(0, Math.ceil(run.s.timeLeft));
  box(360, 'TIME', `:${String(left).padStart(2, '0')}`, left <= 10 ? '#ff5a3c' : '#f8f8f0');
  box(520, 'SCORE', String(sum.score), '#ffcb05');
  if (seg.label) {
    roundRect(50, H - 130, 720, 90, 45, 'rgba(5,6,15,0.9)', '#ffcb05', 5);
    plainText(seg.label, 410, H - 84, 52, '#ffcb05');
  }
}

/** The final score, counting up, out of 34. */
function renderTpScore(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.88);
  once('tps', t, seg.t0 + 0.05, () => { flash = 0.2; cue(t, 'slam'); cue(t, 'crowd_big'); sayNext(t, 'final'); });
  sprite(25, W / 2 - 520, 780, 360);
  plainText('FINAL SCORE', W / 2 + 160, 300, 70, '#aab0d8');
  const n = Math.round(tpFinal.score * clamp01(a / 0.7));
  jamText(`${n} / 34`, W / 2 + 160, 480, 200, { scale: a < 0.2 ? 0.3 + 0.7 * easeOutBack(a / 0.2) : 1, maxW: 1000 });
  if (a > 0.9) plainText(`${tpFinal.makes} OF 25 FROM DOWNTOWN. BEAT IT.`, W / 2 + 160, 680, 60, '#ffcb05');
}

// ---------- cut: regions ----------

/** A franchise region as the spot shows it, read from the game's own region data (src/franchise/regions.ts). */
interface RegionSpot { name: string; gen: number; color: string; badges: string[]; leaders: string[]; aces: number[]; champ: string; champAce: number }
const regionSpot = (r: RegionDef, color: string): RegionSpot => ({
  name: r.name.toUpperCase(), gen: r.generation, color,
  badges: r.gyms.map((g) => g.badge ?? ''),
  leaders: r.gyms.map((g) => g.leader.toUpperCase()),
  aces: r.gyms.map((g) => g.star ?? 25),
  // "Johto Elite Four & Champion Lance" -> "ELITE FOUR & CHAMPION LANCE"
  champ: (r.finale.title ?? r.finale.leader).replace(new RegExp(`^${r.name} `), '').toUpperCase(),
  champAce: r.finale.star ?? 149,
});
const REGION_JOHTO = regionSpot(JOHTO, '#e8b923');
const REGION_HOENN = regionSpot(HOENN, '#2f78d0');
/** The release cut: the regions are out, not coming. */
const REGIONS_LIVE = CUT === 'regionslive';

function renderRHook(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.72);
  const pop = (at: number) => 0.3 + 0.7 * easeOutBack(clamp01((a - at) / 0.22));
  once('rh1', t, seg.t0 + 0.05, () => { flash = 0.15; cue(t, 'slam'); cue(t, 'crowd_low'); });
  jamText(REGIONS_LIVE ? 'JOHTO + HOENN' : 'FRANCHISE', W / 2, 280, REGIONS_LIVE ? 150 : 170, { scale: pop(0.05), maxW: W - 120 });
  if (a > 0.4) {
    once('rh2', t, seg.t0 + 0.4, () => { flash = 0.25; cue(t, 'slam'); cue(t, 'crowd_big'); });
    jamText(REGIONS_LIVE ? 'OUT NOW IN FRANCHISE' : 'IS GOING ON TOUR', W / 2, 480, 110, { fill: '#f8f8f0', scale: pop(0.4), maxW: W - 120 });
  }
  if (a > 0.8) plainText('2 NEW REGIONS · 16 NEW BADGES', W / 2, 700, 64, '#ffcb05');
}

/** A region: name and generation, its eight badges with leaders and aces, then its Elite Four and champion. */
function renderRegion(r: RegionSpot, seg: Segment, t: number, a: number) {
  ctx.fillStyle = '#05060f';
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, 450, 60, W / 2, 450, 1000);
  glow.addColorStop(0, `${r.color}55`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  once(`rg-${r.name}`, t, seg.t0 + 0.05, () => { flash = 0.2; cue(t, 'slam'); cue(t, 'crowd'); });
  jamText(r.name, W / 2, 120, 150, { scale: a < 0.22 ? 0.3 + 0.7 * easeOutBack(a / 0.22) : 1 });
  plainText(`GEN ${r.gen} · 8 NEW GYMS${REGIONS_LIVE ? ' · LIVE NOW' : ''}`, W / 2, 235, 54, r.color);
  r.badges.forEach((b, i) => {
    const at = 0.25 + i * 0.11;
    const x = W / 2 + (i - 3.5) * 225;
    if (a < at) return;
    once(`rg-${r.name}-${i}`, t, seg.t0 + at, () => cue(t, 'badge'));
    const k = easeOutBack(clamp01((a - at) / 0.2));
    sprite(r.aces[i], x, 640, 150 * k);
    const img = images.get(`badge-${b}`);
    if (img) ctx.drawImage(img, x - 60 * k, 380 - 60 * k, 120 * k, 120 * k);
    ctx.save();
    ctx.font = `800 ${r.leaders[i].length > 8 ? 26 : 32}px ${SPORT}`;
    ctx.fillStyle = '#f2f0e6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(r.leaders[i], x, 690);
    ctx.restore();
  });
  const fin = 1.4;
  if (a > fin) {
    once(`rg-${r.name}-fin`, t, seg.t0 + fin, () => { flash = 0.2; cue(t, 'slam'); cue(t, 'crowd_big'); });
    const k = easeOutBack(clamp01((a - fin) / 0.25));
    sprite(r.champAce, 330, 1020, 260 * k);
    jamText('THEN', W / 2 + 120, 840, 70, { fill: '#f8f8f0', scale: 0.3 + 0.7 * k });
    jamText(r.champ, W / 2 + 120, 950, 70, { scale: 0.3 + 0.7 * k, maxW: 1300 });
  }
}

/** Gen 3 Pokémon pouring into the pool. */
function renderRWall(seg: Segment, t: number, a: number) {
  ctx.fillStyle = '#070a1c';
  ctx.fillRect(0, 0, W, H);
  // Jirachi and Deoxys stay out: they're saved for the Legendary DLC.
  const gen3 = POKEMON.filter((m) => m.dex >= 252 && m.dex <= 384);
  const cell = 150;
  const cols = Math.ceil(W / cell) + 2;
  const rows = Math.ceil(H / cell) + 1;
  const off = (a * 700) % cell;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!gen3.length) break;
      const m = gen3[(r * 13 + c * 7 + Math.floor((a * 700) / cell) * 3) % gen3.length];
      const x = c * cell - off + (r % 2 ? cell / 2 : 0) - cell;
      ctx.globalAlpha = 0.75;
      sprite(m.dex, x + cell / 2, r * cell + 30 + cell - 18, 120);
    }
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(5,6,15,0.5)';
  ctx.fillRect(0, 0, W, H);
  once('rw', t, seg.t0 + 0.05, () => { flash = 0.15; cue(t, 'slam'); });
  const n = Math.round(121 * clamp01(a / 1.0) ** 0.7);
  jamText(`${n} NEW POKéMON`, W / 2, H / 2 - 40, 150, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1 });
  if (a > 0.7) plainText('GEN 3 JOINS THE DRAFT', W / 2, H / 2 + 110, 64, '#ffcb05');
}

/** Win a full season to unlock the next region, and a locked "???" teasing more generations to come. */
function renderRUnlock(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.86);
  jamText('WIN THE SEASON. UNLOCK THE NEXT.', W / 2, 160, 84, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1, maxW: W - 120 });
  const steps: [string, string][] = [['KANTO', '#e3350d'], ['JOHTO', '#e8b923'], ['HOENN', '#2f78d0'], ['???', '#8f95c0']];
  steps.forEach(([name, color], i) => {
    const at = 0.2 + i * 0.4;
    if (a < at) return;
    const tease = i === 3;
    once(`ru${i}`, t, seg.t0 + at, () => { cue(t, tease ? 'slam' : 'card'); if (tease) flash = 0.25; });
    const x = W / 2 + (i - 1.5) * 450;
    const k = easeOutBack(clamp01((a - at) / 0.22)) * (tease ? 1 + 0.05 * Math.sin(a * 10) : 1);
    ctx.save();
    ctx.translate(x, 520);
    ctx.scale(k, k);
    if (tease) {
      ctx.shadowColor = 'rgba(255,203,5,0.7)';
      ctx.shadowBlur = 50;
    }
    roundRect(-180, -100, 360, 200, 24, 'rgba(10,13,31,0.94)', tease ? '#ffcb05' : color, 8);
    ctx.shadowBlur = 0;
    ctx.font = `${tease ? 80 : 52}px ${PIXEL}`;
    ctx.fillStyle = tease ? '#ffcb05' : color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, 4, 6);
    ctx.restore();
    if (i > 0) {
      ctx.save();
      ctx.fillStyle = '#f8f8f0';
      ctx.beginPath();
      const ax = x - 225;
      ctx.moveTo(ax - 40, 490); ctx.lineTo(ax + 30, 520); ctx.lineTo(ax - 40, 550);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  });
  if (a > 1.0) plainText('EACH REGION UNLOCKS AFTER A FULL SEASON', W / 2, 770, 56, '#f2f0e6');
  if (a > 1.6) jamText('MORE GENS. COMING SEASONS.', W / 2, 900, 84, { scale: 0.3 + 0.7 * easeOutBack(clamp01((a - 1.6) / 0.22)), maxW: W - 120 });
}

// ---------- cut: packs ----------

/** A sealed pack shaking harder and harder in the dark: "SOMETHING'S COMING". */
function renderPHook(seg: Segment, t: number, a: number) {
  ctx.fillStyle = '#05060f';
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, 500, 40, W / 2, 500, 700);
  glow.addColorStop(0, `rgba(255,203,5,${0.08 + 0.25 * clamp01(a / 2)})`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  once('ph0', t, seg.t0 + 0.05, () => cue(t, 'crowd_low'));
  for (let i = 0; i < 4; i++) once(`ph${i}`, t, seg.t0 + 0.3 + i * 0.35, () => cue(t, 'tick'));
  const shake = Math.pow(clamp01(a / 2), 2) * 26;
  boosterPack(W / 2 + (Math.random() - 0.5) * shake, 500 + (Math.random() - 0.5) * shake, 1.2, (Math.random() - 0.5) * shake * 0.004, t, clamp01(a / 2));
  if (a > 0.3) plainText("SOMETHING'S COMING...", W / 2, 900, 64, '#f2f0e6');
}

// ---------- cut: challenges ----------

/** "WEEKLY CHALLENGES" chip over the filmed games. */
function weeklyTag() {
  ctx.save();
  roundRect(W - 420, 38, 370, 58, 29, 'rgba(5,6,15,0.85)', '#21d07a', 4);
  ctx.font = `800 36px ${SPORT}`;
  ctx.fillStyle = '#21d07a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('WEEKLY CHALLENGES', W - 235, 68);
  ctx.restore();
}

/** WEEKLY CHALLENGES, then the four goals from the game's challenges screen. */
function renderCHook(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.72);
  const pop = (at: number) => 0.3 + 0.7 * easeOutBack(clamp01((a - at) / 0.22));
  once('ch1', t, seg.t0 + 0.05, () => { flash = 0.15; cue(t, 'slam'); cue(t, 'crowd_low'); });
  jamText('WEEKLY', W / 2, 300, 170, { scale: pop(0.05) });
  if (a > 0.5) {
    once('ch2', t, seg.t0 + 0.5, () => { flash = 0.2; cue(t, 'slam'); cue(t, 'crowd_big'); });
    jamText('CHALLENGES', W / 2, 520, 150, { fill: '#21d07a', scale: pop(0.5), maxW: W - 120 });
  }
  if (a > 1.1) plainText('EVERY WEEK. NEW GOALS. WIN A POKéMON CARD.', W / 2, 730, 60, '#ffcb05');
}

/** The four goals, each ticking to done as the list goes down. */
function renderCList(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.88);
  jamText('THIS WEEK', W / 2, 120, 110, { scale: a < 0.2 ? easeOutBack(a / 0.2) : 1 });
  const goals: [string, string, number, number][] = [
    ['PLAY OFFLINE', 'Quick Play or Franchise, played by you', 3, 3],
    ['PLAY ONLINE', 'Finished matches', 3, 3],
    ['SOCIAL', 'Share a result or finish a social match', 1, 1],
    ['CLIMB A RANK', 'One step up the ladder', 1, 1],
  ];
  goals.forEach(([label, detail, need, total], i) => {
    const at = 0.25 + i * 0.6;
    if (a < at) return;
    const k = easeOutBack(clamp01((a - at) / 0.25));
    const y = 260 + i * 170;
    const x = W / 2 - 560;
    once(`cl${i}`, t, seg.t0 + at + 0.35, () => cue(t, 'card'));
    ctx.save();
    ctx.translate((1 - k) * 260, 0);
    roundRect(x, y, 1120, 140, 22, 'rgba(10,13,31,0.94)', '#21d07a', 5);
    // Checkbox: fills in once the step is reached.
    const done = a > at + 0.35;
    roundRect(x + 30, y + 35, 70, 70, 14, done ? '#21d07a' : 'rgba(255,255,255,0.1)', done ? '#fff' : 'rgba(255,255,255,0.4)', 4);
    if (done) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + 46, y + 70);
      ctx.lineTo(x + 60, y + 86);
      ctx.lineTo(x + 86, y + 52);
      ctx.stroke();
    }
    ctx.font = `800 62px ${SPORT}`;
    ctx.fillStyle = '#f2f0e6';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + 130, y + 56);
    ctx.font = `700 36px ${SPORT}`;
    ctx.fillStyle = '#aab0d8';
    ctx.fillText(detail, x + 130, y + 104);
    ctx.font = `800 60px ${SPORT}`;
    ctx.fillStyle = done ? '#21d07a' : '#f2f0e6';
    ctx.textAlign = 'right';
    ctx.fillText(done ? 'DONE' : `0/${need}`, x + 1090, y + 70);
    ctx.restore();
    void total;
  });
}

/** The prize: the weekly winner gets a Pokémon card from Collector Crypt. */
function renderCPrize(seg: Segment, t: number, a: number) {
  ctx.fillStyle = '#05060f';
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2, 470);
  ctx.rotate(a * 0.4);
  for (let i = 0; i < 16; i++) {
    ctx.rotate((Math.PI * 2) / 16);
    ctx.fillStyle = i % 2 ? 'rgba(255,203,5,0.09)' : 'rgba(122,162,255,0.07)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-90, -1200);
    ctx.lineTo(90, -1200);
    ctx.fill();
  }
  ctx.restore();
  once('cp1', t, seg.t0 + 0.05, () => { flash = 0.25; cue(t, 'slam'); cue(t, 'crowd_big'); });
  jamText('WEEKLY WINNER GETS', W / 2, 110, 90, { fill: '#f8f8f0', scale: a < 0.2 ? easeOutBack(a / 0.2) : 1 });
  // A holo card flipping in.
  const k = easeOutBack(clamp01((a - 0.2) / 0.35));
  const flip = Math.abs(Math.cos(clamp01((a - 0.2) / 0.5) * Math.PI * 2));
  ctx.save();
  ctx.translate(W / 2, 470);
  ctx.scale(k * Math.max(0.08, a < 0.7 ? flip : 1), k);
  ctx.rotate(Math.sin(a * 2) * 0.03);
  ctx.shadowColor = 'rgba(255,203,5,0.8)';
  ctx.shadowBlur = 70;
  const cw = 300;
  const ch = 420;
  const hue = (a * 140) % 360;
  const g = ctx.createLinearGradient(-cw / 2, -ch / 2, cw / 2, ch / 2);
  g.addColorStop(0, `hsl(${hue}, 85%, 60%)`);
  g.addColorStop(0.5, '#fff7c2');
  g.addColorStop(1, `hsl(${(hue + 160) % 360}, 85%, 55%)`);
  roundRect(-cw / 2, -ch / 2, cw, ch, 18, '#ffcb05', '#000', 8);
  ctx.shadowBlur = 0;
  roundRect(-cw / 2 + 18, -ch / 2 + 18, cw - 36, ch - 36, 12, g, 'rgba(0,0,0,0.5)', 4);
  ctx.font = `160px ${PIXEL}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#000';
  ctx.fillText('?', 10, 22);
  ctx.fillStyle = '#fff';
  ctx.fillText('?', 0, 12);
  ctx.restore();
  if (a > 0.8) {
    once('cp2', t, seg.t0 + 0.8, () => { cue(t, 'coin'); });
    jamText('A POKéMON CARD', W / 2, 800, 110, { scale: 0.3 + 0.7 * easeOutBack(clamp01((a - 0.8) / 0.22)) });
  }
  if (a > 1.2) plainText('FROM COLLECTOR CRYPT', W / 2, 940, 72, '#ffcb05');
}

/** Bonus raffle entries: no purchase needed, hold PJAM or play for them. */
function renderCBonus(seg: Segment, t: number, a: number) {
  renderBackground(t, 0.86);
  const pop = (at: number) => 0.3 + 0.7 * easeOutBack(clamp01((a - at) / 0.22));
  once('cb1', t, seg.t0 + 0.05, () => { flash = 0.12; cue(t, 'slam'); });
  jamText('NO PURCHASE NEEDED', W / 2, 200, 100, { fill: '#f8f8f0', scale: pop(0.05), maxW: W - 120 });
  if (a > 0.5) {
    once('cb2', t, seg.t0 + 0.5, () => { flash = 0.2; cue(t, 'card'); cue(t, 'crowd'); });
    // Five bonus-entry tickets, filling in one by one.
    for (let i = 0; i < 5; i++) {
      const at = 0.6 + i * 0.22;
      if (a < at) continue;
      const x = W / 2 + (i - 2) * 200;
      const k = easeOutBack(clamp01((a - at) / 0.2));
      ctx.save();
      ctx.translate(x, 500);
      ctx.scale(k, k);
      roundRect(-90, -130, 180, 260, 18, '#ffcb05', '#fff', 6);
      ctx.font = `800 36px ${SPORT}`;
      ctx.fillStyle = '#14122a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('ENTRY', 0, -60);
      ctx.font = `120px ${PIXEL}`;
      ctx.fillText(String(i + 1), 6, 30);
      ctx.restore();
    }
  }
  if (a > 1.5) plainText('HOLD 1M PJAM OR PLAY. UP TO 5 BONUS ENTRIES.', W / 2, 760, 58, '#ffcb05');
  if (a > 2.0) plainText('RAFFLE RULES AT POKEJAM.XYZ', W / 2, 880, 54, '#f8f8f0');
}

// ---------- shared ----------

function pjam(x: number, y: number, size: number, pj: number) {
  const s = pj < 0.25 ? 3.2 - 2.2 * easeOutBack(pj / 0.25) : 1 + 0.03 * Math.sin(pj * 6);
  const gold = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
  gold.addColorStop(0, '#fff7c2');
  gold.addColorStop(0.45, '#ffcb05');
  gold.addColorStop(1, '#b37400');
  const shake = pj > 0.25 && pj < 0.55 ? (Math.random() - 0.5) * 26 : 0;
  jamText('$PJAM', x + shake, y + shake, size, { scale: s, fill: gold, maxW: W - 100 });
  const gx = ((pj * 900) % (W + 700)) - 400;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createLinearGradient(gx - 120, 0, gx + 120, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(gx - 120, y - size * 0.9, 240, size * 1.6);
  ctx.restore();
}

function fadeOut(seg: Segment, t: number, dur: number) {
  if (seg.t1 - t < dur) {
    ctx.fillStyle = `rgba(0,0,0,${clamp01(1 - (seg.t1 - t) / dur)})`;
    ctx.fillRect(0, 0, W, H);
  }
}

function renderSegment(seg: Segment, t: number, first: boolean) {
  const a = t - seg.t0;
  switch (seg.kind) {
    case 'tipoff': renderTipoff(seg, t, a); break;
    case 'logo': renderLogo(seg, t, a); break;
    case 'wall': renderWall(seg, t, a); break;
    case 'clock': renderClock(seg, t, a); break;
    case 'legends': renderLegends(seg, t, a); break;
    case 'badges': renderBadges(seg, t, a); break;
    case 'evolve': renderEvolve(seg, t, a); break;
    case 'outro': (RETRO ? renderROutro : renderOutro)(seg, t, a); break;
    case 'v-hook': renderVHook(seg, t, a); break;
    case 'v-cards': renderVCards(seg, t, a); break;
    case 'v-outro': renderVOutro(seg, t, a); break;
    case 'f-intro': renderFIntro(seg, t, a); break;
    case 'f-draft': renderFDraft(t, a); break;
    case 'f-subs': renderFSubs(seg, t, a); break;
    case 'f-evolve': renderFEvolve(seg, t, a); break;
    case 'f-champs': renderFChamps(seg, t, a); break;
    case 't-title': renderTTitle(seg, t, a); break;
    case 't-num': renderTNum(seg as Segment & { rank?: number }, t, a); break;
    case 'o-live': renderOLive(seg, t, a); break;
    case 'o-match': renderOMatch(seg, t, a); break;
    case 'o-draft': renderODraft(seg, t, a); break;
    case 'o-ranked': renderORanked(seg, t, a); break;
    case 'o-packs': renderOPacks(seg, t, a); break;
    case 'w-hook': renderWHook(seg, t, a); break;
    case 'w-choice': renderWChoice(seg, t, a); break;
    case 'w-speed': renderWSpeed(seg, t, a); break;
    case 'w-sim': renderWSim(seg, t, a); break;
    case 'tr-hook': renderTrHook(seg, t, a); break;
    case 'tr-menu': renderTrMenu(seg, t, a); break;
    case 'tr-drill': renderTrDrill(seg, t, first); break;
    case 'tr-stars': renderTrStars(seg, t, a); break;
    case 'rk-hook': renderRkHook(seg, t, a); break;
    case 'rk-place': renderRkPlace(seg, t, a); break;
    case 'rk-climb': renderRkClimb(seg, t, a); break;
    case 'rk-season': renderRkSeason(seg, t, a); break;
    case 'c-hook': renderCHook(seg, t, a); break;
    case 'c-list': renderCList(seg, t, a); break;
    case 'c-bonus': renderCBonus(seg, t, a); break;
    case 'c-prize': renderCPrize(seg, t, a); break;
    case 'p-hook': renderPHook(seg, t, a); break;
    case 'r-hook': renderRHook(seg, t, a); break;
    case 'r-johto': renderRegion(REGION_JOHTO, seg, t, a); break;
    case 'r-hoenn': renderRegion(REGION_HOENN, seg, t, a); break;
    case 'r-wall': renderRWall(seg, t, a); break;
    case 'r-unlock': renderRUnlock(seg, t, a); break;
    case 'tp-hook': renderTpHook(seg, t, a); break;
    case 'tp-rules': renderTpRules(seg, t, a); break;
    case 'tp-clip': renderTpClip(seg, t, first); break;
    case 'tp-score': renderTpScore(seg, t, a); break;
    case 'ad-hook': renderAdHook(seg, t, a); break;
    case 'ad-board': renderAdBoard(seg, t, a); break;
    case 'ad-tiers': renderAdTiers(seg, t, a); break;
    case 'ad-burn': renderAdBurn(seg, t, a); break;
    case 'ad-steps': renderAdSteps(seg, t, a); break;
    case 'h-hook': renderHHook(seg, t, a); break;
    case 'h-signin': renderHSignin(seg, t, a); break;
    case 'h-hold': renderHHold(seg, t, a); break;
    case 'h-free': renderHFree(seg, t, a); break;
    case 'hy-hook': renderHyHook(seg, t, a); break;
    case 'hy-modes': renderHyModes(seg, t, a); break;
    case 'gen-hook': renderGenHook(seg, t, a); break;
    case 'gen-wall': renderGenWall(seg, t, a); break;
    case 'gen-outro': renderGenOutro(seg, t, a); break;
    case 'clip': renderClip(seg, t, first); break;
  }
}

// ---------- cut: gen (a generation launch: only the Pokémon new in the update) ----------

/** Navy sunburst, slowly turning, behind the title cards. */
function genBurst(t: number) {
  ctx.fillStyle = '#0b1640';
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(t * 0.12);
  ctx.fillStyle = '#16245e';
  for (let i = 0; i < 24; i++) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, W, (i / 24) * Math.PI * 2, ((i + 0.5) / 24) * Math.PI * 2);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, W * 0.7);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.6)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
}

function genPill(text: string, x: number, y: number, size: number, bg: string, fg: string, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `800 ${size}px ${SPORT}`;
  const w = ctx.measureText(text).width + size * 1.2;
  const h = size * 1.35;
  ctx.fillStyle = '#000';
  ctx.fillRect(x - w / 2 + 6, y - h / 2 + 6, w, h);
  ctx.fillStyle = bg;
  ctx.fillRect(x - w / 2, y - h / 2, w, h);
  ctx.strokeStyle = '#ffcb05';
  ctx.lineWidth = 4;
  ctx.strokeRect(x - w / 2, y - h / 2, w, h);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 2);
  ctx.restore();
}

/** GEN N · REGION slams in with the two legends sliding in from the sides. */
function renderGenHook(seg: Segment, t: number, a: number) {
  genBurst(t);
  const slide = easeOutBack(clamp01(a / 0.45));
  sprite(GEN.art[0], -260 + slide * 560, H - 60, 620, { white: clamp01(1 - a / 0.3) });
  sprite(GEN.art[1], W + 260 - slide * 560, H - 60, 620, { flip: true, white: clamp01(1 - a / 0.3) });
  once('gen-hook-hit', t, seg.t0 + 0.2, () => { flash = 0.25; cue(t, 'slam'); });
  if (a > 0.2) jamText(`GEN ${GEN.gen}`, W / 2, H / 2 - 150, 220, { scale: 2.2 - 1.2 * easeOutBack(clamp01((a - 0.2) / 0.2)) });
  if (a > 0.5) plainText(GEN.region, W / 2, H / 2 + 40, 150, '#f2f0e6', SPORT, 900);
  if (a > 0.9) genPill(`${genNew().length} NEW POKéMON · NEW LEGENDS`, W / 2, H / 2 + 175, 50, '#c8102e', '#fff', clamp01((a - 0.9) / 0.15));
}

/** Lower third: red GEN tag, gold name bar, the Pokémon's types and a NEW chip. */
function genLower(seg: Segment & { kind: 'clip' }, f: number) {
  const k = clamp01((f - 4) / 7);
  if (k <= 0 || !seg.dex) return;
  const m = monByDex(seg.dex);
  const x = 50 - (1 - k) * 1100;
  const y = H - 200;
  ctx.save();
  ctx.fillStyle = '#000';
  ctx.fillRect(x + 8, y + 8, 790, 120);
  ctx.fillStyle = '#c8102e';
  ctx.fillRect(x, y, 150, 120);
  ctx.font = `30px ${PIXEL}`;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('GEN', x + 75, y + 40);
  ctx.fillText(String(GEN.gen), x + 75, y + 84);
  const g = ctx.createLinearGradient(0, y, 0, y + 120);
  g.addColorStop(0, '#ffe066');
  g.addColorStop(1, '#ffb300');
  ctx.fillStyle = g;
  ctx.fillRect(x + 150, y, 640, 120);
  ctx.textAlign = 'left';
  ctx.font = `italic 900 72px ${SPORT}`;
  ctx.fillStyle = '#1a1300';
  ctx.fillText(m.name.toUpperCase(), x + 180, y + 48);
  ctx.font = `800 30px ${SPORT}`;
  let tx = x + 182;
  for (const ty of m.types) {
    const w = ctx.measureText(ty.toUpperCase()).width + 24;
    ctx.fillStyle = TYPE_COLORS[ty] ?? '#555';
    ctx.fillRect(tx, y + 84, w, 30);
    ctx.fillStyle = '#fff';
    ctx.fillText(ty.toUpperCase(), tx + 12, y + 100);
    tx += w + 10;
  }
  ctx.fillStyle = '#c8102e';
  ctx.fillRect(x + 690, y + 84, 84, 30);
  ctx.fillStyle = '#fff';
  ctx.fillText('NEW', x + 704, y + 100);
  if (k < 1) {
    ctx.globalAlpha = 1 - k;
    ctx.fillStyle = '#fff';
    ctx.fillRect(x, y, 790, 120);
  }
  ctx.restore();
}

/** Every new Pokémon scrolling past, a counter running to the total. */
function renderGenWall(seg: Segment, t: number, a: number) {
  const fresh = genNew();
  ctx.fillStyle = '#070a1c';
  ctx.fillRect(0, 0, W, H);
  const cell = 150;
  const cols = Math.ceil(W / cell) + 2;
  const rows = Math.ceil(H / cell) + 1;
  const speed = 700;
  const off = (a * speed) % cell;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const m = fresh[(r * 13 + c * 7 + Math.floor((a * speed) / cell) * 3) % fresh.length];
      const x = c * cell - off + (r % 2 ? cell / 2 : 0) - cell;
      const y = r * cell + 30;
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = TIER_COLORS[tier(m.ovr)][0] + '33';
      ctx.fillRect(x + 6, y + 6, cell - 12, cell - 12);
      ctx.globalAlpha = 0.75;
      sprite(m.dex, x + cell / 2, y + cell - 18, 120);
    }
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(5,6,15,0.5)';
  ctx.fillRect(0, 0, W, H);
  const n = Math.round(fresh.length * clamp01(a / 1.3) ** 0.7);
  once('gen-wall-n', t, seg.t0 + 1.3, () => { flash = 0.2; cue(t, 'slam'); cue(t, 'crowd'); });
  jamText(`${n} NEW POKéMON`, W / 2, H / 2 - 50, 140, { scale: a < 0.2 ? easeOutBack(a / 0.2) : a > 1.3 && a < 1.5 ? 1.12 - (a - 1.3) * 0.6 : 1 });
  if (a > 0.5) plainText(GEN.wallLine, W / 2, H / 2 + 90, 56, '#ffcb05');
}

/** End card: logo, GEN N · REGION, the launch line, the URL and five new faces. */
function renderGenOutro(seg: Segment, t: number, a: number) {
  genBurst(t);
  const k = clamp01(a / 0.25);
  once('gen-outro-hit', t, seg.t0 + 0.02, () => { flash = 0.35; cue(t, 'slam'); cue(t, 'crowd_big'); });
  logo(W / 2, 150, 110, a < 0.25 ? 2.4 - 1.4 * k * k : 1);
  if (a > 0.15) plainText(`GEN ${GEN.gen} · ${GEN.region}`, W / 2, 290, 64, '#ffcb05', PIXEL, 400);
  if (a > 0.3) jamText(GEN.when, W / 2, 470, 190, { scale: 2 - easeOutBack(clamp01((a - 0.3) / 0.2)), fill: '#f8f8f0' });
  if (a > 0.55) genPill('pokejam.xyz', W / 2, 640, 64, '#c8102e', '#fff', clamp01((a - 0.55) / 0.15));
  GEN.row.forEach((d, i) => {
    const appear = clamp01((a - 0.7 - i * 0.07) / 0.2);
    if (appear <= 0) return;
    sprite(d, W / 2 + (i - 2) * 300, H - 40 + Math.sin(t * 4 + i) * 6 + (1 - easeOutBack(appear)) * 200, 240);
  });
  fadeOut(seg, t, 0.35);
}

// ---------- public API ----------

let lastSeg: Segment | null = null;

export function renderFrame(i: number) {
  const t = i / fps;
  const seg = segments.find((s) => t >= s.t0 && t < s.t1) ?? segments[segments.length - 1];
  const first = seg !== lastSeg;
  // A clip's callouts end with the clip; scenes add their own.
  if (first) callouts = callouts.filter((c) => c.t0 >= seg.t0);
  if (first && seg.kind !== 'clip' && seg.kind !== 'tipoff') cue(t, 'whoosh');
  lastSeg = seg;
  ctx.save();
  renderSegment(seg, t, first);
  drawCallouts(t);
  if (flash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${Math.min(1, flash * 3)})`;
    ctx.fillRect(0, 0, W, H);
    flash -= 1 / fps;
  }
  if (RETRO) vhs(t);
  scanlines();
  ctx.restore();
}

export async function prepare(): Promise<{ frames: number; fps: number }> {
  await preload(POKEMON);
  await Promise.all([
    loadImage('icon', `${import.meta.env.BASE_URL}icon.svg`),
    ...RK_TIERS.map(([, stem]) => loadImage(`rank-${stem}`, `${import.meta.env.BASE_URL}ranks/${stem}@2x.png`)),
    ...[...REGION_JOHTO.badges, ...REGION_HOENN.badges].map((b) => loadImage(`badge-${b}`, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(badgeSvg(b, true, 200))}`)),
    ...[...BADGES, 'Elite'].map((b) => loadImage(`badge-${b}`, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(badgeSvg(b, true, 200))}`)),
  ]);
  await document.fonts.load(`40px ${PIXEL}`);
  await document.fonts.load(`800 40px ${SPORT}`);
  await loadAnnouncer();

  const scans: Scan[] = [];
  for (let seed = 1; seed <= 22; seed++) scans.push(scanGame(seed));
  const used = new Set<string>();
  const key = (h: Highlight) => `${h.seed}:${h.step}`;
  const pick = (kinds: Highlight['kind'][], seconds: number, eventAt: number, slow: boolean, ok: (h: Highlight) => boolean = () => true): ClipPlan => {
    const all = scans.flatMap((s) => s.highlights.filter((h) => kinds.includes(h.kind) && !used.has(key(h)) && ok(h)).map((h) => ({ h, s })));
    all.sort((x, y) => y.h.score - x.h.score);
    for (const { h, s } of all) {
      const p = plan(h, s, seconds, eventAt, slow);
      if (p) {
        used.add(key(h));
        return p;
      }
    }
    throw new Error(`No usable ${kinds.join('/')} highlight`);
  };

  /** First choice that has a usable highlight, so a cut never fails for want of one kind of play. */
  const pickAny = (choices: Highlight['kind'][][], seconds: number, eventAt: number, slow: boolean, ok?: (h: Highlight) => boolean): ClipPlan => {
    for (const kinds of choices) {
      try { return pick(kinds, seconds, eventAt, slow, ok); } catch { /* try the next kind */ }
    }
    if (ok) return pickAny(choices, seconds, eventAt, slow);
    throw new Error(`No usable ${choices.flat().join('/')} highlight`);
  };
  const LABELS: Record<Highlight['kind'], string> = { dunk: 'POSTER DUNK', three: 'FROM DOWNTOWN', block: 'GET THAT OUTTA HERE', fire: 'HEATING UP', buzzer: 'AT THE BUZZER' };
  const label = (p: ClipPlan) => {
    const g = new SeededGame(p.h.seed);
    const m = g.g.players.concat(g.g.bench).find((x) => x.id === p.h.player)?.mon;
    const what = p.h.kind === 'dunk' ? (p.h.oop ? 'ALLEY-OOP' : DUNK_MOVES[m?.types[0] ?? 'Normal']) : LABELS[p.h.kind];
    return `${m?.name.toUpperCase() ?? ''} · ${what}`;
  };

  const s: Segment[] = [];
  let t = 0;
  const add = (seg: Segment) => { s.push(seg); t = seg.t1; };
  const clip = (kinds: Highlight['kind'][][], seconds: number, eventAt: number, slow = true, style: 'hero' | 'montage' = 'hero') =>
    add({ kind: 'clip', t0: t, t1: t + seconds, plan: pickAny(kinds, seconds, eventAt, slow), style });
  let musicStart = 0;
  let musicEnd = 0;
  if (CUT === 'vertical') {
    add({ kind: 'v-hook', t0: t, t1: t + 2.6 });
    clip([['dunk']], 4.2, 2.6);
    add({ kind: 'v-cards', t0: t, t1: t + 3.4 });
    clip([['fire'], ['three']], 3.6, 1.4);
    clip([['buzzer'], ['three'], ['dunk']], 4.2, 2.0);
    clip([['block']], 3.2, 1.8);
    for (let i = 0; i < 3; i++) clip([['dunk']], 0.9, 0.6, false, 'montage');
    add({ kind: 'v-outro', t0: t, t1: t + 4.8 });
    musicStart = 0.15;
    musicEnd = s[s.length - 1].t0 + 2.0;
  } else if (CUT === 'franchise') {
    add({ kind: 'f-intro', t0: t, t1: t + 2.8 });
    add({ kind: 'logo', t0: t, t1: t + 2.2 });
    musicStart = s[1].t0 + 0.3;
    add({ kind: 'f-draft', t0: t, t1: t + 3.4 });
    clip([['dunk']], 4.5, 2.8);
    add({ kind: 'f-subs', t0: t, t1: t + 3.0 });
    clip([['block']], 3.8, 2.1);
    add({ kind: 'f-evolve', t0: t, t1: t + 3.6 });
    add({ kind: 'badges', t0: t, t1: t + 3.2 });
    clip([['fire'], ['buzzer']], 4.2, 1.7);
    add({ kind: 'f-champs', t0: t, t1: t + 3.0 });
    add({ kind: 'outro', t0: t, t1: t + 5.4 });
    musicEnd = s[s.length - 1].t0 + 2.2;
  } else if (CUT === 'top5') {
    add({ kind: 't-title', t0: t, t1: t + 2.4 });
    musicStart = 0.25;
    // Pick #1 first so it gets the best dunk, then fill the countdown.
    const one = pickAny([['dunk']], 4.6, 2.8, true);
    const plays: [number, ClipPlan, number][] = [
      [5, pickAny([['three'], ['fire']], 3.6, 2.0, true), 3.6],
      [4, pickAny([['block']], 3.6, 2.0, true), 3.6],
      [3, pickAny([['dunk']], 3.8, 2.2, true, (h) => h.player !== one.h.player), 3.8],
      [2, pickAny([['buzzer'], ['fire'], ['three']], 4.2, 2.0, true), 4.2],
      [1, one, 4.6],
    ];
    for (const [rank, p, sec] of plays) {
      add({ kind: 't-num', t0: t, t1: t + 0.8, rank } as Segment);
      add({ kind: 'clip', t0: t, t1: t + sec, plan: p, style: 'hero', rank, lower: label(p) });
    }
    add({ kind: 'outro', t0: t, t1: t + 5.4 });
    musicEnd = s[s.length - 1].t0 + 2.2;
  } else if (CUT === 'online') {
    // Short on purpose (under 30 s): the news lands in the first second.
    add({ kind: 'o-live', t0: t, t1: t + 2.6 });
    musicStart = 0.1;
    clip([['dunk']], 3.2, 2.0);
    add({ kind: 'o-match', t0: t, t1: t + 2.4 });
    add({ kind: 'o-draft', t0: t, t1: t + 2.8 });
    clip([['block'], ['buzzer']], 2.8, 1.6);
    add({ kind: 'o-ranked', t0: t, t1: t + 3.4 });
    add({ kind: 'o-packs', t0: t, t1: t + 3.4 });
    for (let i = 0; i < 2; i++) clip([['dunk']], 0.9, 0.6, false, 'montage');
    add({ kind: 'outro', t0: t, t1: t + 4.2 });
    musicEnd = s[s.length - 1].t0 + 1.6;
  } else if (CUT === 'gen') {
    // On the score's grid: one 4/4 bar at 93.5 BPM per cut, the drop at 1.7 s (17.1 s in all).
    const BAR = 2.56667;
    const dexCache = new Map<number, SeededGame>();
    const dexOf = (h: Highlight) => {
      if (!dexCache.has(h.seed)) dexCache.set(h.seed, new SeededGame(h.seed));
      const g = dexCache.get(h.seed)!.g;
      return g.players.concat(g.bench).find((x) => x.id === h.player)?.mon.dex ?? 0;
    };
    const featured = new Set<number>();
    const fresh = (h: Highlight) => {
      const d = dexOf(h);
      return !featured.has(d) && !GEN.old.has(d) && d >= GEN.dex[0] && d <= GEN.dex[1];
    };
    const genClip = (kinds: Highlight['kind'][][], seconds: number, eventAt: number, slow: boolean, style: 'hero' | 'montage') => {
      const p = pickAny(kinds, seconds, eventAt, slow, fresh);
      const dex = dexOf(p.h);
      featured.add(dex);
      add({ kind: 'clip', t0: t, t1: t + seconds, plan: p, style, lower: monByDex(dex).name.toUpperCase(), dex });
    };
    add({ kind: 'gen-hook', t0: t, t1: t + 1.7 });
    musicStart = 0;
    genClip([['dunk']], BAR, 1.55, true, 'hero');
    genClip([['block'], ['three'], ['dunk']], BAR, 1.55, true, 'hero');
    genClip([['three'], ['fire'], ['dunk']], 1.6667, 1.1, false, 'hero');
    genClip([['dunk']], BAR - 1.6667, 0.6, false, 'montage');
    add({ kind: 'gen-wall', t0: t, t1: t + BAR });
    genClip([['dunk'], ['buzzer']], 1.6667, 1.1, false, 'hero');
    genClip([['dunk'], ['block']], BAR - 1.6667, 0.6, false, 'montage');
    add({ kind: 'gen-outro', t0: t, t1: t + BAR });
    musicEnd = t;
  } else if (CUT === 'hype') {
    tpScan();
    const money = tpResults.find((x) => x.ball.rack === TP_MONEY_RACK) ?? tpResults[tpResults.length - 1];
    add({ kind: 'hy-hook', t0: t, t1: t + 2.4 });
    add({ kind: 'logo', t0: t, t1: t + 2.0 });
    musicStart = s[1].t0 + 0.3;
    clip([['dunk']], 2.8, 1.9);
    add({ kind: 'wall', t0: t, t1: t + 3.0 });
    add({ kind: 'hy-modes', t0: t, t1: t + 3.2 });
    clip([['block'], ['buzzer']], 2.2, 1.3, false);
    add({ kind: 'rk-climb', t0: t, t1: t + 3.0 });
    add({ kind: 'tp-clip', t0: t, t1: t + 2.0, from: money.t - 1.5, label: '3-POINT CONTEST' });
    add({ kind: 'r-unlock', t0: t, t1: t + 2.6 });
    for (let i = 0; i < 3; i++) clip([['dunk']], 0.9, 0.6, false, 'montage');
    add({ kind: 'outro', t0: t, t1: t + 3.6 });
    musicEnd = s[s.length - 1].t0 + 1.6;
  } else if (CUT === 'holders') {
    add({ kind: 'h-hook', t0: t, t1: t + 2.2 });
    musicStart = 0.1;
    add({ kind: 'h-signin', t0: t, t1: t + 3.2 });
    add({ kind: 'h-hold', t0: t, t1: t + 3.6 });
    clip([['dunk']], 1.6, 1.1, false, 'montage');
    add({ kind: 'c-prize', t0: t, t1: t + 2.6 });
    add({ kind: 'h-free', t0: t, t1: t + 2.4 });
    add({ kind: 'outro', t0: t, t1: t + 3.4 });
    musicEnd = s[s.length - 1].t0 + 1.6;
  } else if (CUT === 'ads') {
    add({ kind: 'ad-hook', t0: t, t1: t + 2.0 });
    musicStart = 0.1;
    add({ kind: 'ad-board', t0: t, t1: t + 2.8 });
    clip([['dunk']], 2.0, 1.3, false, 'montage');
    add({ kind: 'ad-tiers', t0: t, t1: t + 3.4 });
    add({ kind: 'ad-burn', t0: t, t1: t + 3.0 });
    add({ kind: 'ad-steps', t0: t, t1: t + 2.6 });
    clip([['dunk']], 1.0, 0.7, false, 'montage');
    add({ kind: 'outro', t0: t, t1: t + 3.4 });
    musicEnd = s[s.length - 1].t0 + 1.6;
  } else if (CUT === 'threept') {
    tpScan();
    const r = tpResults;
    const money = r.find((x) => x.ball.rack === TP_MONEY_RACK) ?? r[r.length - 1];
    const lastShot = r[r.length - 1];
    add({ kind: 'tp-hook', t0: t, t1: t + 2.0 });
    musicStart = 0.1;
    add({ kind: 'tp-rules', t0: t, t1: t + 2.8 });
    add({ kind: 'tp-clip', t0: t, t1: t + 2.6, from: Math.max(0, r[0].t - 1.6) });
    add({ kind: 'tp-clip', t0: t, t1: t + 3.0, from: money.t - 1.7, label: 'MONEY RACK · EVERY BALL = 2' });
    add({ kind: 'tp-clip', t0: t, t1: t + 1.8, from: lastShot.t - 1.9, label: 'LAST BALL' });
    add({ kind: 'tp-score', t0: t, t1: t + 2.0 });
    add({ kind: 'outro', t0: t, t1: t + 3.4 });
    musicEnd = s[s.length - 1].t0 + 1.6;
  } else if (CUT === 'regions' || CUT === 'regionslive') {
    add({ kind: 'r-hook', t0: t, t1: t + 1.8 });
    musicStart = 0.1;
    add({ kind: 'r-johto', t0: t, t1: t + 3.4 });
    clip([['dunk']], 1.4, 0.9, false, 'montage');
    add({ kind: 'r-hoenn', t0: t, t1: t + 3.4 });
    add({ kind: 'r-wall', t0: t, t1: t + 2.0 });
    add({ kind: 'r-unlock', t0: t, t1: t + 2.8 });
    add({ kind: 'outro', t0: t, t1: t + 3.2 });
    musicEnd = s[s.length - 1].t0 + 1.6;
  } else if (CUT === 'packs') {
    // Under 10 seconds: a mystery pack, the even-teams face-off, one dunk, the end card.
    add({ kind: 'p-hook', t0: t, t1: t + 2.2 });
    musicStart = 0.1;
    add({ kind: 'o-packs', t0: t, t1: t + 3.0 });
    clip([['dunk']], 1.2, 0.8, false, 'montage');
    add({ kind: 'outro', t0: t, t1: t + 3.2 });
    musicEnd = s[s.length - 1].t0 + 1.7;
  } else if (CUT === 'challenges') {
    add({ kind: 'c-hook', t0: t, t1: t + 2.0 });
    musicStart = 0.1;
    // The how-to-qualify list holds long enough to read; the highlights are quick cuts.
    add({ kind: 'c-list', t0: t, t1: t + 5.4 });
    clip([['dunk']], 1.8, 1.2, false);
    add({ kind: 'c-prize', t0: t, t1: t + 2.6 });
    add({ kind: 'c-bonus', t0: t, t1: t + 3.6 });
    clip([['fire'], ['three']], 1.4, 0.9, false);
    add({ kind: 'outro', t0: t, t1: t + 3.4 });
    musicEnd = s[s.length - 1].t0 + 1.6;
  } else if (CUT === 'ranked') {
    add({ kind: 'rk-hook', t0: t, t1: t + 2.2 });
    musicStart = 0.1;
    add({ kind: 'rk-place', t0: t, t1: t + 2.6 });
    clip([['dunk']], 3.2, 2.0);
    add({ kind: 'rk-climb', t0: t, t1: t + 3.8 });
    clip([['block'], ['buzzer'], ['fire']], 2.6, 1.5);
    add({ kind: 'rk-season', t0: t, t1: t + 2.2 });
    add({ kind: 'outro', t0: t, t1: t + 3.4 });
    musicEnd = s[s.length - 1].t0 + 1.6;
  } else if (CUT === 'training') {
    add({ kind: 'tr-hook', t0: t, t1: t + 2.2 });
    musicStart = 0.1;
    add({ kind: 'tr-menu', t0: t, t1: t + 2.4 });
    for (const [d, sec, at] of [['layups', 2.5, 1.7], ['jumpshots', 2.5, 1.8], ['alleyoop', 3.2, 2.3]] as const) {
      const p = drillPlan(d, at, sec);
      add({ kind: 'tr-drill', t0: t, t1: t + sec, drill: d, ...p });
    }
    add({ kind: 'tr-stars', t0: t, t1: t + 1.8 });
    add({ kind: 'outro', t0: t, t1: t + 3.4 });
    musicEnd = s[s.length - 1].t0 + 1.6;
  } else if (CUT === 'watch') {
    add({ kind: 'w-hook', t0: t, t1: t + 2.4 });
    musicStart = 0.1;
    add({ kind: 'w-choice', t0: t, t1: t + 2.6 });
    clip([['dunk']], 3.4, 2.2);
    add({ kind: 'w-speed', t0: t, t1: t + 3.0 });
    add({ kind: 'w-sim', t0: t, t1: t + 2.6 });
    add({ kind: 'outro', t0: t, t1: t + 4.0 });
    musicEnd = s[s.length - 1].t0 + 1.6;
    simFinal = scans.reduce((best, x) => (Math.abs(x.score[0] - x.score[1]) <= 6 && x.score[0] > x.score[1] ? x : best), scans[0]).score;
  } else {
    add({ kind: 'tipoff', t0: t, t1: t + 3.6 });
    add({ kind: 'logo', t0: t, t1: t + 2.2 });
    musicStart = s[1].t0 + 0.3;
    clip([['dunk']], 5.5, 3.3);
    add({ kind: 'wall', t0: t, t1: t + 3.6 });
    add({ kind: 'clock', t0: t, t1: t + 3.0 });
    clip([['block']], 4, 2.2);
    add({ kind: 'legends', t0: t, t1: t + 2.8 });
    clip([['fire']], 4.5, 1.8);
    add({ kind: 'badges', t0: t, t1: t + 3.2 });
    add({ kind: 'evolve', t0: t, t1: t + 2.6 });
    for (let i = 0; i < 4; i++) clip(i === 1 ? [['three', 'dunk']] : [['dunk']], 1, 0.7, false, 'montage');
    add({ kind: 'outro', t0: t, t1: t + 5.4 });
    musicEnd = s[s.length - 1].t0 + 2.2;
  }
  segments = s;
  total = t;
  cue(musicStart, 'music_start');
  cue(musicEnd, 'music_end');
  return { frames: Math.round(total * fps), fps };
}

export function getCues(): Cue[] {
  return [...cues].sort((a, b) => a.t - b.t);
}

declare global {
  interface Window {
    trailer?: { prepare: typeof prepare; renderFrame: typeof renderFrame; getCues: typeof getCues; cut: Cut; size: [number, number] };
  }
}
window.trailer = { prepare, renderFrame, getCues, cut: CUT, size: [W, H] };

// Real-time preview: /trailer.html?play
if (new URLSearchParams(location.search).has('play')) {
  void prepare().then(({ frames }) => {
    let i = 0;
    const t0 = performance.now();
    const tick = () => {
      const target = Math.floor(((performance.now() - t0) / 1000) * fps);
      while (i <= target && i < frames) renderFrame(i++);
      if (i < frames) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
