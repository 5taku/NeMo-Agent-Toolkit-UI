import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { resolveLatestProfilerArtifact } from '@/utils/server/profilerArtifactAccess';

describe('resolveLatestProfilerArtifact', () => {
  const originalRepoRoot = process.env.NAT_MONOREPO_ROOT;

  afterEach(() => {
    process.env.NAT_MONOREPO_ROOT = originalRepoRoot;
  });

  test('resolves a discovered artifact from the latest profiler output dir', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'profiler-artifact-'));
    process.env.NAT_MONOREPO_ROOT = tempRoot;

    const outputDir = path.join(tempRoot, '.tmp', 'profile-job');
    await fs.mkdir(outputDir, { recursive: true });
    await fs.writeFile(
      path.join(outputDir, 'workflow_profiling_report.txt'),
      'hello',
      'utf8',
    );

    const result = await resolveLatestProfilerArtifact('workflow_profiling_report.txt');

    expect(result).toEqual({
      name: 'workflow_profiling_report.txt',
      path: path.join(outputDir, 'workflow_profiling_report.txt'),
      contentType: 'text/plain; charset=utf-8',
    });
  });

  test('returns null when the requested artifact does not exist', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'profiler-artifact-missing-'));
    process.env.NAT_MONOREPO_ROOT = tempRoot;

    const result = await resolveLatestProfilerArtifact('workflow_profiling_report.txt');

    expect(result).toBeNull();
  });
});
