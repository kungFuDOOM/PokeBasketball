import { describe, expect, it } from 'vitest';
import { SKIP_CONFIRM_TEXT, skipConfirmFlow } from './skipConfirm';

function setup(final = false) {
  const log: string[] = [];
  let answer: ((yes: boolean) => void) | null = null;
  let paused = false;
  const flow = skipConfirmFlow({
    isFinal: () => final,
    hold: () => { const p = paused; paused = true; return p; },
    release: (p) => { paused = p; },
    show: (a) => { answer = a; log.push('show'); return () => log.push('close'); },
    skip: () => log.push('skip'),
  });
  return { flow, log, answer: (y: boolean) => answer!(y), paused: () => paused };
}

describe('skip confirm', () => {
  it('uses the exact copy', () => expect(SKIP_CONFIRM_TEXT).toBe('Are you sure you want to skip to end?'));
  it('tapping Skip opens the popup, holds the game, and does not skip', () => {
    const t = setup();
    t.flow.request();
    expect(t.log).toEqual(['show']);
    expect(t.flow.open()).toBe(true);
    expect(t.paused()).toBe(true);
  });
  it('Cancel closes, resumes, and does not skip', () => {
    const t = setup();
    t.flow.request();
    t.answer(false);
    expect(t.log).toEqual(['show', 'close']);
    expect(t.paused()).toBe(false);
    expect(t.flow.open()).toBe(false);
  });
  it('Yes closes and runs the existing skip', () => {
    const t = setup();
    t.flow.request();
    t.answer(true);
    expect(t.log).toEqual(['show', 'close', 'skip']);
  });
  it('a second tap while open does nothing; final does nothing', () => {
    const t = setup();
    t.flow.request(); t.flow.request();
    expect(t.log).toEqual(['show']);
    const f = setup(true);
    f.flow.request();
    expect(f.log).toEqual([]);
  });
});
