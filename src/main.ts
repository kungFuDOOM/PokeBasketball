import './framed';
import './compat';
import './fonts.css';
import './style.css';
import { POKEMON, monByDex, spriteUrl, type Mon } from './data/pokemon';
import {
  LEAGUE, USER_STYLE, advance, badgesEarned, createFranchise, enterRegion, gameConfig, loadDraft, loadFranchise, loadRegionProfile, recordGame, startRookieDraft,
  saveDraft, saveFranchise, simulate, skipRookieDraft, weekGames, weekLabel, type FGame, type Franchise, type Progress,
} from './franchise/league';
import { Audio } from './game/audio';
import { sharedVoice } from './game/voice';
import { CelebrationSound } from './music/celebration';
import { MasterSound } from './music/master';
import { Music, trackFor } from './music/music';
import { musicToggle } from './ui/musicToggle';
import { DIFFICULTIES, type Difficulty } from './game/types';
import type { Game } from './game/game';
import { draftScreen, type DraftState } from './screens/draft';
import { openRegionIds, poolMons } from './franchise/regions';
import { shouldPlayMasterCutscene, shouldShowChampionship, shouldShowNewSeason } from './franchise/moments';
import { watchKing } from './kabuto/dom';
import { hubScreen } from './screens/hub';
import { championshipScreen, newSeasonScreen } from './screens/moments';
import { masterScreen } from './screens/master';
import { menuScreen, type Settings } from './screens/menu';
import { guardStaleOnMenu, takeResume } from './wallet/staleBuild';
import { withIntro } from './screens/intro';
import { playGame } from './screens/play';
import { claimUserTeam, finishedMode, resultTag, type GameMode } from './screens/watch';
import { quickPlay } from './screens/quick';
import { threePtContest } from './screens/threept';
import { resultsScreen } from './screens/results';
import { rookieScreen } from './screens/rookies';
import { rosterScreen } from './screens/roster';
import { seasonMode, sharedScreen } from './screens/season';
import { shareFromHash } from './season/share';
import { autoDraft, draftedMons, loadDrafted, renameDrafted, type TeamSource } from './season/team';
import { confirmNewDraft } from './ui/newDraft';
import { confirmFranchiseName } from './ui/teamName';
import { safeName } from './nameFilter';
import { gamesScreen } from './screens/games';
import type { TutorialStart } from './screens/tutorial';
import { isTutorialDone } from './tutorial/store';
import { ANY_MULTIPLAYER, MODE_ADS, MODE_SHIELD_STRIPE } from './config/features';
import { badgeSvg } from './ui/badges';
import { guardZoom } from './ui/noZoom';
import { abbr, esc, guardNameInputs, lettersName, shuffle } from './util';
import { initErrorReports } from './telemetry/errors';
import { notePlayedOffline, noteShared } from './raffle/notify';
import { offlineStats } from './telemetry/offlineStats';
import { installTouchGuard } from './ui/touchGuard';
import { isIntroMode, startingFiveEnabled } from './screens/intro.logic';

initErrorReports();
installTouchGuard();
// Booked billboard ads, for the courtside LED board in every game.
if (MODE_ADS) void import('./ads/board').then((b) => b.startLiveAds());

const app = document.querySelector<HTMLElement>('#app')!;
const audio = new Audio();
const music = new Music();

const settings: Settings = { difficulty: 'pro', quarterLen: 120, teamName: 'Pallet Town' };
try {
  // Only known settings with the right types are read back from storage.
  const saved = JSON.parse(localStorage.getItem('pokejam.settings') ?? '{}') as Partial<Record<keyof Settings, unknown>>;
  if (typeof saved.difficulty === 'string' && saved.difficulty in DIFFICULTIES) settings.difficulty = saved.difficulty as Difficulty;
  if (typeof saved.quarterLen === 'number' && [60, 120, 180, 300].includes(saved.quarterLen)) settings.quarterLen = saved.quarterLen;
  if (typeof saved.teamName === 'string') settings.teamName = safeName(saved.teamName.slice(0, 20), 'Pallet Town');
  if (typeof saved.autoSubs === 'boolean') settings.autoSubs = saved.autoSubs;
  if (typeof saved.autoSwitch === 'boolean') settings.autoSwitch = saved.autoSwitch;
  if (isIntroMode(saved.introMode)) settings.introMode = saved.introMode;
} catch { /* storage unavailable */ }
const save = () => {
  try {
    localStorage.setItem('pokejam.settings', JSON.stringify(settings));
  } catch { /* storage unavailable */ }
};

