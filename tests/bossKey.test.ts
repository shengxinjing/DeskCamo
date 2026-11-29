import { describe, expect, it, vi } from 'vitest';
import {
  BossKeyController,
  BossKeyDetector,
  DEFAULT_BOSS_CODE_LINES,
  DEFAULT_BOSS_SHEET_ROWS,
  DOUBLE_ESC_WINDOW_MS,
} from '../src/core/bossKey';

function makeKeyEvent(
  init: KeyboardEventInit & { target?: EventTarget | null },
): KeyboardEvent {
  const evt = new KeyboardEvent('keydown', init);
  if (init.target !== undefined) {
    Object.defineProperty(evt, 'target', {
      value: init.target,
      configurable: true,
    });
  }
  return evt;
}

describe('BossKeyDetector & BossKeyController', () => {
  it('triggers on Alt+V and ignores repeated or modified presses', () => {
    const detector = new BossKeyDetector();

    expect(
      detector.handleKeyDown(
        makeKeyEvent({ key: 'v', code: 'KeyV', altKey: true }),
      ),
    ).toBe(true);

    expect(
      detector.handleKeyDown(
        makeKeyEvent({ key: 'v', code: 'KeyV', altKey: true, repeat: true }),
      ),
    ).toBe(false);

    expect(
      detector.handleKeyDown(
        makeKeyEvent({ key: 'v', code: 'KeyV', altKey: true, ctrlKey: true }),
      ),
    ).toBe(false);

    expect(
      detector.handleKeyDown(
        makeKeyEvent({ key: 'v', code: 'KeyV', altKey: true, metaKey: true }),
      ),
    ).toBe(false);
  });

  it('triggers on double-tap Escape within 350ms window', () => {
    let nowMs = 1000;
    const detector = new BossKeyDetector({ now: () => nowMs });

    expect(
      detector.handleKeyDown(makeKeyEvent({ key: 'Escape', code: 'Escape' })),
    ).toBe(false);

    nowMs += DOUBLE_ESC_WINDOW_MS - 50;
    expect(
      detector.handleKeyDown(makeKeyEvent({ key: 'Escape', code: 'Escape' })),
    ).toBe(true);

    // Third press starts a fresh window rather than firing immediately
    nowMs += 50;
    expect(
      detector.handleKeyDown(makeKeyEvent({ key: 'Escape', code: 'Escape' })),
    ).toBe(false);

    // Exceeding the window resets double-tap
    nowMs += DOUBLE_ESC_WINDOW_MS + 100;
    expect(
      detector.handleKeyDown(makeKeyEvent({ key: 'Escape', code: 'Escape' })),
    ).toBe(false);
  });

  it('ignores Escape inside editable elements while still allowing Alt+V', () => {
    let nowMs = 2000;
    const detector = new BossKeyDetector({ now: () => nowMs });
    const input = document.createElement('input');
    const textarea = document.createElement('textarea');

    expect(
      detector.handleKeyDown(
        makeKeyEvent({ key: 'Escape', code: 'Escape', target: input }),
      ),
    ).toBe(false);
    nowMs += 100;
    expect(
      detector.handleKeyDown(
        makeKeyEvent({ key: 'Escape', code: 'Escape', target: textarea }),
      ),
    ).toBe(false);

    expect(
      detector.handleKeyDown(
        makeKeyEvent({ key: 'v', code: 'KeyV', altKey: true, target: input }),
      ),
    ).toBe(true);
  });

  it('ignores Escape inside a Shadow DOM input via composedPath()', () => {
    let nowMs = 3000;
    const detector = new BossKeyDetector({ now: () => nowMs });
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    const shadowInput = document.createElement('input');
    shadow.appendChild(shadowInput);
    document.body.appendChild(host);

    const makeShadowEsc = () => {
      const evt = makeKeyEvent({ key: 'Escape', code: 'Escape', target: host });
      Object.defineProperty(evt, 'composedPath', {
        value: () => [shadowInput, shadow, host, document.body, document, window],
        configurable: true,
      });
      return evt;
    };

    expect(detector.handleKeyDown(makeShadowEsc())).toBe(false);
    nowMs += 100;
    expect(detector.handleKeyDown(makeShadowEsc())).toBe(false);

    host.remove();
  });

  it('attaches and cleans up BossKeyController listeners properly', () => {
    const onTrigger = vi.fn();
    const controller = new BossKeyController({
      target: window,
      onTrigger,
    });

    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', altKey: true }),
    );
    expect(onTrigger).toHaveBeenCalledTimes(1);

    controller.setEnabled(false);
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', altKey: true }),
    );
    expect(onTrigger).toHaveBeenCalledTimes(1);

    controller.setEnabled(true);
    controller.destroy();
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', altKey: true }),
    );
    expect(onTrigger).toHaveBeenCalledTimes(1);
  });

  it('provides built-in neutral Boss Screen data', () => {
    expect(DEFAULT_BOSS_CODE_LINES.length).toBeGreaterThan(10);
    expect(DEFAULT_BOSS_SHEET_ROWS.length).toBeGreaterThanOrEqual(5);
  });
});
