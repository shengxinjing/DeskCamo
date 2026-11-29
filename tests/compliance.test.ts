import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT_DIR = resolve(__dirname, '..');
const SOURCE_DIRS = ['src', 'entrypoints'];
const LOCALE_FILES = [
  'public/_locales/en/messages.json',
  'public/_locales/zh_CN/messages.json',
];

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.css',
  '.html',
  '.json',
]);

// Construct forbidden brand terms via escapes so test sources never embed them literally.
const FORBIDDEN_TRADEMARK_PATTERNS: RegExp[] = [
  new RegExp(['vs', '\\s*code'].join(''), 'i'),
  new RegExp(['ex', 'cel'].join(''), 'i'),
  new RegExp(['fei', 'shu'].join(''), 'i'),
  new RegExp('\u98de\u4e66', 'i'),
  new RegExp(['la', 'rk'].join(''), 'i'),
  new RegExp(['google', '\\s*sheets?'].join(''), 'i'),
  new RegExp(['sla', 'ck'].join(''), 'i'),
];

const FORBIDDEN_NETWORK_PATTERNS: RegExp[] = [
  /\bfetch\s*\(/,
  /\bXMLHttpRequest\b/,
  /\bWebSocket\b/,
  /\bnavigator\.sendBeacon\b/,
];

function collectTextFiles(dirPath: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dirPath)) {
    const fullPath = join(dirPath, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      results.push(...collectTextFiles(fullPath));
    } else if (TEXT_EXTENSIONS.has(extname(fullPath))) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('DeskCamo Phase 1 compliance', () => {
  const codeFiles = [
    ...SOURCE_DIRS.flatMap((dir) => collectTextFiles(join(ROOT_DIR, dir))),
    ...LOCALE_FILES.map((rel) => join(ROOT_DIR, rel)),
    join(ROOT_DIR, 'wxt.config.ts'),
  ];

  it('contains zero third-party trademarks across source, config, and locales', () => {
    for (const filePath of codeFiles) {
      const content = readFileSync(filePath, 'utf8');
      for (const pattern of FORBIDDEN_TRADEMARK_PATTERNS) {
        expect(content, `Trademark match in ${filePath}`).not.toMatch(pattern);
      }
      expect(content, `Non-domain Twitter mention in ${filePath}`).not.toMatch(
        /\btwitter\b(?!\.com)/i,
      );
    }

    const userFacingFiles = [
      ...LOCALE_FILES.map((rel) => join(ROOT_DIR, rel)),
      join(ROOT_DIR, 'src/config/brand.ts'),
      ...collectTextFiles(join(ROOT_DIR, 'src/ui')),
      ...collectTextFiles(join(ROOT_DIR, 'entrypoints/popup')),
    ];
    for (const filePath of userFacingFiles) {
      const content = readFileSync(filePath, 'utf8');
      expect(content, `Twitter trademark in user-facing ${filePath}`).not.toMatch(
        /twitter/i,
      );
    }
  });

  it('contains zero U+2014 em-dash characters across source and config', () => {
    for (const filePath of codeFiles) {
      const content = readFileSync(filePath, 'utf8');
      expect(content.includes('\u2014'), `Em-dash found in ${filePath}`).toBe(
        false,
      );
    }
  });

  it('contains zero network API calls across src and entrypoints', () => {
    const runtimeFiles = SOURCE_DIRS.flatMap((dir) =>
      collectTextFiles(join(ROOT_DIR, dir)),
    );
    for (const filePath of runtimeFiles) {
      const content = readFileSync(filePath, 'utf8');
      for (const pattern of FORBIDDEN_NETWORK_PATTERNS) {
        expect(content, `Network API match in ${filePath}`).not.toMatch(
          pattern,
        );
      }
    }
  });

  it('ships valid en and zh_CN locale message bundles', () => {
    for (const rel of LOCALE_FILES) {
      const raw = readFileSync(join(ROOT_DIR, rel), 'utf8');
      const parsed = JSON.parse(raw) as Record<string, { message?: string }>;
      expect(parsed.extName?.message?.length ?? 0).toBeGreaterThan(0);
      expect(parsed.extDescription?.message?.length ?? 0).toBeGreaterThan(0);
      expect(parsed.extDescription?.message?.length ?? 0).toBeLessThanOrEqual(
        132,
      );
    }
  });
});