let franchise: Franchise | null = loadFranchise();

// A sprite <img> that fails to load (a host hiccup) gets one retry before it shows as missing.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || img.dataset.retried || !img.src.includes('/sprites/')) return;
  img.dataset.retried = '1';
  const src = img.src;
  window.setTimeout(() => { img.src = `${src}${src.includes('?') ? '&' : '?'}r=1`; }, 700);
}, true);

// Browsers only allow audio after a gesture.
guardNameInputs();
guardZoom();
// iPhone Safari only unlocks Web Audio inside certain gestures, so every kind of tap tries.
const unlock = () => {
  audio.unlock();
  music.attach(audio.context);
};
for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) window.addEventListener(ev, unlock, { passive: true });
// The very first gesture of any kind unlocks audio and starts the music. audio.unlock() creates/resumes the
// context synchronously inside the gesture, which iOS Safari requires.
const firstGesture = () => {
  for (const ev of ['pointerdown', 'touchstart', 'keydown']) document.removeEventListener(ev, firstGesture, true);
  unlock();
};
for (const ev of ['pointerdown', 'touchstart', 'keydown']) document.addEventListener(ev, firstGesture, { capture: true, passive: true });

// Background music follows the screen: each screen sets #app's class.
const musicBtn = musicToggle(music, unlock);
const syncTrack = () => {
  music.setTrack(trackFor(app.className));
  // Games keep their own sound toggle in the pause menu, and that corner belongs to the pause button.
  musicBtn.hidden = app.classList.contains('screen-game');
  // Draft boards, the franchise hub and the Advertise page have buttons in that corner, so the music button joins them
  // there (on the Advertise page it scrolls away with the page instead of floating over the plans and checkout);
  // elsewhere it floats top-right.
  const dock = app.querySelector('.draft-head .head-actions, .hub-head, .ad-top');
  if (dock) {
    if (musicBtn.parentElement !== dock) dock.appendChild(musicBtn);
  } else if (musicBtn.parentElement !== document.body) document.body.appendChild(musicBtn);
  musicBtn.classList.toggle('docked', !!dock);
};
new MutationObserver(syncTrack).observe(app, { attributes: true, attributeFilter: ['class'], childList: true });
syncTrack();


function overlay(text: string): () => void {
  const el = document.createElement('div');
  el.className = 'sim-overlay';
  el.innerHTML = `<div class="ball-spin" aria-hidden="true"></div><p>${esc(text)}</p>`;
  document.body.appendChild(el);
  return () => el.remove();
}

function draftSummary(d: DraftState): string {
  const me = d.teams.findIndex((t) => t.human);
  const n = d.taken.length;
  const mine = Array.from({ length: n }, (_, i) => i).filter((i) => {
    const round = Math.floor(i / d.order.length);
    const order = round % 2 ? [...d.order].reverse() : d.order;
    return order[i % d.order.length] === me;
  }).length;
  const rounds = d.rounds ?? 5;
  return `${d.teams[me].name} · Pick ${n + 1} of ${d.order.length * rounds} · ${mine}/${rounds} drafted`;
}

function threePt() {
  app.className = 'screen-threept';
  window.scrollTo(0, 0);
  threePtContest(app, settings, audio, { menu: () => { clearHash(); menu(); } });
}

