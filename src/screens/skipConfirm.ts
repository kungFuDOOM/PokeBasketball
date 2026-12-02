// "Are you sure you want to skip to end?" confirm shown before a watched game is skipped.
export const SKIP_CONFIRM_TEXT = 'Are you sure you want to skip to end?';

export interface SkipConfirmDeps {
  /** True once the game is over: a skip then does nothing. */
  isFinal: () => boolean;
  /** Holds the sim while the popup is open; returns what to hand back to `release`. */
  hold: () => boolean;
  /** Puts the sim back as `hold` found it. */
  release: (prev: boolean) => void;
  /** Shows the popup; calls back with the player's answer. Returns a function that removes it. */
  show: (answer: (yes: boolean) => void) => () => void;
  /** The existing skip path. */
  skip: () => void;
}

/** Returns the handler for the Skip button: asks first, skips only on Yes. */
export function skipConfirmFlow(d: SkipConfirmDeps) {
  let close: (() => void) | null = null;
  const open = () => close !== null;
  const request = () => {
    if (d.isFinal() || open()) return;
    const prev = d.hold();
    close = d.show((yes) => {
      close?.();
      close = null;
      if (yes) d.skip();
      else d.release(prev);
    });
  };
  return { request, open };
}

/** The popup itself: reuses the game's "Are you sure" modal look (.fc-dialog / .fc-box). */
export function showSkipConfirm(parent: HTMLElement, answer: (yes: boolean) => void): () => void {
  const el = document.createElement('div');
  el.className = 'fc-dialog skip-confirm';
  el.innerHTML = `
    <div class="fc-box" role="dialog" aria-modal="true" aria-labelledby="skc-title">
      <p class="fc-big" id="skc-title">${SKIP_CONFIRM_TEXT}</p>
      <div class="actions center">
        <button class="btn primary big" data-skc="yes">Yes</button>
        <button class="btn ghost big" data-skc="cancel">Cancel</button>
      </div>
    </div>`;
  const onKey = (e: KeyboardEvent) => {
    if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); answer(false); }
  };
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-skc]')?.dataset.skc;
    if (a) answer(a === 'yes');
  });
  window.addEventListener('keydown', onKey, true);
  parent.appendChild(el);
  el.querySelector<HTMLButtonElement>('[data-skc="cancel"]')!.focus();
  return () => { window.removeEventListener('keydown', onKey, true); el.remove(); };
}
