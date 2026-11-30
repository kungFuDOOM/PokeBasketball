import { POKEMON, spriteUrl } from '../data/pokemon';
import { DIFFICULTIES, type Difficulty } from '../game/types';
import type { TeamSource } from '../season/team';
import { isNameBlocked } from '../nameFilter';
import { isTutorialDone } from '../tutorial/store';
import { esc, lettersName, showNameError } from '../util';
import { logAdClick } from '../ads/clicks';
import { adOpenUrl, liveAdsNow, onLiveAdsChange } from '../data/ads';
import { weeklyChallengesTickerHtml } from '../raffle/challengesView';
import { TICKER_TIP_RATIO, tickerRotation, type TickerSlot } from './tickerRotation';
import { prefersStatic, startAttract, type Attract, type AttractState } from './attract';
import { isIntroMode, type IntroMode } from './intro.logic';

export interface Settings {
  difficulty: Difficulty;
  quarterLen: number;
  teamName: string;
  /** Franchise: let the coach rotate your team (default) or sub yourself. */
  autoSubs?: boolean;
  /** On defense, jump to the defender on the ball after every catch (default) or only switch yourself. */
  autoSwitch?: boolean;
  /** Lineups screen before each game: full (default), quick, or off (Ranked/Social always show it). */
  introMode?: IntroMode;
}

export function controlsHtml(): string {
  return `
    <div class="controls">
      <h3>Controls</h3>
      <table>
        <tr><th>Move</th><td><kbd>WASD</kbd> or arrow keys</td></tr>
        <tr><th>Shoot / Block</th><td><kbd>J</kbd> or <kbd>Space</kbd>. Hold, then release when the meter hits green</td></tr>
        <tr><th>Dunk</th><td>Hold <kbd>Shift</kbd> and shoot near the rim</td></tr>
        <tr><th>Pass / Switch</th><td><kbd>K</kbd>. Add <kbd>Shift</kbd> to throw an alley-oop to a teammate near the rim</td></tr>
        <tr><th>Steal</th><td><kbd>L</kbd>. Add <kbd>Shift</kbd> to shove the ball handler (type matchups apply, 3s cooldown)</td></tr>
        <tr><th>Turbo</th><td><kbd>Shift</kbd></td></tr>
        <tr><th>Special move</th><td><kbd>I</kbd> or <kbd>E</kbd> when the special bar is full</td></tr>
        <tr><th>Pause</th><td><kbd>P</kbd> or <kbd>Esc</kbd></td></tr>
      </table>
      <p class="note">Gamepad: <span class="xbtn xx">X</span> shoot, <span class="xbtn xa">A</span> pass, <span class="xbtn xb">B</span> steal, <span class="xbtn xy">Y</span> special, any bumper or trigger for turbo. On phones, use the on-screen stick and buttons.</p>
    </div>`;
}

/** Difficulty and quarter-length pickers, shown on the matchup screen after the draft. */
export function settingsHtml(settings: Settings, opts: { subs?: boolean } = {}): string {
  return `
    <div class="game-settings">
      <div class="field">Difficulty
        <div class="seg" id="difficulty">
          ${(Object.keys(DIFFICULTIES) as Difficulty[]).map((d) =>
            `<button data-v="${d}" class="${d === settings.difficulty ? 'on' : ''}">${DIFFICULTIES[d].label}</button>`).join('')}
        </div>
      </div>
      <div class="field">Quarter length
        <div class="seg" id="qlen">
          ${[60, 120, 180, 300].map((s) =>
            `<button data-v="${s}" class="${s === settings.quarterLen ? 'on' : ''}">${s / 60} min</button>`).join('')}
        </div>
      </div>
      <div class="field">Defense switching
        <div class="seg" id="dswitch">
          <button data-v="auto" class="${settings.autoSwitch !== false ? 'on' : ''}">Auto</button>
          <button data-v="manual" class="${settings.autoSwitch === false ? 'on' : ''}">Manual</button>
        </div>
      </div>
      <div class="field">Pre-game intro
        <div class="seg" id="intro">
          ${([['full', 'Full'], ['quick', 'Quick'], ['off', 'Off']] as const).map(([v, label]) =>
            `<button data-v="${v}" class="${v === (settings.introMode ?? 'full') ? 'on' : ''}">${label}</button>`).join('')}
        </div>
      </div>
      ${opts.subs ? `
      <div class="field">Substitutions
        <div class="seg" id="subs">
          <button data-v="auto" class="${settings.autoSubs !== false ? 'on' : ''}">Auto</button>
          <button data-v="manual" class="${settings.autoSubs === false ? 'on' : ''}">Manual</button>
        </div>
      </div>` : ''}
    </div>`;
}