function menu() {
  app.className = 'screen-menu';
  const f = franchise;
  const d = loadDraft();
  const dt = loadDrafted();
  menuScreen(app, settings, save, {
    saved: f ? `${f.teams[0].name} · Season ${f.season} · ${f.phase === 'done' ? 'Offseason' : weekLabel(f)} · ${f.teams[0].w}-${f.teams[0].l}` : null,
    draft: d ? draftSummary(d) : null,
    drafted: dt ? `${dt.name}${dt.record ? ` · ${dt.record.w}-${dt.record.l}` : ''}${dt.rank ? ` · #${dt.rank}` : ''}` : null,
    onContinue: hub,
    onDeleteData: () => {
      try {
        for (const k of Object.keys(localStorage)) if (k.startsWith('pokejam.')) localStorage.removeItem(k);
      } catch { /* storage unavailable: nothing was saved */ }
      franchise = null;
      Object.assign(settings, { difficulty: 'pro', quarterLen: 120, teamName: 'Pallet Town' });
      menu();
      const status = app.querySelector('.foot-status');
      if (status) status.textContent = 'All saved data on this device was deleted.';
    },
    onRoster: () => {
      app.className = 'screen-roster';
      window.scrollTo(0, 0);
      rosterScreen(app, menu);
    },
    onMultiplayer: !ANY_MULTIPLAYER ? undefined : () => {
      app.className = 'screen-menu';
      window.scrollTo(0, 0);
      void import('./multiplayer/hub').then((h) => h.multiplayerHub({ root: app, settings, audio }, menu));
    },
    onAdvertise: !MODE_ADS ? undefined : () => {
      void import('./ads/screen').then((a) => a.openAdvertise(app, menu));
    },
    onProfile: () => {
      app.className = 'screen-menu';
      window.scrollTo(0, 0);
      const local = {
        franchise: f ? `${f.teams[0].name} · Season ${f.season} · ${f.teams[0].w}-${f.teams[0].l}` : null,
        drafted: dt ? `${dt.name}${dt.record ? ` · ${dt.record.w}-${dt.record.l}` : ''}${dt.rank ? ` · #${dt.rank}` : ''}` : null,
      };
      void import('./screens/profile').then((m) => m.openProfile({ root: app, back: menu }, local));
    },
    onChallenges: () => {
      app.className = 'screen-menu';
      window.scrollTo(0, 0);
      void import('./raffle/screen').then((m) => m.openChallenges({ root: app, back: menu }));
    },
    onQuick: () => quick('draft'),
    onThreePt: () => { audio.unlock(); threePt(); },
    onTutorial: () => training(),
    onSeason: season,
    confirmSeason: () => guardNewDraft(menu),
    onResumeDraft: () => {
      const saved = loadDraft();
      if (saved) draft(saved);
    },
    onNew: (source) => {
      audio.unlock();
      const name = lettersName(settings.teamName) || 'Pallet Town';
      const teams = [
        { name, abbr: abbr(name), ...USER_STYLE, human: true },
        ...LEAGUE.map((t) => ({ ...t, human: false })),
      ];
      const mine = source === 'mine' ? loadDrafted() : null;
      // The franchise pool: Kanto, plus every region unlocked on this device.
      const regions = openRegionIds(loadRegionProfile());
      if (source === 'draft' || (source === 'mine' && !mine)) {
        saveDraft(null);
        return draft({ teams, order: shuffle(teams.map((_, i) => i)), taken: [], rounds: 10, regions });
      }
      // My Drafted Team or Random: no draft screen. The CPU teams fill their rosters from what's left.
      const { rosters, leftovers } = autoDraft(teams, 10, mine ? draftedMons(mine) : undefined, poolMons(regions));
      void startFranchise(teams, rosters, leftovers, { fromDrafted: !!mine, onCancel: menu });
    },
  });
  // A tab left open (or a home-screen app resumed) across a deploy would start every mode with the old bundle: reload here.
  guardStaleOnMenu(() => app.className === 'screen-menu' && !!app.querySelector('[data-go="season"]'));
}

