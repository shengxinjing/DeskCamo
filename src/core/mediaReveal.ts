import type { MediaMode } from '../types';

export const SHIFT_TAP_MAX_MS = 400;

export interface ShiftRevealState {
  /** Post ID locked open via a quick Shift tap or manual click. */
  revealedPostId: string | null;
  /** Whether the Shift key is currently held down. */
  shiftHeld: boolean;
  /** Timestamp when the current Shift press started. */
  pressStartedAt: number | null;
  /** True when another key was pressed while Shift was held down. */
  pressDirty: boolean;
  /** True when Shift keydown hid an already-revealed post, preventing hold re-reveal. */
  suppressHoldReveal: boolean;
}

export function createInitialShiftRevealState(): ShiftRevealState {
  return {
    revealedPostId: null,
    shiftHeld: false,
    pressStartedAt: null,
    pressDirty: false,
    suppressHoldReveal: false,
  };
}

export function onShiftKeyDown(
  state: ShiftRevealState,
  activePostId: string | null,
  now: number,
  isRepeat = false,
): ShiftRevealState {
  if (isRepeat) {
    return state;
  }

  if (activePostId && state.revealedPostId === activePostId) {
    return {
      revealedPostId: null,
      shiftHeld: true,
      pressStartedAt: now,
      pressDirty: false,
      suppressHoldReveal: true,
    };
  }

  return {
    revealedPostId: null,
    shiftHeld: true,
    pressStartedAt: now,
    pressDirty: false,
    suppressHoldReveal: false,
  };
}

export function onOtherKeyDownDuringShift(
  state: ShiftRevealState,
): ShiftRevealState {
  if (!state.shiftHeld || state.pressDirty) {
    return state;
  }

  return {
    ...state,
    pressDirty: true,
  };
}

export function onShiftKeyUp(
  state: ShiftRevealState,
  activePostId: string | null,
  now: number,
): ShiftRevealState {
  if (!state.shiftHeld) {
    return state;
  }

  const isCleanQuickTap =
    !state.suppressHoldReveal &&
    !state.pressDirty &&
    state.pressStartedAt !== null &&
    now - state.pressStartedAt < SHIFT_TAP_MAX_MS &&
    activePostId !== null;

  return {
    revealedPostId: isCleanQuickTap ? activePostId : state.revealedPostId,
    shiftHeld: false,
    pressStartedAt: null,
    pressDirty: false,
    suppressHoldReveal: false,
  };
}

export function togglePostMediaReveal(
  state: ShiftRevealState,
  postId: string,
): ShiftRevealState {
  return {
    revealedPostId: state.revealedPostId === postId ? null : postId,
    shiftHeld: false,
    pressStartedAt: null,
    pressDirty: false,
    suppressHoldReveal: false,
  };
}

export function resetShiftReveal(_state?: ShiftRevealState): ShiftRevealState {
  return createInitialShiftRevealState();
}

export function isPostMediaRevealed(
  state: ShiftRevealState,
  postId: string,
  selectedPostId: string | null,
  globalMediaMode: MediaMode,
): boolean {
  if (globalMediaMode === 'visible') {
    return true;
  }
  if (state.revealedPostId === postId) {
    return true;
  }
  if (state.shiftHeld && !state.suppressHoldReveal && selectedPostId === postId) {
    return true;
  }
  return false;
}