export function bindSettings(root: HTMLElement, settings: Settings, onChange: () => void) {
  const seg = (id: string, apply: (v: string) => void) => {
    const el = root.querySelector<HTMLElement>(id);
    if (!el) return;
    el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (!b) return;
      el.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      apply(b.dataset.v!);
      onChange();
    });
  };
  seg('#difficulty', (v) => (settings.difficulty = v as Difficulty));
  seg('#qlen', (v) => (settings.quarterLen = Number(v)));
  seg('#subs', (v) => (settings.autoSubs = v === 'auto'));
  seg('#dswitch', (v) => (settings.autoSwitch = v === 'auto'));
  seg('#intro', (v) => { if (isIntroMode(v)) settings.introMode = v; });
}

export interface TitleOptions {
  /** One-line summary of the saved franchise, or null when there is none. */
  saved: string | null;
  /** One-line summary of a league draft in progress, or null. */
  draft: string | null;
  /** One-line summary of the saved "My Drafted Team", or null when there is none. */
  drafted: string | null;
  onContinue: () => void;
  onResumeDraft: () => void;
  /** Erases every save and setting this game keeps in the browser. */
  onDeleteData: () => void;
  /** Starts a franchise with the chosen team source. */
  onNew: (source: TeamSource) => void;
  onQuick: () => void;
  /** 3-Point Contest side mode. */
  onThreePt: () => void;
  /** Training: the drill menu (first-time players go straight into Run all). */
  onTutorial: () => void;
  onSeason: () => void;
  /** Before a Season Draft: resolves to what to run after leaving the menu, or null to stay put. */
  confirmSeason?: () => Promise<(() => void) | null>;
  onRoster: () => void;
  /** Only set when at least one multiplayer mode is enabled at build time. */
  onMultiplayer?: () => void;
  /** Only set when billboard ads are enabled at build time. */
  onAdvertise?: () => void;
  /** Opens the player profile. */
  onProfile?: () => void;
  /**
   * A real account is signed in (not a guest). Omitted: read the stored session.
   * Guests and a missing session count as signed out.
   */
  signedIn?: boolean;
  /** Weekly challenges and the card raffle. */
  onChallenges?: () => void;
}

const TIPS = [
  'Hold shoot, release on green: a perfect release never misses',
  'Shift + shoot near the rim to dunk',
  'Cover all five positions in your starting five for a +2 lineup bonus',
  'Type matchups apply when you shove: Fighting beats Rock, Water beats Fire',
  'Fill the special bar, then hit I or E for your Pokémon\'s signature move',
  'Draft a backup at every position: starters tire and the bench steps in',
];
const TEASERS = [
  '<b>NEW</b> Season Draft: draft ten, sim a full season, share your team',
  'Franchise: 9-week seasons, badges, level-ups and evolutions',
  'Quick Play: draft five, pick a gym leader, tip off',
];
// Sponsor slots for the ticker: the $PJAM ad leads the run; swap OPEN_AD for a real sponsor, it repeats every couple of items.
const PJAM_AD = '<a href="https://pump.fun/coin/GQe9QiBBV4G6bRUCxx2JgKrzT7G7RD17FJquBWgVpump" target="_blank" rel="noopener noreferrer">$PJAM, the official PokeJam token</a>';
const CA = 'GQe9QiBBV4G6bRUCxx2JgKrzT7G7RD17FJquBWgVpump';
const OPEN_AD = 'Your ad here';
// The loop took 80s for the original 11 items; keep that pace per item as the run grows.
const TICKER_SECONDS_PER_ITEM = 80 / 11;