function quick(source: TeamSource) {
  audio.unlock();
  app.className = 'screen-quick';
  quickPlay(app, settings, audio, { menu, saved: save, overlay }, source);
}

/** Offline training drills (lazy-loaded: most players never open them). */
function tutorial(start: TutorialStart = 'all') {
  audio.unlock();
  void import('./screens/tutorial').then((t) =>
    t.tutorialScreen(app, settings, audio, { menu, quick: () => quick('draft'), training }, start));
}

/** The Training menu (the drills + Run all). First-time players skip it and go straight into Run all. */
function training() {
  if (!isTutorialDone()) return tutorial('all');
  void import('./screens/training').then((t) =>
    t.trainingScreen(app, { drill: (id) => tutorial(id), runAll: () => tutorial('all'), back: menu }));
}

/** Franchise with My Drafted Team (its name and colors); `onCancel` runs if the name confirm is cancelled. */
function franchiseWithDrafted(onCancel: () => void) {
  const mine = loadDrafted();
  const name = mine?.name ?? (lettersName(settings.teamName) || 'Pallet Town');
  const teams = [
    { name, abbr: abbr(name), ...USER_STYLE, ...(mine ? mine.colors : {}), human: true },
    ...LEAGUE.map((t) => ({ ...t, human: false })),
  ];
  const { rosters, leftovers } = autoDraft(teams, 10, mine ? draftedMons(mine) : undefined, poolMons(openRegionIds(loadRegionProfile())));
  void startFranchise(teams, rosters, leftovers, { fromDrafted: !!mine, onCancel });
}

/**
 * Before a new Season Draft while a team is saved: "Start a new draft? This will replace your saved team."
 * Resolves to what to run next, or null for Keep my team (stay put, nothing changes). No saved team, no dialog.
 * `onFranchiseCancel` is where a cancelled franchise name confirm lands after leaving the current screen.
 */
async function guardNewDraft(onFranchiseCancel: () => void): Promise<(() => void) | null> {
  const choice = await confirmNewDraft();
  if (choice === 'new') return season;
  if (choice === 'quick') return () => quick('mine');
  if (choice === 'franchise') return () => franchiseWithDrafted(onFranchiseCancel);
  return null;
}

function season() {
  audio.unlock();
  seasonMode(app, settings, audio, {
    menu,
    useTeam: (mode) => {
      if (mode === 'quick') return quick('mine');
      // Cancel leaves you on the results screen with nothing changed.
      franchiseWithDrafted(() => {});
    },
  });
}

function draft(state: DraftState) {
  app.className = 'screen-draft';
  window.scrollTo(0, 0);
  draftScreen(app, state, audio, (rosters, leftovers) => {
    // Cancel keeps the finished draft saved (Continue draft on the menu brings it back) and starts nothing.
    void startFranchise(state.teams, rosters, leftovers, { fromDrafted: false, onCancel: menu });
  }, menu, saveDraft, { pool: poolMons(state.regions) });
}

/**
 * Every new franchise starts here: "Are you sure you want this name?" (editable, and with the replace-save
 * warning when there is one), then the league is created. Cancel changes nothing.
 */
async function startFranchise(
  teams: DraftState['teams'], rosters: Parameters<typeof createFranchise>[1], leftovers: Parameters<typeof createFranchise>[2],
  opts: { fromDrafted: boolean; onCancel: () => void },
) {
  const me = teams.findIndex((t) => t.human);
  const picked = await confirmFranchiseName({ name: teams[me].name, replacing: !!franchise });
  if (!picked) return opts.onCancel();
  const { name } = picked;
  teams[me].name = name;
  teams[me].abbr = picked.abbr;
  settings.teamName = name;
  save();
  if (opts.fromDrafted) renameDrafted(name);
  // Pokémon held back from the draft pool (locked regions) still join free agency, for when their region unlocks.
  const used = new Set([...rosters.flat(), ...leftovers].map((m) => m.dex));
  franchise = createFranchise(teams, rosters, [...leftovers, ...POKEMON.filter((m) => !used.has(m.dex))]);
  const unlocked = loadRegionProfile();
  if (unlocked.length) franchise.unlockedRegions = unlocked;
  saveFranchise(franchise);
  saveDraft(null);
  hub();
}

