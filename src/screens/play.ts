import { Announcer, CLIPS } from '../game/announcer';
import type { Audio } from '../game/audio';
import { Game } from '../game/game';
import { Hud } from '../game/hud';
import { ReplayRecorder } from '../game/replay';
import { Input } from '../game/input';
import { Renderer } from '../game/render';
import { preload } from '../game/sprites';
import type { WireInput } from '../game/sync';
import { emptyIntent, type GameConfig, type GameEvent, type Intent, type Player, type TeamId } from '../game/types';
import { spriteUrl } from '../data/pokemon';
import { esc } from '../util';
import { Voice, sharedVoice } from '../game/voice';
import { controlsHtml } from './menu';
import { playOfTheGame, rememberBest, type PlayOfTheGame } from './potg';
import { nextSpeed, stepHeadless } from './watch';
import { showSkipConfirm, skipConfirmFlow } from './skipConfirm';
import { startingFive, type StartingFive } from './startingFive';

const STEP = 1 / 60;
/** Dev aid: ?speed=4 runs the simulation four times faster. */
const SPEED = Math.max(1, Math.min(8, Number(new URLSearchParams(location.search).get('speed')) || 1));
/** Dev aid: ?intro=0 skips the starting-five intro (dev builds only). */
const INTRO = !(import.meta.env.DEV && new URLSearchParams(location.search).get('intro') === '0');

export interface PlayHandle {
  stop(): void;
}

/**
 * Online games: the driver owns the simulation clock (lockstep, see src/multiplayer/shared/lockstep.ts).
 * The screen hands it the local input every frame; it steps the game when both players' inputs are in.
 * Online games never pause, since the other player's game keeps going.
 */
export interface OnlineDriver {
  /** The team this player controls (the guest plays the away team). */
  viewTeam: TeamId;
  start(g: Game): void;
  /** Returns how many times the input was sampled (edge-triggered buttons are consumed then). */
  advance(intent: Intent, dt: number): number;
  /** A banner such as "Waiting for opponent…", or null. */
  status(): string | null;
  /** Round-trip time to the other player in ms, or null while unknown (shown as a small meter). */
  ping?(): number | null;
  /** Called every frame before tip-off (loading, then the starting-five intro), to keep the link to the other player alive. */
  idle?(): void;
  /** Hands the driver a tap to call around every live tick, so the game can be recorded for the Play of the Game. */
  record?(tap: { before(g: Game, inputs: [WireInput, WireInput]): void; after(g: Game, events: GameEvent[]): void }): void;
  /** The pause menu's quit button, when leaving means more than usual (Pack Battles: "Leave and forfeit"). */
  quitLabel?: string;
}

