export interface BuildRunResult {
  previousVersion: string;
  version: string;
  bumped: boolean;
  exitCode: number;
}

export interface BuildExecutorResult {
  code: number | null;
  signal: NodeJS.Signals | null;
}

export interface RunBuildOptions {
  rootDir?: string;
  packageJsonPath?: string;
  argv?: string[];
  env?: Record<string, string | undefined>;
  executor?: (rootDir: string, wxtArgs: string[]) => Promise<BuildExecutorResult>;
}

export function bumpLastVersionSegment(version: string): string;
export function replacePackageJsonVersion(
  rawText: string,
  nextVersion: string,
): { currentVersion: string; updated: string };
export function parseBuildArgs(
  argv: string[],
  env?: Record<string, string | undefined>,
): { shouldBump: boolean; wxtArgs: string[] };
export function runBuild(options?: RunBuildOptions): Promise<BuildRunResult>;