let stopKing = () => {};

function hub() {
  const f = franchise;
  if (!f) return menu();
  app.className = 'screen-hub';
  window.scrollTo(0, 0);
  // Once per season: the title cutscene after the final, then the preview when the new season starts.
  if (shouldShowChampionship(f)) {
    championshipScreen(f, () => {
      f.titleShown = f.season;
      saveFranchise(f);
      hub();
    }, new CelebrationSound({ audio, music, voice: sharedVoice(audio) }, f.teams[f.champion!].name));
  } else if (shouldPlayMasterCutscene(f)) {
    // The user won the title with all eight gym badges: the PokeJam Master scene, once, then it is theirs for good.
    masterScreen(f, () => {
      f.pokejamMaster = f.season;
      saveFranchise(f);
      hub();
    }, new MasterSound({ audio, music, voice: sharedVoice(audio) }, f.teams[0].name));
  } else if (shouldShowNewSeason(f)) {
    newSeasonScreen(f, () => {
      f.introShown = f.season;
      saveFranchise(f);
      hub();
    });
  }
  // A saved King Kabuto keeps his crown and gold tag on the franchise screens only (never in drafts or Quick Play).
  stopKing();
  if (Object.values(f.players).some((p) => p.king === true)) {
    stopKing = watchKing(app, () => franchise === f && /\bscreen-(hub|results)\b/.test(app.className));
  }
  hubScreen(app, f, settings, {
    play: (g) => playUserGame(f, g),
    simMine: (g) => void simUserGame(f, g),
    watchMine: (g) => watchUserGame(f, g),
    simWeek: () => void finishWeek(f).then(hub),
    games: () => {
      app.className = 'screen-results';
      gamesScreen(app, f, hub);
    },
    rookies: () => {
      startRookieDraft(f);
      saveFranchise(f);
      app.className = 'screen-draft';
      window.scrollTo(0, 0);
      rookieScreen(app, f, audio, { done: hub, menu, saved: () => saveFranchise(f) });
    },
    nextSeason: () => {
      skipRookieDraft(f);
      saveFranchise(f);
      hub();
    },
    menu,
    enterRegion: (id) => {
      if (!enterRegion(f, id)) return;
      saveFranchise(f);
      hub();
    },
    saved: () => {
      save();
      saveFranchise(f);
    },
  });
}

/** Sims every game still open this week, then moves the league forward. */
/** Sims every game still open this week. */
async function simRestOfWeek(f: Franchise) {
  const open = weekGames(f).filter((g) => !g.score);
  if (!open.length) return;
  const done = overlay('Simulating around the league…');
  for (const g of open) {
    const { cfg, sides, uidOf } = gameConfig(f, g, false, settings.quarterLen, settings.difficulty);
    recordGame(f, g, await simulate(cfg), sides, uidOf);
  }
  saveFranchise(f);
  done();
}

/** Sims every game still open this week, then moves the league forward. */
async function finishWeek(f: Franchise) {
  await simRestOfWeek(f);
  const wasDone = f.phase === 'done';
  advance(f);
  saveFranchise(f);
  if (!wasDone && f.phase === 'done') offlineStats().season('franchise', f.season, playoffRound(f));
}

/** How far the user's team (team 0) went this season: 0 missed the playoffs, 1 semifinal, 2 lost the final, 3 champion. */
function playoffRound(f: Franchise): number {
  if (f.champion === 0) return 3;
  const mine = f.games.filter((g) => g.round && (g.home === 0 || g.away === 0));
  return mine.some((g) => g.round === 'final') ? 2 : mine.length ? 1 : 0;
}

