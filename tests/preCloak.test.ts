import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyPreCloakIfNeeded,
  PRECLOAK_ATTR,
  PRECLOAK_STORAGE_KEY,
  PRECLOAK_STYLE_ID,
  readPreCloakHint,
  savePreCloakHint,
} from '../src/core/preCloak';
import { DEFAULT_SETTINGS } from '../src/core/storage';

describe('document_start anti-flash preCloak', () => {
  const origReadyState = Object.getOwnPropertyDescriptor(
    Document.prototype,
    'readyState',
  );

  function setReadyState(state: DocumentReadyState): void {
    Object.defineProperty(document, 'readyState', {
      configurable: true,
      get: () => state,
    });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
    document.documentElement.removeAttribute(PRECLOAK_ATTR);
    document.getElementById(PRECLOAK_STYLE_ID)?.remove();
    window.history.replaceState({}, '', '/follow');
  });

  afterEach(() => {
    vi.useRealTimers();
    if (origReadyState) {
      Object.defineProperty(document, 'readyState', origReadyState);
    } else {
      delete (document as unknown as Record<string, unknown>).readyState;
    }
    sessionStorage.clear();
    document.documentElement.removeAttribute(PRECLOAK_ATTR);
    document.getElementById(PRECLOAK_STYLE_ID)?.remove();
    window.history.replaceState({}, '', '/');
  });

  it('cloaks loading documents using cached skin background and cleans up on clear()', () => {
    setReadyState('loading');
    savePreCloakHint(window, 'zhihu', {
      ...DEFAULT_SETTINGS,
      skin: 'sheet',
      enabledSites: { x: false, zhihu: true },
      pausedPages: [],
    });

    expect(readPreCloakHint(window)).toEqual({
      siteId: 'zhihu',
      enabled: true,
      skin: 'sheet',
      pausedPages: [],
    });

    const clear = applyPreCloakIfNeeded(document, window, 'zhihu');
    expect(document.documentElement.getAttribute(PRECLOAK_ATTR)).toBe('true');
    const styleEl = document.getElementById(PRECLOAK_STYLE_ID);
    expect(styleEl?.textContent).toContain('#f8fafc');
    expect(styleEl?.textContent).toContain('> body');

    clear();
    expect(document.documentElement.hasAttribute(PRECLOAK_ATTR)).toBe(false);
    expect(document.getElementById(PRECLOAK_STYLE_ID)).toBeNull();
  });

  it('skips cloaking when the current URL is paused or site is disabled', () => {
    setReadyState('loading');
    savePreCloakHint(window, 'zhihu', {
      ...DEFAULT_SETTINGS,
      skin: 'ide',
      enabledSites: { x: false, zhihu: true },
      pausedPages: [window.location.href],
    });

    const clear = applyPreCloakIfNeeded(document, window, 'zhihu');
    expect(document.documentElement.hasAttribute(PRECLOAK_ATTR)).toBe(false);
    expect(document.getElementById(PRECLOAK_STYLE_ID)).toBeNull();
    clear();

    savePreCloakHint(window, 'zhihu', {
      ...DEFAULT_SETTINGS,
      skin: 'ide',
      enabledSites: { x: false, zhihu: false },
      pausedPages: [],
    });
    const clearDisabled = applyPreCloakIfNeeded(document, window, 'zhihu');
    expect(document.documentElement.hasAttribute(PRECLOAK_ATTR)).toBe(false);
    clearDisabled();
  });

  it('skips cloaking when injected after loading and auto-clears on safety timeout', () => {
    setReadyState('complete');
    applyPreCloakIfNeeded(document, window, 'zhihu');
    expect(document.documentElement.hasAttribute(PRECLOAK_ATTR)).toBe(false);

    setReadyState('loading');
    sessionStorage.removeItem(PRECLOAK_STORAGE_KEY);
    applyPreCloakIfNeeded(document, window, 'zhihu');
    expect(document.documentElement.getAttribute(PRECLOAK_ATTR)).toBe('true');
    expect(document.getElementById(PRECLOAK_STYLE_ID)?.textContent).toContain(
      '#1e1e1e',
    );

    vi.advanceTimersByTime(1600);
    expect(document.documentElement.hasAttribute(PRECLOAK_ATTR)).toBe(false);
    expect(document.getElementById(PRECLOAK_STYLE_ID)).toBeNull();
  });
});
