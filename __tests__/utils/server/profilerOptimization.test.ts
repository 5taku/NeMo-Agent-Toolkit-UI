import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { resolveProfilerOptimization } from '@/utils/server/profilerOptimization';

describe('resolveProfilerOptimization', () => {
  const originalRepoRoot = process.env.NAT_MONOREPO_ROOT;

  afterEach(() => {
    process.env.NAT_MONOREPO_ROOT = originalRepoRoot;
  });

  test('parses inference optimization hints from profiler artifacts', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'profiler-optimization-'));
    process.env.NAT_MONOREPO_ROOT = tempRoot;

    const outputDir = path.join(tempRoot, '.tmp', 'profile-job');
    await fs.mkdir(outputDir, { recursive: true });

    await fs.writeFile(
      path.join(outputDir, 'inference_optimization.json'),
      JSON.stringify(
        {
          confidence_intervals: {
            workflow_run_time_confidence_intervals: {
              mean: 4.4,
              p90: 5.1,
              p95: 6.2,
              p99: 7.8,
            },
            llm_latency_confidence_intervals: {
              mean: 1.2,
              p90: 2.1,
              p95: 2.4,
              p99: 3.0,
            },
            throughput_estimate_confidence_interval: {
              mean: 18.1,
              p90: 16.2,
              p95: 14.8,
              p99: 12.7,
            },
          },
          common_prefixes: {
            'langchain-private-gemma-31b': {
              total_calls: 10,
              prefix_info: [
                {
                  prefix: 'System: You are a concise assistant...',
                  prefix_length: 37,
                  calls_count: 7,
                  calls_percentage: 0.7,
                },
              ],
            },
          },
          token_uniqueness: {
            'private-gemma-31b': {
              p90: 4,
              p95: 5,
              p99: 6,
            },
          },
          workflow_runtimes: {
            p90: 5.1,
            p95: 6.2,
            p99: 7.8,
          },
        },
        null,
        2,
      ),
      'utf8',
    );

    const result = await resolveProfilerOptimization();

    expect(result.metricsAvailable).toBe(true);
    expect(result.cards).toHaveLength(3);
    expect(result.cards[0]).toEqual({
      label: 'Workflow Runtime P95',
      value: 6.2,
      unit: 's',
      description: 'workflow runtime confidence interval의 p95 추정치',
    });
    expect(result.workflowRuntimeForecast).toEqual({
      p90: 5.1,
      p95: 6.2,
      p99: 7.8,
    });
    expect(result.prefixHints[0]).toMatchObject({
      group: 'langchain-private-gemma-31b',
      callsPercentage: 70,
      callsCount: 7,
    });
    expect(result.tokenUniquenessHints[0]).toEqual({
      llmName: 'private-gemma-31b',
      p90: 4,
      p95: 5,
      p99: 6,
    });
    expect(result.recommendedActions[0]).toContain('Prompt caching candidate');
  });

  test('returns empty hints when no inference optimization artifact exists', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'profiler-optimization-empty-'));
    process.env.NAT_MONOREPO_ROOT = tempRoot;

    const result = await resolveProfilerOptimization();

    expect(result.metricsAvailable).toBe(false);
    expect(result.cards).toEqual([]);
    expect(result.prefixHints).toEqual([]);
    expect(result.tokenUniquenessHints).toEqual([]);
    expect(result.recommendedActions).toEqual([]);
  });
});