function playUserGame(f: Franchise, g: FGame) {
  app.className = 'screen-game';
  audio.unlock();
  const { cfg, sides, uidOf } = gameConfig(f, g, true, settings.quarterLen, settings.difficulty, settings.autoSubs !== false);
  cfg.autoSwitch = settings.autoSwitch !== false;
  const stat = offlineStats().start('franchise');
  withIntro(app, cfg, 'franchise', settings, () => playGame(app, cfg, audio, (game) => {
    stat.finish('played');
    notePlayedOffline('franchise', 'played');
    // They may have left the CPU to finish it; it's still their game (results headline, Share).
    claimUserTeam(game);
    void afterUserGame(f, g, game, sides, uidOf, 'played');
  }, hub, {
    canWatch: true,
    startingFive: startingFiveEnabled(settings.introMode ?? 'full', 'franchise', false, false),
    onAutoSubs: (on) => {
      settings.autoSubs = on;
      save();
    },
  }));
}

async function simUserGame(f: Franchise, g: FGame) {
  const { cfg, sides, uidOf } = gameConfig(f, g, false, settings.quarterLen, settings.difficulty);
  const done = overlay('Simulating your game…');
  const stat = offlineStats().start('franchise');
  const game = await simulate(cfg);
  stat.finish('simmed');
  done();
  void afterUserGame(f, g, game, sides, uidOf, 'simmed');
}

/**
 * Same CPU-vs-CPU game as Sim, but shown on the court (spectator mode: speed and skip in the HUD). The user can
 * take over at any time, and from then on it's a played game.
 */
function watchUserGame(f: Franchise, g: FGame) {
  app.className = 'screen-game';
  audio.unlock();
  // The sub and switch settings only matter if the user takes over.
  const { cfg, sides, uidOf } = gameConfig(f, g, false, settings.quarterLen, settings.difficulty, settings.autoSubs !== false);
  cfg.autoSwitch = settings.autoSwitch !== false;
  const stat = offlineStats().start('franchise');
  let tookOver = false;
  withIntro(app, cfg, 'franchise', settings, () => playGame(app, cfg, audio, (game) => {
    const mode = finishedMode('watched', tookOver);
    stat.finish(mode);
    notePlayedOffline('franchise', mode);
    // They may have handed control back before the buzzer; it's still their game (results headline, Share).
    if (tookOver) claimUserTeam(game);
    void afterUserGame(f, g, game, sides, uidOf, mode);
  }, hub, {
    spectator: true,
    onTakeOver: () => { tookOver = true; },
    onAutoSubs: (on) => {
      settings.autoSubs = on;
      save();
    },
    startingFive: startingFiveEnabled(settings.introMode ?? 'full', 'franchise', false, false),
  }));
}

function progressHtml(f: Franchise, progress: Progress[]): string {
  const mine = progress.filter((p) => p.team === 0);
  if (!mine.length) return '';
  const evos = mine.filter((p) => p.evolvedTo).map((p) => {
    const to = monByDex(p.evolvedTo!).name.toUpperCase();
    const from = p.name.toUpperCase();
    return `
      <div class="evo">
        <div class="evo-anim"><img class="from" src="${spriteUrl(p.evolvedFrom!)}" alt="${esc(p.name)}"><img class="to" src="${spriteUrl(p.evolvedTo!)}" alt="${esc(to)}"></div>
        <p class="evo-1">What? ${esc(from)} is evolving!</p>
        <p class="evo-2">Congratulations! Your ${esc(from)} evolved into ${esc(to)}!</p>
      </div>`;
  }).join('');
  const levels = mine.map((p) => {
    const dex = p.evolvedTo ?? f.players[p.uid].dex;
    return `<li><img src="${spriteUrl(dex)}" alt=""><span><b>${esc(p.name)}</b> grew to Lv ${p.level}</span><small>${esc(p.gains.join(', ') || 'Ratings maxed')}</small></li>`;
  }).join('');
  return `<section class="progress"><h3>Level ups</h3>${evos}<ul class="levels">${levels}</ul></section>`;
}

