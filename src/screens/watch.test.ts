import { describe, expect, it } from 'vitest';
import { COURTS } from '../data/courts';
import { monByDex } from '../data/pokemon';
import { Game } from '../game/game';
import { creditsOffline } from '../raffle/entries';
import { emptyIntent, type GameConfig, type TeamDef } from '../game/types';
import { claimUserTeam, finishGame, finishedMode, nextSpeed, resultTag, stepHeadless } from './watch';

const team = (name: string, dexes: number[]): TeamDef => ({
  name, abbr: name.slice(0, 3).toUpperCase(), color: '#3b6fd8', color2: '#16224a', human: false, roster: dexes.map(monByDex),
});
const config = (seed = 11): GameConfig => ({
  home: team('Pallet Town', [25, 381, 6, 445, 382]),
  away: team('Indigo Elite', [94, 130, 149, 248, 150]),
  quarterLen: 30, difficulty: 'pro', court: COURTS['Indigo Elite'], stamina: true, seed,
});

describe('watch helpers', () => {
  it('cycles 1x → 2x → 4x → 1x and recovers from odd values', () => {
    expect(nextSpeed(1)).toBe(2);
    expect(nextSpeed(2)).toBe(4);
    expect(nextSpeed(4)).toBe(1);
    expect(nextSpeed(8)).toBe(1);
  });

  it('tags results by how the game was decided', () => {
    expect(resultTag('Week 3', 'played')).toBe('Week 3');
    expect(resultTag('Week 3', 'simmed')).toBe('Week 3 · Simulated');
    expect(resultTag('Week 3', 'watched')).toBe('Week 3 · Watched');
  });

  it('skip finishes a game from mid-game with a final score', () => {
    const g = new Game(config());
    expect(stepHeadless(g, 600)).toBe(false);
    expect(g.phase).not.toBe('final');
    finishGame(g);
    expect(g.phase).toBe('final');
    expect(g.score[0] + g.score[1]).toBeGreaterThan(0);
    expect(g.events).toHaveLength(0);
  });

  it('is the same deterministic step: chunked or all at once gives one result', () => {
    const a = new Game(config(7));
    const b = new Game(config(7));
    finishGame(a);
    while (!stepHeadless(b, 997));
    expect(b.score).toEqual(a.score);
  });

  it('a spectator game has no player: junk written to the user input changes nothing', () => {
    const a = new Game(config(3));
    const b = new Game(config(3));
    b.userInput = { ...b.userInput, mx: 1, shoot: true, pass: true, turbo: true };
    finishGame(a);
    finishGame(b);
    expect(b.score).toEqual(a.score);
  });

  it('tags quick play results by mode', () => {
    expect(resultTag('Quick Play · Indigo Elite', 'played')).toBe('Quick Play · Indigo Elite');
    expect(resultTag('Quick Play · Indigo Elite', 'watched')).toBe('Quick Play · Indigo Elite · Watched');
    expect(resultTag('Quick Play · Indigo Elite', 'simmed')).toBe('Quick Play · Indigo Elite · Simulated');
  });

  it('a headless sim finishes and the user side can be claimed for the results screen', async () => {
    const { simulate } = await import('../franchise/league');
    const g = await simulate(config(5));
    expect(g.phase).toBe('final');
    expect(g.teams[0].human).toBe(false);
    claimUserTeam(g);
    expect(g.teams[0].human).toBe(true);
  });
});