/** The weekly-challenges promo. A button when the panel can open; the duplicate run is not a second tab stop. */
function challengesTickerItem(clickable: boolean, text: string, tabIndex: number | null): string {
  if (!clickable) return `<span class="tk-item tk-challenges">${text}</span>`;
  const tab = tabIndex === -1 ? ' tabindex="-1"' : '';
  return `<button type="button" class="tk-item tk-challenges" data-go="ticker-challenges"${tab}>${text}</button>`;
}

/** Bottom ticker: live score, tips, mode teasers, and one weekly-challenges line. A static single line when motion is off. */
export function tickerHtml(isStatic: boolean, clickable = false): string {
  const promo = (tab: number | null, text: string) => challengesTickerItem(clickable, text, tab);
  if (isStatic) {
    return `<div class="ticker static" aria-label="Game modes and weekly challenges"><div class="tk-clip"><span class="tk-item">Season Draft</span>${promo(null, 'Weekly Challenges')}<span class="tk-item">Franchise</span><span class="tk-item">Quick Play</span></div></div>`;
  }
  const item = (cls: string, html: string) => `<span class="tk-item ${cls}">${html}</span>`;
  const ad = (html: string) => item('tk-ad', `<b class="tk-tag">AD</b>${html}`);
  const tip = (text: string) => item('', `<b class="tk-tag">TIP</b>${text}`);
  const live = item('tk-live-item', '<b class="tk-tag">LIVE</b><span class="tk-live">warming up…</span>');
  const content = (tab: number | null) => {
    const lines = [promo(tab, weeklyChallengesTickerHtml()), live];
    TIPS.forEach((text, i) => {
      lines.push(tip(text));
      if (i < TEASERS.length) lines.push(item('', TEASERS[i]));
    });
    return lines;
  };
  // $PJAM first, then an open ad slot after every two content items, when nothing is booked.
  // Paid ads lead. While any are booked they share the ad blocks with $PJAM and the open slot, so one ad is not repeated.
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const paid = liveAdsNow().map((a) => {
    const href = adOpenUrl(a.text, a.url); // final destination: the link plus the UTMs
    const text = esc(a.text);
    return href ? `<a class="tk-link"${a.id ? ` data-ad-id="${esc(a.id)}"` : ''} href="${esc(href)}" target="_blank" rel="noopener noreferrer nofollow sponsored">${text}</a>` : text;
  });
  const slotItem = (slot: TickerSlot): string => {
    switch (slot.kind) {
      case 'ad':
        return ad(slot.text);
      case 'tip':
        return tip(slot.text);
      default: {
        const unexpected: never = slot;
        throw new Error(`Unexpected ticker slot: ${JSON.stringify(unexpected)}`);
      }
    }
  };
  const runOf = (tab: number | null) => {
    // No paid ads: today's tips, teasers, live line and house slots, so the ticker stays full.
    if (paid.length === 0) {
      const items = [ad(PJAM_AD)];
      content(tab).forEach((c, i) => {
        items.push(c);
        if (i % 2 === 1) items.push(ad(OPEN_AD));
      });
      return items;
    }
    // House lines sit in the five-ad blocks with the paid ads. The tail keeps challenges, the live score and teasers.
    const items = tickerRotation(paid, TIPS, TICKER_TIP_RATIO, [PJAM_AD, OPEN_AD]).map(slotItem);
    const rest = [promo(tab, weeklyChallengesTickerHtml()), live, ...TEASERS.map((t) => item('', t))];
    for (const c of rest) items.push(c);
    return items;
  };
  const items = runOf(null);
  const run = items.join('');
  const hidden = runOf(-1).join('');
  const seconds = Math.round(items.length * TICKER_SECONDS_PER_ITEM);
  // Two copies, so the loop has no seam; the second is hidden from screen readers.
  return `<div class="ticker" role="marquee" aria-label="Live score, tips, weekly challenges and game modes"><div class="tk-clip"><div class="tk-track" style="animation-duration:${seconds}s"><div class="tk-run">${run}</div><div class="tk-run" aria-hidden="true">${hidden}</div></div></div></div>`;
}

