export const DOUBLE_ESC_WINDOW_MS = 350;

export interface BossSheetRow {
  id: string;
  module: string;
  owner: string;
  target: string;
  actual: string;
  status: 'On Track' | 'Review' | 'Done';
  notes: string;
}

export const DEFAULT_BOSS_CODE_LINES: readonly string[] = [
  'export interface CacheEntry<T> {',
  '  readonly value: T;',
  '  readonly expiresAt: number;',
  '}',
  '',
  'export class BoundedTtlCache<T> {',
  '  private readonly store = new Map<string, CacheEntry<T>>();',
  '',
  '  constructor(',
  '    private readonly maxEntries = 256,',
  '    private readonly defaultTtlMs = 30_000,',
  '  ) {}',
  '',
  '  get(key: string, now = Date.now()): T | undefined {',
  '    const entry = this.store.get(key);',
  '    if (!entry) return undefined;',
  '    if (entry.expiresAt <= now) {',
  '      this.store.delete(key);',
  '      return undefined;',
  '    }',
  '    this.store.delete(key);',
  '    this.store.set(key, entry);',
  '    return entry.value;',
  '  }',
  '',
  '  set(key: string, value: T, ttlMs = this.defaultTtlMs, now = Date.now()): void {',
  '    if (this.store.has(key)) {',
  '      this.store.delete(key);',
  '    } else if (this.store.size >= this.maxEntries) {',
  '      const oldest = this.store.keys().next().value;',
  '      if (oldest !== undefined) this.store.delete(oldest);',
  '    }',
  '    this.store.set(key, { value, expiresAt: now + ttlMs });',
  '  }',
  '}',
];

export const DEFAULT_BOSS_SHEET_ROWS: readonly BossSheetRow[] = [
  {
    id: 'Q4-01',
    module: 'Core Parser',
    owner: 'H. Lin',
    target: '99.5%',
    actual: '99.7%',
    status: 'Done',
    notes: 'Reduced DOM mutation batch latency below 12ms p95.',
  },
  {
    id: 'Q4-02',
    module: 'Storage Sync',
    owner: 'M. Zhou',
    target: '< 5ms',
    actual: '3.2ms',
    status: 'Done',
    notes: 'Schema validation and bounded history index verified.',
  },
  {
    id: 'Q4-03',
    module: 'Layout Engine',
    owner: 'R. Chen',
    target: '60 fps',
    actual: '59.8 fps',
    status: 'On Track',
    notes: 'Shadow root stylesheet isolation passed cross-site checks.',
  },
  {
    id: 'Q4-04',
    module: 'Keyboard Nav',
    owner: 'S. Patel',
    target: '100%',
    actual: '96%',
    status: 'Review',
    notes: 'Pending final regression test on nested focusable inputs.',
  },
  {
    id: 'Q4-05',
    module: 'Bundle Size',
    owner: 'H. Lin',
    target: '< 180KB',
    actual: '142KB',
    status: 'Done',
    notes: 'Zero runtime external dependencies; tree-shaking confirmed.',
  },
  {
    id: 'Q4-06',
    module: 'I18n Locales',
    owner: 'M. Zhou',
    target: '2 locales',
    actual: '2 locales',
    status: 'Done',
    notes: 'en and zh_CN message bundles aligned with store review policy.',
  },
];

export function isAltVBossKey(event: KeyboardEvent): boolean {
  if (event.repeat) {
    return false;
  }
  const isVKey =
    event.code === 'KeyV' ||
    (event.code === '' && event.key.toLowerCase() === 'v');
  return event.altKey && !event.ctrlKey && !event.metaKey && isVKey;
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') {
    return false;
  }
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    getAttribute?: (name: string) => string | null;
  };
  const tagName = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
    return true;
  }
  if (el.isContentEditable === true) {
    return true;
  }
  const ce = typeof el.getAttribute === 'function' ? el.getAttribute('contenteditable') : null;
  return ce === '' || ce === 'true' || ce === 'plaintext-only';
}

export class BossKeyDetector {
  private lastEscAt = 0;
  private readonly now: () => number;
  private readonly doubleEscWindowMs: number;

  constructor(options?: { now?: () => number; doubleEscWindowMs?: number }) {
    this.now = options?.now ?? (() => Date.now());
    this.doubleEscWindowMs = options?.doubleEscWindowMs ?? DOUBLE_ESC_WINDOW_MS;
  }

  handleKeyDown(event: KeyboardEvent): boolean {
    if (event.repeat) {
      return false;
    }

    if (isAltVBossKey(event)) {
      this.lastEscAt = 0;
      return true;
    }

    const isEscape = event.code === 'Escape' || event.key === 'Escape';
    if (!isEscape || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      this.lastEscAt = 0;
      return false;
    }

    const primaryTarget =
      (typeof event.composedPath === 'function'
        ? event.composedPath()[0]
        : null) ?? event.target;

    if (isEditableTarget(primaryTarget)) {
      this.lastEscAt = 0;
      return false;
    }

    const current = this.now();
    if (this.lastEscAt > 0 && current - this.lastEscAt <= this.doubleEscWindowMs) {
      this.lastEscAt = 0;
      return true;
    }

    this.lastEscAt = current;
    return false;
  }

  reset(): void {
    this.lastEscAt = 0;
  }
}

export class BossKeyController {
  private readonly detector: BossKeyDetector;
  private readonly target: Window | Document;
  private readonly onTrigger: () => void;
  private enabled = true;

  private readonly listener = (event: Event) => {
    if (!this.enabled) {
      return;
    }
    const keyEvent = event as KeyboardEvent;
    if (this.detector.handleKeyDown(keyEvent)) {
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      this.onTrigger();
    }
  };

  constructor(options: {
    target?: Window | Document;
    onTrigger: () => void;
    enabled?: boolean;
    now?: () => number;
  }) {
    this.target = options.target ?? window;
    this.onTrigger = options.onTrigger;
    this.enabled = options.enabled ?? true;
    this.detector = new BossKeyDetector({ now: options.now });
    this.target.addEventListener('keydown', this.listener, { capture: true });
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.detector.reset();
    }
  }

  destroy(): void {
    this.target.removeEventListener('keydown', this.listener, { capture: true });
    this.detector.reset();
  }
}
