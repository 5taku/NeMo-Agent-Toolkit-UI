import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

const PROFILER_ARTIFACT_FILE_NAMES = [
  'standardized_data_all.csv',
  'workflow_profiling_metrics.json',
  'workflow_profiling_report.txt',
  'inference_optimization.json',
  'prediction_trie.json',
] as const;

const SKIP_DIRECTORY_NAMES = new Set([
  '.git',
  '.next',
  'node_modules',
  'dist',
  'build',
  '__pycache__',
]);

export interface ProfilerArtifactFileInfo {
  name: string;
  path: string;
  updatedAt: string;
  updatedAtMs: number;
}

export interface LatestProfilerOutputDir {
  path: string;
  relativePath: string;
  updatedAt: string;
  updatedAtMs: number;
  artifactFiles: ProfilerArtifactFileInfo[];
}

export interface LatestProfilerOutputLookupResult {
  found: boolean;
  latestOutputDir: LatestProfilerOutputDir | null;
  searchRoots: string[];
}

function looksLikeMonorepoRoot(candidate: string): boolean {
  return (
    fsSync.existsSync(path.join(candidate, '.tmp')) ||
    fsSync.existsSync(path.join(candidate, 'nemo-agent-toolkit')) ||
    fsSync.existsSync(path.join(candidate, 'NeMo-Agent-Toolkit-UI')) ||
    fsSync.existsSync(path.join(candidate, 'configs'))
  );
}

function getRepoRoot(): string {
  if (process.env.NAT_MONOREPO_ROOT) {
    return process.env.NAT_MONOREPO_ROOT;
  }

  const cwd = process.cwd();
  const candidates = [
    cwd,
    path.resolve(cwd, '..'),
    path.resolve(cwd, '../..'),
  ];

  const resolved = candidates.find(looksLikeMonorepoRoot);
  return resolved || path.resolve(cwd, '..');
}

function getDefaultSearchRoots(): string[] {
  const repoRoot = getRepoRoot();

  return [
    path.join(repoRoot, 'nemo-agent-toolkit', '.tmp'),
    path.join(repoRoot, '.tmp'),
    path.join(repoRoot, 'nemo-agent-toolkit', 'examples'),
  ];
}

async function safeReadDir(directoryPath: string) {
  try {
    return await fs.readdir(directoryPath, { withFileTypes: true });
  } catch {
    return [];
  }
}

async function getDirectoryArtifactInfo(
  directoryPath: string,
): Promise<ProfilerArtifactFileInfo[]> {
  const entries = await safeReadDir(directoryPath);
  const artifactEntries = entries.filter(
    (entry) =>
      entry.isFile() &&
      PROFILER_ARTIFACT_FILE_NAMES.includes(
        entry.name as (typeof PROFILER_ARTIFACT_FILE_NAMES)[number],
      ),
  );

  const artifacts = await Promise.all(
    artifactEntries.map(async (entry) => {
      const artifactPath = path.join(directoryPath, entry.name);
      const stats = await fs.stat(artifactPath);

      return {
        name: entry.name,
        path: artifactPath,
        updatedAt: stats.mtime.toISOString(),
        updatedAtMs: stats.mtimeMs,
      };
    }),
  );

  return artifacts.sort((left, right) => right.updatedAtMs - left.updatedAtMs);
}

async function walkProfilerDirectories(
  directoryPath: string,
  repoRoot: string,
  maxDepth: number,
  depth = 0,
): Promise<LatestProfilerOutputDir[]> {
  if (depth > maxDepth) {
    return [];
  }

  const entries = await safeReadDir(directoryPath);
  if (entries.length === 0) {
    return [];
  }

  const artifactFiles = await getDirectoryArtifactInfo(directoryPath);
  const matches: LatestProfilerOutputDir[] = [];

  if (artifactFiles.length > 0) {
    matches.push({
      path: directoryPath,
      relativePath: path.relative(repoRoot, directoryPath) || '.',
      updatedAt: artifactFiles[0].updatedAt,
      updatedAtMs: artifactFiles[0].updatedAtMs,
      artifactFiles,
    });
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }

    if (SKIP_DIRECTORY_NAMES.has(entry.name)) {
      continue;
    }

    const childPath = path.join(directoryPath, entry.name);
    const nestedMatches = await walkProfilerDirectories(
      childPath,
      repoRoot,
      maxDepth,
      depth + 1,
    );
    matches.push(...nestedMatches);
  }

  return matches;
}

export async function findLatestProfilerOutputDir(options?: {
  searchRoots?: string[];
  maxDepth?: number;
}): Promise<LatestProfilerOutputLookupResult> {
  const repoRoot = getRepoRoot();
  const requestedRoots = options?.searchRoots?.length
    ? options.searchRoots
    : getDefaultSearchRoots();
  const searchRoots = Array.from(new Set(requestedRoots));
  const maxDepth = options?.maxDepth ?? 8;

  const candidates: LatestProfilerOutputDir[] = [];

  for (const root of searchRoots) {
    const rootMatches = await walkProfilerDirectories(root, repoRoot, maxDepth);
    candidates.push(...rootMatches);
  }

  candidates.sort((left, right) => right.updatedAtMs - left.updatedAtMs);

  return {
    found: candidates.length > 0,
    latestOutputDir: candidates[0] ?? null,
    searchRoots,
  };
}