const AUTH_KEY = 'pokejam.auth';

/** The stored Supabase session, or null. No network: the menu only reads what is already on this device. */
function readStoredSession(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(AUTH_KEY);
  } catch {
    return null;
  }
}

/**
 * Whether the stored session is a real account. A guest (anonymous) session and anything unreadable count as signed out.
 * `raw` is the `pokejam.auth` value; omitted, it is read from storage.
 */
export function menuSignedIn(raw: string | null | undefined = readStoredSession()): boolean {
  if (!raw) return false;
  try {
    const user = (JSON.parse(raw) as { user?: { is_anonymous?: boolean } | null }).user;
    return !!user && user.is_anonymous !== true;
  } catch {
    return false;
  }
}

/** Profile entry on the title menu. Signed out, it is the way to create a profile. */
export function profileButtonHtml(signedIn: boolean): string {
  if (signedIn) {
    return `<button class="btn ghost profile-btn" data-go="profile" aria-label="Your profile and stats">Profile</button>`;
  }
  return `<button class="btn ghost profile-btn" data-go="profile" aria-label="Sign in. Use your wallet or Discord to create a profile">Sign in<small>Use your wallet or Discord to create a profile</small></button>`;
}

/** Title screen: a silent CPU game behind the menu, Season Draft as the big call to action, then the other modes. */
export function menuScreen(root: HTMLElement, settings: Settings, onChange: () => void, opts: TitleOptions) {
  const signedIn = opts.signedIn ?? menuSignedIn();
  const isStatic = prefersStatic();
  const parade = [...POKEMON].sort(() => Math.random() - 0.5).slice(0, 14);
  let attract: Attract | null = null;
  let offAds: (() => void) | null = null;
  const destroy = () => {
    offAds?.();
    offAds = null;
    attract?.stop();
    attract = null;
  };
  /** Every way out of the menu shuts the attract game down first. */
  const leave = <A extends unknown[]>(fn: (...a: A) => void) => (...a: A) => {
    // A blocked team name stops every way out of the menu until it is changed (its error is already showing).
    const typed = root.querySelector<HTMLInputElement>('#team-name');
    if (typed && isNameBlocked(lettersName(typed.value))) { showNameError(typed); typed.focus(); return; }
    destroy();
    fn(...a);
  };
  let source: TeamSource = 'draft';

  root.innerHTML = `
    <div class="menu">
      <div class="attract" aria-hidden="true">
        ${isStatic
          ? `<div class="attract-static"><div class="parade">${parade.map((m, i) => `<img src="${spriteUrl(m.dex)}" alt="" style="--i:${i}">`).join('')}</div></div>`
          : '<canvas class="attract-canvas"></canvas>'}
        <div class="attract-dim"></div>
      </div>
      <a class="x-link pf-link" href="https://pump.fun/coin/GQe9QiBBV4G6bRUCxx2JgKrzT7G7RD17FJquBWgVpump" target="_blank" rel="noopener noreferrer" aria-label="PJAM on pump.fun" title="PJAM on pump.fun"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><g transform="rotate(45 12 12)" stroke="#0a0d1f" stroke-width="1.6" stroke-linejoin="round"><path fill="#fff" d="M7 12V6.5a5 5 0 0 1 10 0V12z"/><path fill="#86EFAC" d="M7 12v5.5a5 5 0 0 0 10 0V12z"/></g></svg></a>
      <a class="x-link tg-link" href="https://t.me/PokeJamSol" target="_blank" rel="noopener noreferrer" aria-label="PokeJam on Telegram" title="PokeJam on Telegram"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path fill="currentColor" d="M21.94 3.4a1 1 0 0 0-1.02-.17L2.7 10.26a1 1 0 0 0 .08 1.88l4.6 1.45 1.78 5.64a1 1 0 0 0 1.62.45l2.57-2.3 4.6 3.4a1 1 0 0 0 1.57-.6l3.2-16.1a1 1 0 0 0-.38-.98zM9.8 13.9l7.9-5.9-6.3 6.7-.3 2.9z"/></svg></a>
      <a class="x-link" href="https://x.com/pokejamsol" target="_blank" rel="noopener noreferrer" aria-label="PokeJam on X" title="PokeJam on X"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg></a>
      <div class="menu-in">
        <header class="title">
          <h1 class="logo"><span class="logo-poke">POKé</span><span class="logo-jam">JAM</span></h1>
          <p class="tag">Draft your Pokémon. Run the floor. Full-court 5-on-5 arcade hoops.</p>
        </header>
        <div class="play-row">
          <label class="field team-field" for="team-name">Your team
            <input id="team-name" maxlength="20" autocomplete="off" value="${esc(lettersName(settings.teamName))}">
          </label>
          <button class="btn play-btn" data-go="season" aria-label="Season Draft: draft 10, sim a season, get your grade">DRAFT &amp; GET GRADED<small>Draft 10 · sim a season · get your grade</small></button>
          ${opts.onMultiplayer ? `<button class="btn online-btn" data-go="multiplayer" aria-label="Play online: ranked, quick match or a room code with a friend">PLAY ONLINE<small>Ranked · quick match · room code</small></button>` : ''}
          ${opts.onProfile ? profileButtonHtml(signedIn) : ''}
        </div>
        ${opts.drafted ? `<p class="mode-saved hero-saved"><span class="lbl">My drafted team</span> ${esc(opts.drafted)}</p>` : ''}
        <div class="mode-grid">
          <section class="mode-card quick">
            <h2>Quick Play</h2>
            <p class="setup-note">Pick any Gym Leader or the Elite Four, draft five Pokémon against them and play on any court. Pure arcade.</p>
            <div class="actions">
              <button class="btn big" data-go="quick">Quick Play</button>
              <button class="btn" data-go="tutorial" aria-label="Training: seven drills with star grades, or run them all">Training</button>
            </div>
            <p class="tut-hint-menu"${isTutorialDone() ? ' hidden' : ''}>New? Try the tutorial</p>
          </section>
          <section class="mode-card franchise">
            <h2>Franchise</h2>
          ${opts.draft ? `
            <div class="continue">
              <span class="lbl">Draft in progress</span>
              <strong>${esc(opts.draft)}</strong>
              <button class="btn primary big" data-go="resume-draft">Continue draft</button>
            </div>` : ''}
          ${opts.saved ? `
            <div class="continue">
              <span class="lbl">Your franchise</span>
              <strong>${esc(opts.saved)}</strong>
              <button class="btn ${opts.draft ? '' : 'primary big'}" data-go="continue">Continue franchise</button>
            </div>` : ''}
            <p class="setup-note">Draft ten Pokémon, then play a 9-week season and the playoffs. Starters tire and the bench steps in. Earn badges, level up and evolve. Collect all eight gym badges or win the playoff championship to unlock Johto, then Hoenn, then Sinnoh. Win the Sinnoh championship and the next season returns to Kanto: your team, levels and unlocks stay, and badges reset.</p>
            <div class="field">Start with
              <div class="seg" id="source">
                <button data-v="draft" class="on">Draft</button>
                <button data-v="mine" ${opts.drafted ? '' : 'disabled title="Finish a Season Draft first"'}>My Drafted Team</button>
                <button data-v="random">Random</button>
              </div>
            </div>
            <div class="actions">
              <button class="btn" data-go="new">${opts.saved || opts.draft ? 'New franchise' : 'Start a franchise'}</button>
            </div>
          </section>
          <section class="mode-card threept-mode">
            <h2>3-Point Contest</h2>
            <p class="setup-note">One shooter, five racks, sixty seconds. Just for fun.</p>
            <div class="actions"><button class="btn big" data-go="threept">3-Point Contest</button></div>
          </section>
          <section class="mode-card roster-mode">
            <h2>Roster</h2>
            <p class="setup-note">Scout all ${POKEMON.length} Pokémon before you draft: every rating, position, size and evolution.</p>
            <div class="actions"><button class="btn" data-go="roster">Browse the full roster</button></div>
          </section>
          ${opts.onAdvertise ? `<section class="mode-card ad-mode">
            <h2>Courtside Ads</h2>
            <p class="setup-note">Put your message on the LED board in every game. Pay by burning $PJAM or in USDC.</p>
            <div class="actions"><button class="btn" data-go="advertise">Advertise on the court</button></div>
          </section>` : ''}
        </div>
        <details class="controls-fold">
          <summary>Controls</summary>
          ${controlsHtml()}
        </details>
        <footer class="foot">
          <p>Fan-made game. Pokémon and its characters are trademarks of Nintendo, Game Freak and The Pokémon Company. Sprites from PokeAPI.</p>
          <p class="foot-links">
            <a href="privacy.html">Privacy</a>
            <a href="terms.html">Terms</a>
            <a href="contact.html">Contact</a>
            <a href="patch-notes.html">Patch notes</a>
            ${opts.onChallenges ? '<button class="link-btn" data-go="challenges">Challenges</button>' : ''}
            <a href="https://github.com/kungFuDOOM/PokeBasketball" target="_blank" rel="noopener">GitHub</a>
            <button class="link-btn" data-go="delete">Delete saved data</button>
          </p>
          <p class="foot-ca">
            <a href="https://pump.fun/coin/${CA}" target="_blank" rel="noopener noreferrer" title="${CA}" aria-label="Contract address ${CA}">CA: <span class="ca-full">${CA}</span><span class="ca-short">${CA.slice(0, 4)}…${CA.slice(-4)}</span></a>
            <button class="link-btn ca-copy" type="button" data-go="copy-ca" aria-label="Copy contract address">Copy</button>
          </p>
          <p class="foot-status" role="status"></p>
        </footer>
      </div>
      ${tickerHtml(isStatic, !!opts.onChallenges)}
    </div>`;

  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel);

  // ---- attract game ----
  const canvas = $<HTMLCanvasElement>('.attract-canvas');
  let scoreLine = '';
  if (canvas) {
    // The game plays silently behind the menu; its score only feeds the bottom ticker.
    const show = (s: AttractState) => {
      scoreLine = `${s.home} ${s.score[0]} - ${s.score[1]} ${s.away} · ${s.clock}`;
      root.querySelectorAll<HTMLElement>('.tk-live').forEach((el) => (el.textContent = scoreLine));
    };
    attract = startAttract(canvas, show);
  }

  const name = $<HTMLInputElement>('#team-name')!;
  name.addEventListener('input', () => {
    // A blocked name is never kept: the last good one stays saved.
    const typed = lettersName(name.value);
    if (!isNameBlocked(typed)) settings.teamName = typed;
    onChange();
  });
  const startNew = $<HTMLButtonElement>('[data-go="new"]')!;
  let armed = !opts.saved && !opts.draft;
  const tryNew = () => {
    if (armed) return leave(opts.onNew)(source);
    // Starting over erases the saved franchise, so ask for a second tap.
    armed = true;
    startNew.textContent = opts.saved ? 'Tap again to replace your franchise' : 'Tap again to restart the draft';
    startNew.classList.add('warn');
  };
  const sourceSeg = $('#source')!;
  sourceSeg.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!b || b.disabled) return;
    source = b.dataset.v as TeamSource;
    sourceSeg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  });
  const quick = leave(opts.onQuick);
  $('[data-go="quick"]')!.addEventListener('click', quick);
  $('[data-go="threept"]')!.addEventListener('click', leave(opts.onThreePt));
  $('[data-go="tutorial"]')!.addEventListener('click', leave(opts.onTutorial));
  $('[data-go="season"]')!.addEventListener('click', async () => {
    const go = opts.confirmSeason ? await opts.confirmSeason() : opts.onSeason;
    if (go) leave(go)();
  });
  $('[data-go="roster"]')!.addEventListener('click', leave(opts.onRoster));
  if (opts.onMultiplayer) $('[data-go="multiplayer"]')!.addEventListener('click', leave(opts.onMultiplayer));
  if (opts.onAdvertise) $('[data-go="advertise"]')!.addEventListener('click', leave(opts.onAdvertise));
  if (opts.onProfile) $('[data-go="profile"]')!.addEventListener('click', leave(opts.onProfile));
  const wireTicker = (open?: () => void) => {
    // Both copies of the scrolling run carry the promo; either tap opens the panel.
    if (open) root.querySelectorAll<HTMLButtonElement>('[data-go="ticker-challenges"]').forEach((btn) => btn.addEventListener('click', open));
  };
  const openChallenges = opts.onChallenges ? leave(opts.onChallenges) : undefined;
  if (openChallenges) {
    $('[data-go="challenges"]')!.addEventListener('click', openChallenges);
    wireTicker(openChallenges);
  }
  // Paid ad links: count the click without delaying the link (the ticker is redrawn when ads change, so listen on the root).
  root.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement | null)?.closest?.<HTMLAnchorElement>('a.tk-link[data-ad-id]');
    if (a) logAdClick(a.dataset.adId, a.href);
  });
  // Booked ads can arrive after the menu is drawn (the board loads on its own): redraw just the ticker then.
  offAds = onLiveAdsChange(() => {
    const old = $('.ticker');
    if (!old || !root.isConnected) return;
    old.outerHTML = tickerHtml(isStatic, !!opts.onChallenges);
    if (scoreLine) root.querySelectorAll<HTMLElement>('.tk-live').forEach((el) => (el.textContent = scoreLine));
    wireTicker(openChallenges);
  });
  startNew.addEventListener('click', tryNew);
  $('[data-go="continue"]')?.addEventListener('click', leave(opts.onContinue));
  $('[data-go="resume-draft"]')?.addEventListener('click', leave(opts.onResumeDraft));
  const copy = $<HTMLButtonElement>('[data-go="copy-ca"]')!;
  let copyTimer = 0;
  copy.addEventListener('click', () => {
    const done = (text: string) => {
      copy.textContent = text;
      clearTimeout(copyTimer);
      copyTimer = window.setTimeout(() => (copy.textContent = 'Copy'), 1500);
    };
    if (!navigator.clipboard) return done('Copy failed');
    navigator.clipboard.writeText(CA).then(() => done('Copied'), () => done('Copy failed'));
  });
  const del = $<HTMLButtonElement>('[data-go="delete"]')!;
  let delArmed = false;
  del.addEventListener('click', () => {
    if (!delArmed) {
      delArmed = true;
      del.textContent = 'Tap again to erase your franchise, draft and settings';
      del.classList.add('warn');
      return;
    }
    leave(opts.onDeleteData)();
  });
}