/** Pokémon-style announcement for a badge (or the Elite Four emblem) won in this game. */
function badgeHtml(f: Franchise, teamId: number): string {
  const t = f.teams[teamId];
  const leader = (t.leader ?? t.name).toUpperCase();
  const line = t.elite
    ? `You defeated ${leader}!`
    : `You beat GYM LEADER ${leader} and earned the ${t.badge!.toUpperCase()} BADGE!`;
  return `
    <section class="badge-won" style="--tc:${t.color}">
      ${badgeSvg(t.elite ? 'Elite' : t.badge!, true, 96)}
      <p>${esc(line)}</p>
    </section>`;
}

async function afterUserGame(f: Franchise, g: FGame, game: Game, sides: [number, number], uidOf: Map<Mon, string>, mode: GameMode) {
  const before = badgesEarned(f);
  const progress = recordGame(f, g, game, sides, uidOf);
  const newBadge = [...badgesEarned(f)].find((id) => !before.has(id));
  saveFranchise(f);
  // Finish the rest of the week now, so every result and box score is there to browse from this screen.
  await simRestOfWeek(f);
  const won = game.score[0] > game.score[1];
  const label = g.round === 'final' ? 'The Final' : g.round === 'semi' ? 'Semifinal' : weekLabel(f);
  const show = () => {
    app.className = 'screen-results';
    window.scrollTo(0, 0);
    resultsScreen(app, game, {
      tag: resultTag(label, mode),
      headline: won ? (g.round === 'final' ? 'Champions!' : 'You win!') : `${f.teams[sides[1]].name} win`,
      extraHtml: (newBadge !== undefined ? badgeHtml(f, newBadge) : '') + progressHtml(f, progress),
      onShare: noteShared,
      buttons: [
        { id: 'continue', label: 'Continue', kind: 'primary' },
        { id: 'games', label: `All ${g.round ? 'playoff' : 'week'} games` },
      ],
      onAction: (a) => {
        if (a === 'games') gamesScreen(app, f, show, 'Back to your game', g.week);
        else void finishWeek(f).then(hub);
      },
    });
  };
  show();
}