describe('taking over a watched game', () => {
  const STEP = 1 / 60;
  /** A watched game stopped mid-play, with a team holding the ball. */
  const midGame = (team: 0 | 1, seed = 11) => {
    const g = new Game(config(seed));
    for (let i = 0; i < 60000; i++) {
      stepHeadless(g, 1);
      const o = g.ball.owner;
      if (i > 600 && g.phase === 'live' && g.ball.mode === 'held' && o?.team === team && o.state === 'free') return g;
    }
    throw new Error('no such moment');
  };
  const floor = (g: Game) => JSON.stringify({
    score: g.score, clock: g.clock, shot: g.shotClock, quarter: g.quarter, offense: g.offense, phase: g.phase, ball: [g.ball.x, g.ball.y, g.ball.z],
    owner: g.ball.owner?.id, players: g.players.map((p) => [p.id, p.x, p.y, p.energy, p.state, p.r]),
  });

  it('pause freezes a watched game', () => {
    const g = midGame(0);
    g.paused = true;
    const before = floor(g);
    stepHeadless(g, 600);
    expect(floor(g)).toBe(before);
  });

  it('keeps the floor as it is and gives the user the ball handler; the other team stays CPU', () => {
    const g = midGame(0);
    g.paused = true;
    const before = floor(g);
    expect(g.takeControl()).toBe(true);
    expect(floor(g)).toBe(before);
    const me = g.ball.owner!;
    expect(g.user).toBe(me);
    expect(g.players.filter((p) => p.human)).toEqual([me]);
    expect(g.teams.map((t) => t.human)).toEqual([true, false]);
    expect(g.users[1]).toBeNull();

    g.paused = false;
    const x = me.x;
    const dir = x > 47 ? -1 : 1;
    for (let i = 0; i < 20; i++) {
      g.userInput = { ...emptyIntent(), mx: dir };
      g.update(STEP);
    }
    expect(me.intent.mx).toBe(dir);
    expect((me.x - x) * dir).toBeGreaterThan(0.5);
    expect(g.players.filter((p) => p.team === 1 && p.human)).toHaveLength(0);
  });

  it('on defense the user gets a defender', () => {
    const g = midGame(1);
    g.takeControl();
    expect(g.user?.team).toBe(0);
    expect(g.user?.human).toBe(true);
  });

  it('during the jump ball the user gets the jumper', () => {
    const g = new Game(config(4));
    g.takeControl();
    expect(g.user).toBe(g.tipoff!.jumpers[0]);
  });

  it('a CPU jumper already in the air still releases on CPU timing, not the instant the user arrives', () => {
    const g = new Game(config(11));
    for (let i = 0; i < 60000 && !g.players.some((p) => p.team === 0 && p.state === 'shoot'); i++) stepHeadless(g, 1);
    const shooter = g.players.find((p) => p.team === 0 && p.state === 'shoot')!;
    expect(shooter.meter).toBeLessThan(shooter.releaseAt - 0.05);
    g.takeControl();
    expect(g.user).toBe(shooter);
    g.update(STEP);
    expect(shooter.state).toBe('shoot');
  });

  it('only works on a CPU-vs-CPU game that is still going', () => {
    const g = new Game(config(2));
    expect(g.takeControl()).toBe(true);
    expect(g.takeControl()).toBe(false);
    const done = finishGame(new Game(config(2)));
    expect(done.takeControl()).toBe(false);
    expect(done.teams[0].human).toBe(false);
  });

  it('goes back to watching mid-game: the floor is untouched and both teams are CPU', () => {
    const g = midGame(0);
    g.takeControl();
    g.update(STEP);
    g.paused = true;
    const before = floor(g);
    expect(g.releaseControl()).toBe(true);
    expect(floor(g)).toBe(before);
    expect(g.teams.map((t) => t.human)).toEqual([false, false]);
    expect(g.users).toEqual([null, null]);
    expect(g.players.concat(g.bench).filter((p) => p.human)).toHaveLength(0);
    expect(g.releaseControl()).toBe(false);
    stepHeadless(g, 600);
    expect(floor(g)).toBe(before);

    g.paused = false;
    const clock = g.clock;
    g.userInput = { ...emptyIntent(), mx: 1, shoot: true };
    stepHeadless(g, 120);
    expect(g.clock).toBeLessThan(clock);
  });

  it('can switch back and forth, and the user controls a player each time', () => {
    const g = midGame(0);
    for (let round = 0; round < 3; round++) {
      expect(g.takeControl()).toBe(true);
      const me = g.user!;
      expect(g.players.filter((p) => p.human)).toEqual([me]);
      g.userInput = { ...emptyIntent(), mx: 1 };
      g.update(STEP);
      expect(me.intent.mx).toBe(1);
      expect(g.releaseControl()).toBe(true);
      stepHeadless(g, 60);
      expect(g.user).toBeNull();
    }
  });

  it('a jumper the user started releases on CPU timing after going back to watching', () => {
    const g = midGame(0);
    g.takeControl();
    const me = g.user!;
    // Out past layup and dunk range, so SHOOT starts a jumper.
    me.x = 66; me.y = 25;
    g.userInput = { ...emptyIntent(), shoot: true, shootHeld: true };
    g.update(STEP);
    expect(me.state).toBe('shoot');
    me.releaseAt = 0; // stale timing, which must not be used
    expect(g.releaseControl()).toBe(true);
    expect(me.releaseAt).toBeGreaterThanOrEqual(0.3);
    g.update(STEP);
    expect(me.state).toBe('shoot');
    for (let i = 0; i < 120 && me.state === 'shoot'; i++) g.update(STEP);
    expect(me.state).not.toBe('shoot');
  });

  it('only releases a game the user is playing against the CPU, while it is going', () => {
    expect(new Game(config(2)).releaseControl()).toBe(false);
    const online = config(2);
    online.home.human = online.away.human = true;
    expect(new Game(online).releaseControl()).toBe(false);
    expect(online.home.human && online.away.human).toBe(true);
    const practice = { ...config(2), practice: true };
    practice.home.human = true;
    expect(new Game(practice).releaseControl()).toBe(false);
    const g = new Game(config(2));
    g.takeControl();
    finishGame(g);
    expect(g.phase).toBe('final');
    expect(g.releaseControl()).toBe(false);
  });

  it('a taken-over game counts as played', () => {
    expect(finishedMode('watched', false)).toBe('watched');
    expect(finishedMode('watched', true)).toBe('played');
    expect(finishedMode('simmed', false)).toBe('simmed');
    expect(resultTag('Week 3', finishedMode('watched', true))).toBe('Week 3');
    expect(creditsOffline(finishedMode('watched', true))).toBe(true);
    expect(creditsOffline(finishedMode('watched', false))).toBe(false);
  });
});