export function playGame(
  root: HTMLElement,
  cfg: GameConfig,
  audio: Audio,
  onFinal: (g: Game) => void,
  onQuit: () => void,
  /**
   * startingFive: play the starting-five intro on the court before tip-off (see startingFiveEnabled).
   * record: false skips the replay recorder (no Play of the Game), e.g. for the tutorial.
   * onTakeOver: a spectator took control of the home team, so the game now counts as played, even if they go back to
   * watching later (which they can do, and take over again, any number of times).
   * canWatch: an offline game the user is playing (Quick Play, franchise) that they may hand to the CPU and watch, then
   * take over again. The caller still counts it as played.
   * onFrame: read-only per-frame hook after the sim steps (the tutorial's prompt strip); dt is 0 while paused.
   */
  opts: {
    onAutoSubs?: (on: boolean) => void;
    online?: OnlineDriver;
    spectator?: boolean;
    onTakeOver?: () => void;
    canWatch?: boolean;
    startingFive?: boolean;
    record?: boolean;
    onFrame?: (g: Game, events: readonly GameEvent[], intent: Intent, dt: number) => void;
  } = {},
): PlayHandle {
  // Games that can switch between playing and watching get both sets of controls; only one side shows at a time.
  const canWatch = !!opts.canWatch && !opts.spectator && !opts.online;
  const switchable = !!opts.spectator || canWatch;
  const hideIf = (hide: boolean) => (hide ? ' hidden' : '');
  const watchLabel = opts.spectator ? 'Back to watching' : 'Watch';
  root.innerHTML = `
    <div class="game">
      <div class="stage"><canvas class="court" aria-label="Basketball court"></canvas></div>
      <button class="icon-btn pause-btn" aria-label="Pause">II</button>
      <div class="pause-menu" hidden>
        <div class="panel">
          <h2>PAUSED</h2>
          <div class="pause-actions">
            <button class="btn primary" data-a="resume">Resume</button>
            ${switchable ? `<button class="btn primary" data-a="takeover"${hideIf(canWatch)}>Take over</button><button class="btn primary" data-a="release"${hideIf(!canWatch)}>${watchLabel}</button>` : ''}
            <button class="btn" data-a="mute"></button>
            <button class="btn" data-a="announcer"></button>
            <button class="btn ghost" data-a="quit">Quit to menu</button>
          </div>
          <div class="subs-panel" hidden></div>
          ${opts.spectator ? '' : controlsHtml()}
        </div>
      </div>
      <div class="loading">Warming up…</div>
      <div class="net-status" hidden></div>
      <div class="net-ping" hidden></div>
      ${switchable ? `<div class="spec-bar"${hideIf(canWatch)}><button class="spec-btn" data-a="speed" aria-label="Playback speed">1x</button><button class="spec-btn spec-takeover" data-a="takeover" aria-label="Take over your team">Take over</button></div>` : ''}
      ${switchable ? `<button class="spec-btn spec-skip" data-a="skip" aria-label="Skip to result"${hideIf(canWatch)}>Skip<span class="spec-long"> to result</span></button>` : ''}
      ${opts.spectator ? '<button class="spec-btn watch-back" data-a="release" aria-label="Back to watching" hidden><span class="wb-long">Back to watching</span><span class="wb-short">Watch</span></button>' : ''}
      ${canWatch ? '<button class="spec-btn watch-back" data-a="release" aria-label="Watch the sim">Watch</button>' : ''}
    </div>`;
  const gameEl = root.querySelector<HTMLElement>('.game')!;
  const canvas = root.querySelector<HTMLCanvasElement>('canvas')!;
  const pauseMenu = root.querySelector<HTMLElement>('.pause-menu')!;
  const muteBtn = pauseMenu.querySelector<HTMLButtonElement>('[data-a="mute"]')!;
  const annBtn = pauseMenu.querySelector<HTMLButtonElement>('[data-a="announcer"]')!;
  const loading = root.querySelector<HTMLElement>('.loading')!;
  if (opts.online?.quitLabel) pauseMenu.querySelector<HTMLButtonElement>('[data-a="quit"]')!.textContent = opts.online.quitLabel;

  const g = new Game(cfg);
  const online = opts.online;
  const netStatus = root.querySelector<HTMLElement>('.net-status')!;
  const netPing = root.querySelector<HTMLElement>('.net-ping')!;
  let pingShown = '';
  if (online) {
    g.viewTeam = online.viewTeam;
    online.start(g);
  }
  const renderer = new Renderer(canvas);
  const hud = new Hud(gameEl, g);
  // Play of the Game: offline games are recorded so the best moment can be replayed after the final buzzer.
  let spectator = !!opts.spectator && !online;
  gameEl.classList.toggle('spectator', spectator);
  // Watched (CPU vs CPU) games are not recorded, even if the user takes over later (a replay can't rebuild the handover).
  // Online games record both players' inputs through the lockstep (the clip is offered on the results screen, not played
  // before the result goes in: the other player must not wait on a replay).
  // Watching a played game drops the recorder for the same reason (see backToWatching).
  let rec = spectator || opts.record === false ? null : new ReplayRecorder(cfg, g.seed, online?.viewTeam);
  // (Online games never drop it: they can't switch to watching.)
  if (rec && online) {
    const live = rec;
    online.record?.({ before: (gm, inputs) => live.beforeBoth(gm, inputs), after: (gm, ev) => live.after(gm, ev) });
  }
  let potg: PlayOfTheGame | null = null;
  let intro: StartingFive | null = null;
  const input = new Input();
  const touch = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
  const attachTouch = () => {
    if (!touch) return;
    input.attachTouch(gameEl);
    gameEl.classList.add('has-touch');
  };
  if (!spectator) attachTouch();

  // Arena announcer: display only (never touches the sim). His clips load in the background now that audio is unlocked.
  const announcer = new Announcer();
  const voice = sharedVoice(audio);
  voice.load(CLIPS);

  let running = true;
  let ready = false;
  let raf = 0;
  let last = performance.now();
  let acc = 0;
  let finalT = -1;
  let speed = SPEED;
  let skipping = false;
  let pend = { shoot: false, pass: false, swap: false, steal: false, special: false };

  const setMuteLabel = () => {
    muteBtn.textContent = audio.muted ? 'Sound: off' : 'Sound: on';
    annBtn.textContent = voice.on ? 'Announcer: on' : 'Announcer: off';
  };
  setMuteLabel();
  // ---- substitutions (franchise games with a bench) ----
  const subsPanel = pauseMenu.querySelector<HTMLElement>('.subs-panel')!;
  // Checked each time: taking over a watched game turns the bench on.
  const hasBench = () => !!cfg.stamina && cfg.home.human && (cfg.home.bench?.length ?? 0) > 0;
  let picked: Player | null = null;
  const renderSubs = () => {
    if (!hasBench()) return;
    subsPanel.hidden = false;
    const pendingFor = (p: Player) => g.pendingSubs.find((s) => s.out === p || s.in === p);
    const row = (p: Player) => {
      const pend = pendingFor(p);
      const note = p.hurt ? `<em>hurt · out ${p.hurt} wk, comes out at the next dead ball</em>` : pend ? `<em>${pend.out === p ? 'out' : 'in'} at next dead ball</em>` : '';
      return `<li><button class="sub-row ${picked === p ? 'sel' : ''} ${pend ? 'pend' : ''}" data-pid="${p.id}">
        <img src="${spriteUrl(p.mon.dex)}" alt="">
        <span class="nm">${esc(p.mon.name)}<small>${p.mon.pos} · ${p.mon.ovr} · STA ${p.stamina}</small>${note}</span>
        <i class="en ${p.energy < 0.5 ? 'low' : ''}" style="--v:${Math.round(p.energy * 100)}%" title="Energy ${Math.round(p.energy * 100)}%"></i>
      </button></li>`;
    };
    const auto = g.cfg.userAutoSubs !== false;
    subsPanel.innerHTML = `
      <div class="subs-head">
        <h3>Substitutions</h3>
        <button class="btn small" data-a="autosubs">${auto ? 'Auto subs: on' : 'Auto subs: off'}</button>
      </div>
      <p class="note">${picked ? `Now pick who ${g.players.includes(picked) ? 'comes in for' : 'goes out for'} ${esc(picked.mon.name)}.` : 'Tap a player on the floor, then a bench player. Subs check in at the next dead ball.'}${auto ? ' The coach also rotates for you; turn auto subs off to run it yourself.' : ''}</p>
      <div class="subs-cols">
        <div><h4>On the floor</h4><ul>${g.teamPlayers(0).sort((a, b) => a.slot - b.slot).map(row).join('')}</ul></div>
        <div><h4>Bench</h4><ul>${g.bench.filter((p) => p.team === 0).sort((a, b) => a.rotation - b.rotation).map(row).join('')}</ul></div>
      </div>`;
  };
  subsPanel.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-a="autosubs"]')) {
      g.cfg.userAutoSubs = g.cfg.userAutoSubs === false;
      rec?.autoSubs(g.cfg.userAutoSubs);
      opts.onAutoSubs?.(g.cfg.userAutoSubs);
      renderSubs();
      return;
    }
    const id = Number(t.closest<HTMLElement>('[data-pid]')?.dataset.pid);
    const p = [...g.players, ...g.bench].find((x) => x.id === id);
    if (!p) return;
    if (g.pendingSubs.some((s) => s.out === p || s.in === p)) {
      g.cancelSub(p);
      picked = null;
    } else if (!picked || picked === p) {
      picked = picked === p ? null : p;
    } else {
      const onFloor = g.players.includes(p);
      if (onFloor === g.players.includes(picked)) picked = p;
      else {
        const [out, inn] = onFloor ? [p, picked] : [picked, p];
        if (g.requestSub(out, inn)) rec?.sub(out, inn);
        picked = null;
      }
    }
    renderSubs();
  });

  const speedBtn = root.querySelector<HTMLButtonElement>('[data-a="speed"]');
  speedBtn?.addEventListener('click', () => {
    speed = nextSpeed(speed);
    speedBtn.textContent = `${speed}x`;
  });
  const skipBtn = root.querySelector<HTMLButtonElement>('.spec-skip');
  const skipFlow = skipConfirmFlow({
    isFinal: () => g.phase === 'final',
    // Only the sim is held (no pause menu); an online game keeps running.
    hold: () => { const prev = g.paused; g.paused = !online; return prev; },
    release: (prev) => { g.paused = prev; },
    show: (answer) => showSkipConfirm(root, answer),
    skip: () => {
      skipping = true;
      setPaused(false);
      loading.textContent = 'Finishing the game…';
      gameEl.appendChild(loading);
    },
  });
  skipBtn?.addEventListener('click', skipFlow.request);

  // ---- switch between playing and watching ----
  const specBar = root.querySelector<HTMLElement>('.spec-bar');
  const watchBackBtn = root.querySelector<HTMLButtonElement>('.watch-back');
  /** Swaps the HUD and pause menu between watching and playing. */
  const setSpectator = (on: boolean) => {
    spectator = on;
    speed = SPEED;
    if (speedBtn) speedBtn.textContent = '1x';
    acc = 0;
    pend = { shoot: false, pass: false, swap: false, steal: false, special: false };
    gameEl.classList.toggle('spectator', on);
    if (specBar) specBar.hidden = !on;
    if (skipBtn) skipBtn.hidden = !on;
    if (watchBackBtn) watchBackBtn.hidden = on;
    pauseMenu.querySelector<HTMLElement>('[data-a="takeover"]')!.hidden = !on;
    pauseMenu.querySelector<HTMLElement>('[data-a="release"]')!.hidden = on;
    // A focused button would otherwise take the next Enter press.
    (document.activeElement as HTMLElement | null)?.blur();
    if (on) {
      pauseMenu.querySelector('.controls')?.remove();
      picked = null;
      subsPanel.hidden = true;
      subsPanel.innerHTML = '';
      input.detachTouch();
      gameEl.classList.remove('has-touch');
      hud.hidePlayerCard();
    } else {
      subsPanel.insertAdjacentHTML('afterend', controlsHtml());
      attachTouch();
      hud.showPlayerCard();
    }
  };
  // From the pause menu the game stays paused either way. After taking over, that's time to read the controls and set subs.
  const takeOver = () => {
    if (!spectator || skipping || !g.takeControl()) return;
    setSpectator(false);
    if (menuOpen()) renderSubs();
    opts.onTakeOver?.();
  };
  const backToWatching = () => {
    if (!switchable || spectator || !g.releaseControl()) return;
    // A replay can't rebuild the handover, so a game the user watched part of has no Play of the Game.
    rec = null;
    setSpectator(true);
  };
  specBar?.querySelector('[data-a="takeover"]')?.addEventListener('click', takeOver);
  watchBackBtn?.addEventListener('click', backToWatching);

  const menuOpen = () => !pauseMenu.hidden;
  const setPaused = (p: boolean) => {
    g.paused = p && !online; // an online game keeps running behind the menu
    pauseMenu.hidden = !p;
    input.enabled = !p;
    if (p) {
      picked = null;
      renderSubs();
    }
  };
  root.querySelector('.pause-btn')!.addEventListener('click', () => setPaused(!menuOpen()));
  pauseMenu.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset.a;
    if (a === 'resume') setPaused(false);
    if (a === 'takeover') takeOver();
    if (a === 'release') backToWatching();
    if (a === 'mute') { audio.setMuted(!audio.muted); if (audio.muted) voice.stop(); setMuteLabel(); }
    if (a === 'announcer') { voice.setOn(!voice.on); setMuteLabel(); }
    if (a === 'quit') { stop(); onQuit(); }
  });
  const onKey = (e: KeyboardEvent) => {
    if (menuOpen() && (e.code === 'Escape' || e.code === 'KeyP')) setPaused(false);
  };
  window.addEventListener('keydown', onKey);
  const onVis = () => { if (document.hidden && g.phase !== 'final' && !online) setPaused(true); };
  document.addEventListener('visibilitychange', onVis);

  void preload([...cfg.home.roster, ...cfg.away.roster, ...(cfg.home.bench ?? []), ...(cfg.away.bench ?? [])]).then(() => {
    ready = true;
    loading.remove();
    audio.startCrowd();
    if (!INTRO || !running || !opts.startingFive) return;
    // Your starting five, before tip-off. Offline you can skip it; online both players watch it and tip off together.
    const mine: TeamId | null = online ? online.viewTeam : cfg.home.human !== cfg.away.human ? (cfg.home.human ? 0 : 1) : null;
    intro = startingFive(gameEl, g, { audio, voice, mine, skippable: !online });
    hud.el.hidden = true;
  });

  const frame = (now: number) => {
    if (!running) return;
    // rAF timestamps can be a hair earlier than the performance.now() taken at start; never go negative.
    const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
    last = now;
    if (potg) {
      // The replay: any button skips it; then the results.
      const { intent, pause } = input.read();
      if (pause || intent.shoot || intent.pass) potg.skip();
      if (!potg.frame(dt)) {
        stop();
        onFinal(g);
        return;
      }
      raf = requestAnimationFrame(frame);
      return;
    }
    if (intro) {
      const { intent, pause } = input.read();
      if (pause || intent.shoot || intent.pass) intro.skip();
      online?.idle?.();
      // Offline, the pause menu holds the intro too.
      if (!(menuOpen() && !online) && !intro.frame(dt)) {
        intro = null;
        hud.el.hidden = false;
      }
      renderer.draw(g, dt);
      raf = requestAnimationFrame(frame);
      return;
    }
    if (!ready) online?.idle?.();
    if (ready) {
      const read = input.read();
      const pause = read.pause;
      // Gamepads can't press the menu's buttons, so Y (or the special key) also takes over. That press goes no further.
      const taking = spectator && read.intent.special;
      if (taking) takeOver();
      // Spectators have no player: nothing they press reaches the game.
      const intent = spectator || taking ? emptyIntent() : read.intent;
      if (pause && g.phase !== 'final' && !skipping && !skipFlow.open()) setPaused(!menuOpen());
      // Edge-triggered buttons are held until one sim step consumes them.
      pend.shoot ||= intent.shoot;
      pend.pass ||= intent.pass;
      pend.swap ||= intent.swap;
      pend.steal ||= intent.steal;
      pend.special ||= intent.special;
      if (online) {
        if (online.advance({ ...intent, ...pend }, dt) > 0) pend = { shoot: false, pass: false, swap: false, steal: false, special: false };
        const st = online.status();
        netStatus.hidden = !st;
        if (st) netStatus.textContent = st;
        const ms = online.ping?.() ?? null;
        const shown = ms === null ? '' : `${Math.round(ms)} ms`;
        if (shown !== pingShown) {
          pingShown = shown;
          netPing.hidden = !shown;
          netPing.textContent = shown;
          netPing.dataset.q = ms === null ? '' : pingQuality(ms);
        }
      } else if (skipping) {
        // Skip to result: same tick function, no rendering, a slice of each frame at a time.
        const t0 = performance.now();
        while (g.phase !== 'final' && performance.now() - t0 < 12) stepHeadless(g, 120);
        if (g.phase === 'final') {
          stop();
          onFinal(g);
          return;
        }
      } else {
        acc += dt * speed;
        while (acc >= STEP) {
          const want = { ...intent, ...pend };
          g.userInput = rec ? rec.before(g, want) : want;
          const n = g.events.length;
          g.update(STEP);
          rec?.after(g, g.events.slice(n));
          pend = { shoot: false, pass: false, swap: false, steal: false, special: false };
          acc -= STEP;
        }
      }
      const events = g.events.splice(0);
      hud.handle(events);
      renderer.handle(events, g);
      const sfx = g.sfx.splice(0);
      for (const s of sfx) audio.play(s);
      // A call that lands with a horn (end of a quarter, shot clock) waits for the horn to finish.
      const hold = Voice.hornDelay(sfx);
      const line = announcer.next(events, g.time, (c) => hold + voice.length(c));
      if (line) {
        voice.load(CLIPS); // in case the first tap came after the game started
        voice.say(line.clip, hold);
      }
      opts.onFrame?.(g, events, intent, g.paused ? 0 : dt);
      const u = g.user;
      input.setContext(!!u && g.ball.owner === u, !!u && u.special >= 1);
      if (g.phase === 'final') {
        if (finalT < 0) finalT = 3;
        finalT -= dt;
        if (finalT <= 0) {
          const found = rec ? rememberBest(g, rec, audio) : null;
          if (found && !online) {
            const { best, clip } = found;
            hud.el.hidden = true;
            root.querySelector<HTMLElement>('.pause-btn')!.hidden = true;
            potg = playOfTheGame(gameEl, canvas, clip, best, g.teams[best.team].name, audio, voice);
            raf = requestAnimationFrame(frame);
            return;
          }
          stop();
          onFinal(g);
          return;
        }
      }
    }
    renderer.draw(g, g.paused ? 0 : dt);
    hud.update(g.paused ? 0 : dt);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  function stop() {
    running = false;
    intro = null;
    gameEl.querySelector('.s5')?.remove();
    cancelAnimationFrame(raf);
    input.destroy();
    audio.stopCrowd();
    voice.stop();
    window.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onVis);
  }
  return { stop };
}

/** Colour band of the ping meter: good under 180 ms, fair to 300, poor above. */
export const pingQuality = (ms: number): 'good' | 'fair' | 'poor' => (ms < 180 ? 'good' : ms <= 300 ? 'fair' : 'poor');
