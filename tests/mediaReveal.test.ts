import { describe, expect, it } from 'vitest';
import {
  SHIFT_TAP_MAX_MS,
  createInitialShiftRevealState,
  isPostMediaRevealed,
  onOtherKeyDownDuringShift,
  onShiftKeyDown,
  onShiftKeyUp,
  resetShiftReveal,
  togglePostMediaReveal,
} from '../src/core/mediaReveal';

describe('mediaReveal Shift state transitions', () => {
  it('toggles revealedPostId ON after a quick Shift tap (< 400ms)', () => {
    let state = createInitialShiftRevealState();

    state = onShiftKeyDown(state, 'post-1', 1000);
    expect(state.shiftHeld).toBe(true);
    expect(state.pressStartedAt).toBe(1000);
    expect(isPostMediaRevealed(state, 'post-1', 'post-1', 'collapsed')).toBe(
      true,
    );

    state = onShiftKeyUp(state, 'post-1', 1000 + SHIFT_TAP_MAX_MS - 1);
    expect(state.shiftHeld).toBe(false);
    expect(state.pressStartedAt).toBeNull();
    expect(state.revealedPostId).toBe('post-1');
    expect(isPostMediaRevealed(state, 'post-1', 'post-1', 'collapsed')).toBe(
      true,
    );
    expect(isPostMediaRevealed(state, 'post-2', 'post-1', 'collapsed')).toBe(
      false,
    );
  });

  it('hides immediately on second Shift keydown and stays hidden on keyup', () => {
    let state = createInitialShiftRevealState();
    state = onShiftKeyDown(state, 'post-1', 1000);
    state = onShiftKeyUp(state, 'post-1', 1120);
    expect(state.revealedPostId).toBe('post-1');

    // Second Shift press hides immediately on keydown and suppresses hold re-reveal
    state = onShiftKeyDown(state, 'post-1', 2000);
    expect(state.revealedPostId).toBeNull();
    expect(state.shiftHeld).toBe(true);
    expect(state.suppressHoldReveal).toBe(true);
    expect(isPostMediaRevealed(state, 'post-1', 'post-1', 'collapsed')).toBe(
      false,
    );

    // Even if held or tapped, keyup keeps it hidden
    state = onShiftKeyUp(state, 'post-1', 2100);
    expect(state.revealedPostId).toBeNull();
    expect(state.shiftHeld).toBe(false);
    expect(state.suppressHoldReveal).toBe(false);
    expect(isPostMediaRevealed(state, 'post-1', 'post-1', 'collapsed')).toBe(
      false,
    );
  });

  it('peeks during long Shift hold (>= 400ms) and hides immediately on keyup', () => {
    let state = createInitialShiftRevealState();

    state = onShiftKeyDown(state, 'post-1', 1000);
    expect(isPostMediaRevealed(state, 'post-1', 'post-1', 'collapsed')).toBe(
      true,
    );
    expect(isPostMediaRevealed(state, 'post-2', 'post-1', 'collapsed')).toBe(
      false,
    );

    state = onShiftKeyUp(state, 'post-1', 1000 + SHIFT_TAP_MAX_MS);
    expect(state.shiftHeld).toBe(false);
    expect(state.revealedPostId).toBeNull();
    expect(isPostMediaRevealed(state, 'post-1', 'post-1', 'collapsed')).toBe(
      false,
    );
  });

  it('marks dirty when another key is pressed during Shift and does not toggle on keyup', () => {
    let state = createInitialShiftRevealState();

    state = onShiftKeyDown(state, 'post-1', 1000);
    state = onOtherKeyDownDuringShift(state);
    expect(state.pressDirty).toBe(true);

    // Even within tap window, dirty press must not lock revealedPostId open
    state = onShiftKeyUp(state, 'post-1', 1100);
    expect(state.revealedPostId).toBeNull();
    expect(state.shiftHeld).toBe(false);
    expect(state.pressDirty).toBe(false);
    expect(isPostMediaRevealed(state, 'post-1', 'post-1', 'collapsed')).toBe(
      false,
    );

    // Calling onOtherKeyDownDuringShift when Shift is not held is a no-op
    expect(onOtherKeyDownDuringShift(state)).toBe(state);
  });

  it('ignores repeat keydown events without corrupting pressStartedAt or toggling', () => {
    let state = createInitialShiftRevealState();
    state = onShiftKeyDown(state, 'post-1', 1000, false);

    const repeated = onShiftKeyDown(state, 'post-1', 1350, true);
    expect(repeated).toBe(state);
    expect(repeated.pressStartedAt).toBe(1000);

    // Releasing at 1450ms should be measured from 1000ms (450ms >= 400ms), not 1350ms
    const released = onShiftKeyUp(repeated, 'post-1', 1450);
    expect(released.revealedPostId).toBeNull();
  });

  it('supports manual togglePostMediaReveal and resetShiftReveal cleanly', () => {
    let state = createInitialShiftRevealState();

    state = togglePostMediaReveal(state, 'post-2');
    expect(state.revealedPostId).toBe('post-2');
    expect(isPostMediaRevealed(state, 'post-2', 'post-1', 'collapsed')).toBe(
      true,
    );

    // Toggling the same post again hides it
    state = togglePostMediaReveal(state, 'post-2');
    expect(state.revealedPostId).toBeNull();

    // Toggling while Shift was held resets transient press flags
    state = onShiftKeyDown(state, 'post-1', 1000);
    state = togglePostMediaReveal(state, 'post-1');
    expect(state).toEqual({
      revealedPostId: 'post-1',
      shiftHeld: false,
      pressStartedAt: null,
      pressDirty: false,
      suppressHoldReveal: false,
    });

    state = resetShiftReveal(state);
    expect(state).toEqual(createInitialShiftRevealState());
  });

  it('always returns true from isPostMediaRevealed when global mediaMode is visible', () => {
    const state = createInitialShiftRevealState();
    expect(isPostMediaRevealed(state, 'post-1', null, 'visible')).toBe(true);
    expect(isPostMediaRevealed(state, 'post-99', 'post-1', 'visible')).toBe(
      true,
    );
  });

  it('handles null activePostId and unmatched keyup gracefully', () => {
    let state = createInitialShiftRevealState();

    // Keyup without prior keydown is a no-op
    expect(onShiftKeyUp(state, 'post-1', 1000)).toBe(state);

    // Quick tap with null activePostId does not set revealedPostId
    state = onShiftKeyDown(state, null, 1000);
    state = onShiftKeyUp(state, null, 1100);
    expect(state.revealedPostId).toBeNull();
    expect(state.shiftHeld).toBe(false);
  });
});
