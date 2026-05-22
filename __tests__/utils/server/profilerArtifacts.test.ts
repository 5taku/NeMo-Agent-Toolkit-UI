import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { findLatestProfilerOutputDir } from '@/utils/server/profilerArtifacts';

describe('findLatestProfilerOutputDir', () => {
  const originalRepoRoot = process.env.NAT_MONOREPO_ROOT;

  afterEach(() => {
    process.env.NAT_MONOREPO_ROOT = originalRepoRoot;
    jest.restoreAllMocks();
  });

  test('returns the newest profiler artifact directory across search roots', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'profiler-artifacts-'));
    const olderDir = path.join(tempRoot, 'outputs', 'job-old');
    const newerDir = path.join(tempRoot, 'outputs', 'job-new');

    await fs.mkdir(olderDir, { recursive: true });
    await fs.mkdir(newerDir, { recursive: true });

    const olderFile = path.join(olderDir, 'workflow_profiling_metrics.json');
    const newerFile = path.join(newerDir, 'standardized_data_all.csv');

    await fs.writeFile(olderFile, '{}', 'utf8');
    await fs.writeFile(newerFile, 'header\nvalue', 'utf8');

    const olderDate = new Date('2026-05-21T10:00:00.000Z');
    const newerDate = new Date('2026-05-22T12:00:00.000Z');

    await fs.utimes(olderFile, olderDate, olderDate);
    await fs.utimes(newerFile, newerDate, newerDate);

    const result = await findLatestProfilerOutputDir({
      searchRoots: [tempRoot],
      maxDepth: 6,
    });

    expect(result.found).toBe(true);
    expect(result.latestOutputDir?.path).toBe(newerDir);
    expect(result.latestOutputDir?.artifactFiles[0].name).toBe('standardized_data_all.csv');
  });

  test('returns not found when no profiler artifacts exist', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'profiler-artifacts-empty-'));
    await fs.mkdir(path.join(tempRoot, 'nothing-here'), { recursive: true });

    const result = await findLatestProfilerOutputDir({
      searchRoots: [tempRoot],
      maxDepth: 4,
    });

    expect(result.found).toBe(false);
    expect(result.latestOutputDir).toBeNull();
  });

  test('finds profiler outputs when the UI server cwd is the UI app directory', async () => {
    delete process.env.NAT_MONOREPO_ROOT;

    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'profiler-artifacts-cwd-'));
    const uiDir = path.join(tempRoot, 'NeMo-Agent-Toolkit-UI');
    const outputDir = path.join(tempRoot, '.tmp', 'nat_profiler_gateway_transcript');
    const artifactFile = path.join(outputDir, 'standardized_data_all.csv');

    await fs.mkdir(uiDir, { recursive: true });
    await fs.mkdir(outputDir, { recursive: true });
    await fs.writeFile(artifactFile, 'header\nvalue', 'utf8');

    jest.spyOn(process, 'cwd').mockReturnValue(uiDir);

    const result = await findLatestProfilerOutputDir();

    expect(result.found).toBe(true);
    expect(result.latestOutputDir?.path).toBe(outputDir);
    expect(result.searchRoots).toContain(path.join(tempRoot, '.tmp'));
  });
});
