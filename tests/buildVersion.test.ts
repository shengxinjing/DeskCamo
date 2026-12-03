import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import pkg from '../package.json';
import {
  bumpLastVersionSegment,
  parseBuildArgs,
  replacePackageJsonVersion,
  runBuild,
} from '../scripts/build.mjs';
import { BRAND_CONFIG } from '../src/config/brand';

const tempDirs: string[] = [];

function createTempPackageJson(version: string): { dir: string; path: string } {
  const dir = mkdtempSync(join(tmpdir(), 'deskcamo-build-test-'));
  tempDirs.push(dir);
  const path = join(dir, 'package.json');
  writeFileSync(
    path,
    `{\n  "name": "deskcamo",\n  "version": "${version}",\n  "private": true\n}\n`,
    'utf8',
  );
  return { dir, path };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('build auto-version bump', () => {
  it('increments only the last dot-separated numeric segment', () => {
    expect(bumpLastVersionSegment('0.1.0')).toBe('0.1.1');
    expect(bumpLastVersionSegment('0.1.9')).toBe('0.1.10');
    expect(bumpLastVersionSegment('1.2.3.4')).toBe('1.2.3.5');
    expect(bumpLastVersionSegment('1.99')).toBe('1.100');
    expect(bumpLastVersionSegment('0')).toBe('1');
  });

  it('rejects non-MV3 versions and segment overflow', () => {
    expect(() => bumpLastVersionSegment('0.1.0-beta.1')).toThrow();
    expect(() => bumpLastVersionSegment('1.2.3.4.5')).toThrow();
    expect(() => bumpLastVersionSegment('')).toThrow();
    expect(() => bumpLastVersionSegment('0.1.65535')).toThrow(/65535/);
  });

  it('replaces package.json version in place while preserving formatting', () => {
    const raw =
      '{\n  "name": "deskcamo",\n  "version": "0.1.0",\n  "scripts": {\n    "build": "node scripts/build.mjs"\n  }\n}\n';
    const { currentVersion, updated } = replacePackageJsonVersion(raw, '0.1.1');
    expect(currentVersion).toBe('0.1.0');
    expect(updated).toBe(raw.replace('"0.1.0"', '"0.1.1"'));
  });

  it('parses --no-bump, separator --, env opt-out, and forwards wxt args', () => {
    expect(parseBuildArgs([], {})).toEqual({ shouldBump: true, wxtArgs: [] });
    expect(parseBuildArgs(['--', '--no-bump'], {})).toEqual({
      shouldBump: false,
      wxtArgs: [],
    });
    expect(parseBuildArgs(['--no-bump', '-b', 'firefox'], {})).toEqual({
      shouldBump: false,
      wxtArgs: ['-b', 'firefox'],
    });
    expect(parseBuildArgs(['--', '-b', 'edge'], {})).toEqual({
      shouldBump: true,
      wxtArgs: ['-b', 'edge'],
    });
    expect(parseBuildArgs([], { DESKCAMO_NO_BUMP: '1' })).toEqual({
      shouldBump: false,
      wxtArgs: [],
    });
  });

  it('bumps package.json before running wxt zip and keeps the bumped version on success', async () => {
    const { dir, path } = createTempPackageJson('0.1.0');
    let observedVersionDuringBuild = '';

    const executor = vi.fn(async () => {
      observedVersionDuringBuild = JSON.parse(readFileSync(path, 'utf8')).version;
      return { code: 0, signal: null };
    });

    const result = await runBuild({
      rootDir: dir,
      packageJsonPath: path,
      argv: [],
      env: {},
      executor,
    });

    expect(observedVersionDuringBuild).toBe('0.1.1');
    expect(result).toEqual({
      previousVersion: '0.1.0',
      version: '0.1.1',
      bumped: true,
      exitCode: 0,
    });
    expect(JSON.parse(readFileSync(path, 'utf8')).version).toBe('0.1.1');
  });

  it('restores package.json version when wxt zip fails or throws', async () => {
    const { dir, path } = createTempPackageJson('0.1.5');
    const originalRaw = readFileSync(path, 'utf8');

    const failResult = await runBuild({
      rootDir: dir,
      packageJsonPath: path,
      argv: [],
      env: {},
      executor: vi.fn(async () => ({ code: 1, signal: null })),
    });

    expect(failResult.exitCode).toBe(1);
    expect(failResult.bumped).toBe(false);
    expect(readFileSync(path, 'utf8')).toBe(originalRaw);

    await expect(
      runBuild({
        rootDir: dir,
        packageJsonPath: path,
        argv: [],
        env: {},
        executor: vi.fn(async () => {
          throw new Error('spawn failed');
        }),
      }),
    ).rejects.toThrow('spawn failed');
    expect(readFileSync(path, 'utf8')).toBe(originalRaw);
  });

  it('keeps package.json untouched when --no-bump is passed', async () => {
    const { dir, path } = createTempPackageJson('0.1.5');
    const originalRaw = readFileSync(path, 'utf8');

    const result = await runBuild({
      rootDir: dir,
      packageJsonPath: path,
      argv: ['--no-bump'],
      env: {},
      executor: vi.fn(async () => ({ code: 0, signal: null })),
    });

    expect(result).toEqual({
      previousVersion: '0.1.5',
      version: '0.1.5',
      bumped: false,
      exitCode: 0,
    });
    expect(readFileSync(path, 'utf8')).toBe(originalRaw);
  });

  it('keeps BRAND_CONFIG.version synchronized with package.json', () => {
    expect(BRAND_CONFIG.version).toBe(pkg.version);
  });
});