describe('watching a game the user started playing', () => {
  const STEP = 1 / 60;
  const playedConfig = () => {
    const cfg = config(11);
    cfg.home.human = true;
    return cfg;
  };
  const floor = (g: Game) => JSON.stringify({
    score: g.score, clock: g.clock, shot: g.shotClock, quarter: g.quarter, offense: g.offense, phase: g.phase, ball: [g.ball.x, g.ball.y, g.ball.z],
    owner: g.ball.owner?.id, players: g.players.map((p) => [p.id, p.x, p.y, p.energy, p.stamina, p.state, p.r]),
  });

  it('hands the home team to the CPU mid-game with the floor as it is, and can be taken over and watched again', () => {
    const g = new Game(playedConfig());
    for (let i = 0; i < 60000 && !(i > 600 && g.phase === 'live'); i++) stepHeadless(g, 1);
    expect(g.teams.map((t) => t.human)).toEqual([true, false]);
    expect(g.user).not.toBeNull();

    for (let round = 0; round < 2; round++) {
      g.paused = true;
      const before = floor(g);
      expect(g.releaseControl()).toBe(true);
      expect(floor(g)).toBe(before);
      expect(g.teams.map((t) => t.human)).toEqual([false, false]);
      expect(g.users).toEqual([null, null]);
      expect(g.players.concat(g.bench).filter((p) => p.human)).toHaveLength(0);
      stepHeadless(g, 600);
      expect(floor(g)).toBe(before); // paused: the clock is frozen

      g.paused = false;
      g.userInput = { ...emptyIntent(), mx: 1, shoot: true };
      stepHeadless(g, 120);
      expect(floor(g)).not.toBe(before);
      expect(g.user).toBeNull();

      expect(g.takeControl()).toBe(true);
      const me = g.user!;
      expect(g.players.filter((p) => p.human)).toEqual([me]);
      g.userInput = { ...emptyIntent(), mx: 1 };
      g.update(STEP);
      expect(me.intent.mx).toBe(1);
    }
  });

  it('a jumper in a played game releases on CPU timing once the user watches', () => {
    const g = new Game(playedConfig());
    for (let i = 0; i < 60000 && !(g.phase === 'live' && g.ball.mode === 'held' && g.ball.owner?.team === 0 && g.user === g.ball.owner && g.user.state === 'free'); i++) g.update(STEP);
    const me = g.user!;
    me.x = 66; me.y = 25;
    g.userInput = { ...emptyIntent(), shoot: true, shootHeld: true };
    g.update(STEP);
    expect(me.state).toBe('shoot');
    me.releaseAt = 0;
    expect(g.releaseControl()).toBe(true);
    expect(me.releaseAt).toBeGreaterThanOrEqual(0.3);
    g.update(STEP);
    expect(me.state).toBe('shoot');
  });
});
