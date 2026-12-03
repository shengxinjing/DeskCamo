import { spawn } from 'node:child_process';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(SCRIPT_DIR, '..');
const DEFAULT_PACKAGE_JSON_PATH = join(ROOT_DIR, 'package.json');
const CHROME_VERSION_SEGMENT_MAX = 65535;

/**
 * Increment the last numeric dot-separated segment of a Chrome MV3 version string.
 * Examples: "0.1.0" -> "0.1.1", "0.1.9" -> "0.1.10", "1.2.3.4" -> "1.2.3.5".
 */
export function bumpLastVersionSegment(version) {
  if (typeof version !== 'string') {
    throw new Error(`Invalid version: expected a string, got ${typeof version}.`);
  }
  const trimmed = version.trim();
  if (!/^\d+(?:\.\d+){0,3}$/.test(trimmed)) {
    throw new Error(
      `Invalid extension version "${version}". Expected 1 to 4 dot-separated non-negative integers (e.g. "0.1.0").`,
    );
  }
  const parts = trimmed.split('.');
  const lastIndex = parts.length - 1;
  const nextLast = Number.parseInt(parts[lastIndex], 10) + 1;
  if (nextLast > CHROME_VERSION_SEGMENT_MAX) {
    throw new Error(
      `Cannot bump version "${version}": Chrome Manifest V3 limits each version segment to ${CHROME_VERSION_SEGMENT_MAX}.`,
    );
  }
  parts[lastIndex] = String(nextLast);
  return parts.join('.');
}

/**
 * Update the top-level "version" field inside raw package.json text while
 * preserving existing indentation, key order, and line endings.
 */
export function replacePackageJsonVersion(rawText, nextVersion) {
  const parsed = JSON.parse(rawText);
  const currentVersion = parsed.version;
  if (typeof currentVersion !== 'string') {
    throw new Error('package.json is missing a string "version" field.');
  }

  const pattern = /^([ \t]*"version"\s*:\s*")([^"]+)(")/m;
  const match = rawText.match(pattern);
  if (!match || match[2] !== currentVersion) {
    throw new Error('Could not locate top-level "version" field in package.json.');
  }

  const updated = rawText.replace(pattern, `$1${nextVersion}$3`);
  const reparsed = JSON.parse(updated);
  if (reparsed.version !== nextVersion) {
    throw new Error('Failed to verify updated version in package.json.');
  }

  return { currentVersion, updated };
}

/**
 * Parse CLI arguments for scripts/build.mjs and separate --no-bump from args forwarded to wxt zip.
 */
export function parseBuildArgs(argv, env = process.env) {
  let shouldBump = !(env.DESKCAMO_NO_BUMP === '1' || env.DESKCAMO_NO_BUMP === 'true');
  const wxtArgs = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--' && wxtArgs.length === 0) {
      continue;
    }
    if (arg === '--no-bump') {
      shouldBump = false;
      continue;
    }
    wxtArgs.push(arg);
  }

  return { shouldBump, wxtArgs };
}

function resolveWxtBin(rootDir) {
  const binName = process.platform === 'win32' ? 'wxt.cmd' : 'wxt';
  return join(rootDir, 'node_modules', '.bin', binName);
}

function runWxtZip(rootDir, wxtArgs) {
  return new Promise((resolveExit, reject) => {
    const child = spawn(resolveWxtBin(rootDir), ['zip', ...wxtArgs], {
      cwd: rootDir,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });

    const forwardSignal = (signal) => {
      if (!child.killed) {
        child.kill(signal);
      }
    };

    process.on('SIGINT', forwardSignal);
    process.on('SIGTERM', forwardSignal);

    const cleanup = () => {
      process.off('SIGINT', forwardSignal);
      process.off('SIGTERM', forwardSignal);
    };

    child.on('error', (error) => {
      cleanup();
      reject(error);
    });

    child.on('close', (code, signal) => {
      cleanup();
      resolveExit({ code, signal });
    });
  });
}

export async function runBuild({
  rootDir = ROOT_DIR,
  packageJsonPath = DEFAULT_PACKAGE_JSON_PATH,
  argv = process.argv.slice(2),
  env = process.env,
  executor = runWxtZip,
} = {}) {
  const { shouldBump, wxtArgs } = parseBuildArgs(argv, env);
  const originalRaw = readFileSync(packageJsonPath, 'utf8');
  const parsed = JSON.parse(originalRaw);
  const currentVersion = parsed.version;

  let nextVersion = currentVersion;
  let bumped = false;

  if (shouldBump) {
    nextVersion = bumpLastVersionSegment(currentVersion);
    const { updated } = replacePackageJsonVersion(originalRaw, nextVersion);
    writeFileSync(packageJsonPath, updated, 'utf8');
    bumped = true;
    console.log(`[build] Version bumped: ${currentVersion} -> ${nextVersion}`);
  } else {
    console.log(`[build] Version unchanged (--no-bump): ${currentVersion}`);
  }

  let succeeded = false;
  try {
    const result = await executor(rootDir, wxtArgs);
    if (result.code === 0 && !result.signal) {
      succeeded = true;
      return {
        previousVersion: currentVersion,
        version: nextVersion,
        bumped,
        exitCode: 0,
      };
    }
    return {
      previousVersion: currentVersion,
      version: currentVersion,
      bumped: false,
      exitCode: typeof result.code === 'number' && result.code !== 0 ? result.code : 1,
    };
  } finally {
    if (bumped && !succeeded) {
      writeFileSync(packageJsonPath, originalRaw, 'utf8');
      console.error(
        `[build] Build failed; restored package.json version to ${currentVersion}.`,
      );
    }
  }
}

function isMainModule() {
  if (!process.argv[1]) {
    return false;
  }
  try {
    return (
      realpathSync(process.argv[1]) ===
      realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isMainModule()) {
  runBuild()
    .then((result) => {
      if (result.exitCode !== 0) {
        process.exitCode = result.exitCode;
      }
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
}