// A share link (#s=...) opens the shared team's card first.
const shared = shareFromHash(location.hash);
// Reloaded onto a new build from a menu that asked to come back (the 3-Point Contest picker).
const resume = takeResume();
const clearHash = () => history.replaceState(null, '', location.pathname + location.search);
const devFinal = import.meta.env.DEV ? await import('./screens/devResults').then((m) => m.devResultsKind()) : null;
const devRanked = import.meta.env.DEV ? await import('./multiplayer/ranked/devDemo').then((m) => m.devRankedScreen()) : null;
// Back from a Discord sign-in started on the Ranked screen: reopen Ranked instead of the title.
const returnTo = ANY_MULTIPLAYER ? (() => {
  try {
    const v = localStorage.getItem('pokejam.signin.return');
    if (v) localStorage.removeItem('pokejam.signin.return');
    return v === 'ranked' || v === 'profile' ? v : null;
  } catch { return null; }
})() : null;
// Back from Stripe Checkout (?shop=success / ?shop=cancel): reopen Ranked, which opens the shop on the result.
const backFromShop = MODE_SHIELD_STRIPE && /[?&]shop=(success|cancel)\b/.test(location.search);
const backToRanked = returnTo === 'ranked' || backFromShop;
// Dev only: ?introshot=offline|online renders a frozen intro for screenshots (scripts/screenshot-intro.mjs).
const introShot = import.meta.env.DEV ? new URLSearchParams(location.search).get('introshot') : null;
if (introShot === 'offline' || introShot === 'online') {
  const [{ showIntro }, { IntroVotes }, { randomFive }] = await Promise.all([
    import('./screens/intro'),
    import('./screens/intro.logic'),
    import('./multiplayer/shared/roster'),
  ]);
  let seed = 7;
  const rng = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const team = (name: string, color: string, color2: string, human: boolean) =>
    ({ name, abbr: abbr(name), color, color2, roster: randomFive(rng), human });
  const votes = new IntroVotes();
  votes.vote('theirs', true);
  showIntro(app, {
    home: team('Cerulean Surf', '#2f6fd6', '#f5c542', true),
    away: team('Lavender Haunts', '#7a3fb0', '#e9e1f5', false),
    homeLabel: introShot === 'online' ? 'Gold II' : undefined,
    awayLabel: introShot === 'online' ? 'Silver I' : undefined,
    online: introShot === 'online' ? { votes, onVote: () => {} } : undefined,
    lengthMs: 1e9,
    instantSkip: false,
    mySide: 0,
  });
} else if (devRanked) {
  void import('./multiplayer/ranked/devDemo').then((m) => m.devRanked(app, devRanked));
} else if (backToRanked) {
  app.className = 'screen-menu';
  void import('./multiplayer/hub').then((h) => h.multiplayerHub({ root: app, settings, audio }, menu, 'ranked'));
} else if (returnTo === 'profile') {
  // Back from a Discord sign-in started on the profile: reopen the profile.
  menu();
  app.querySelector<HTMLButtonElement>('[data-go="profile"]')?.click();
} else if (import.meta.env.DEV && new URLSearchParams(location.search).get('tutorial') === '1') {
  // Dev only: ?tutorial=1 jumps straight into the tutorial practice game.
  tutorial();
} else if (devFinal) {
  void import('./screens/devResults').then((m) => m.devResults(app, devFinal));
} else if (shared) {
  sharedScreen(app, shared, {
    menu: () => { clearHash(); menu(); },
    draftOwn: async () => {
      const go = await guardNewDraft(() => {});
      if (go) { clearHash(); go(); }
    },
  });
} else if (resume === 'threept') threePt();
else menu();
// A link straight to the Advertise page: pokejam.xyz/#advertise.
const advertise = () => { if (MODE_ADS && location.hash === '#advertise') void import('./ads/screen').then((a) => a.openAdvertise(app, menu)); };
advertise();
window.addEventListener('hashchange', advertise);

// A link straight to the 3-Point Contest: pokejam.xyz/#3pt.
const threePtLink = () => { if (location.hash === '#3pt') threePt(); };
threePtLink();
window.addEventListener('hashchange', threePtLink);

// Back from the Phantom app, or reloaded while a Phantom sign-in is in progress in this tab.
if (ANY_MULTIPLAYER) {
  const phantomCb = (window as unknown as { __phantomCb?: string }).__phantomCb;
  const phantomPending = (() => {
    try {
      // sessionStorage: an in-tab sign-in. localStorage: a home-screen app waiting for Safari, or Safari between its two Phantom trips.
      return !!(sessionStorage.getItem('pokejam.phantom.pending') || localStorage.getItem('pokejam.phantom.handoff') || localStorage.getItem('pokejam.phantom.landing')
        || sessionStorage.getItem('pokejam.phantom.pay') || localStorage.getItem('pokejam.phantom.pay'));
    } catch { return false; }
  })();
  if (phantomCb || phantomPending) void import('./wallet/phantomSheet').then((m) => m.resumePhantom(phantomCb));
  const discordCb = (window as unknown as { __discordCb?: string }).__discordCb;
  const linkCb = (window as unknown as { __linkCb?: string }).__linkCb;
  const discordPending = (() => {
    try { return !!(localStorage.getItem('pokejam.discord.handoff') || localStorage.getItem('pokejam.discord.landing')); } catch { return false; }
  })();
  const linkPending = (() => {
    try { return !!(localStorage.getItem('pokejam.link.handoff') || localStorage.getItem('pokejam.link.pending') || localStorage.getItem('pokejam.link.landing')); } catch { return false; }
  })();
  if (discordCb || discordPending) void import('./wallet/discordSheet').then((m) => m.resumeDiscord(discordCb));
  if (linkCb || linkPending) void import('./wallet/linkSheet').then((m) => m.resumeLink(linkCb));
}
