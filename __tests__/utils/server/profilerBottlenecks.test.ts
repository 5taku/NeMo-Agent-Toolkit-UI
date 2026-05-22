import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { resolveProfilerBottlenecks } from '@/utils/server/profilerBottlenecks';

describe('resolveProfilerBottlenecks', () => {
  const originalRepoRoot = process.env.NAT_MONOREPO_ROOT;

  afterEach(() => {
    process.env.NAT_MONOREPO_ROOT = originalRepoRoot;
  });

  test('uses workflow_profiling_metrics nested stack analysis when available', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'profiler-bottlenecks-json-'));
    process.env.NAT_MONOREPO_ROOT = tempRoot;

    const outputDir = path.join(tempRoot, '.tmp', 'profile-job');
    await fs.mkdir(outputDir, { recursive: true });

    await fs.writeFile(
      path.join(outputDir, 'workflow_profiling_metrics.json'),
      JSON.stringify(
        {
          nested_stack_analysis: {
            concurrency: {
              p50: 1,
              p90: 2,
              p95: 3,
              p99: 4,
            },
            top_bottlenecks: [
              {
                operation_type: 'LLM',
                operation_name: 'planner_agent',
                duration: 0.32,
                subtree_time: 0.46,
                concurrency_midpoint: 2.5,
                bottleneck_score: 0.91234,
              },
            ],
          },
        },
        null,
        2,
      ),
      'utf8',
    );

    const result = await resolveProfilerBottlenecks();

    expect(result.metricsAvailable).toBe(true);
    expect(result.fallbackUsed).toBe(false);
    expect(result.overallMaxConcurrency).toBe(4);
    expect(result.topBottlenecks).toEqual([
      {
        name: 'planner_agent',
        operationType: 'LLM',
        avgDurationMs: 460,
        p95DurationMs: null,
        bottleneckScore: 0.912,
        concurrency: 2.5,
        source: 'nested_stack_analysis',
      },
    ]);
  });

  test('falls back to step latency data when workflow metrics are unavailable', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'profiler-bottlenecks-fallback-'));
    process.env.NAT_MONOREPO_ROOT = tempRoot;

    const outputDir = path.join(tempRoot, '.tmp', 'profile-job');
    await fs.mkdir(outputDir, { recursive: true });

    const csvContent = [
      'example_number,event_timestamp,event_type,llm_name,function_name,UUID,completion_tokens,total_tokens',
      '1,0.0,LLM_START,private-gemma-31b,planner_agent,uuid-1,,',
      '1,0.1,LLM_NEW_TOKEN,private-gemma-31b,planner_agent,uuid-1,,',
      '1,0.5,LLM_END,private-gemma-31b,planner_agent,uuid-1,40,140',
      '1,0.6,LLM_START,private-gemma-31b,retrieval_agent,uuid-2,,',
      '1,0.8,LLM_END,private-gemma-31b,retrieval_agent,uuid-2,10,50',
    ].join('\n');

    await fs.writeFile(
      path.join(outputDir, 'standardized_data_all.csv'),
      csvContent,
      'utf8',
    );

    const result = await resolveProfilerBottlenecks();

    expect(result.metricsAvailable).toBe(true);
    expect(result.fallbackUsed).toBe(true);
    expect(result.topBottlenecks[0]).toEqual({
      name: 'planner_agent',
      operationType: 'STEP',
      avgDurationMs: 500,
      p95DurationMs: 500,
      bottleneckScore: 500,
      concurrency: null,
      source: 'step_fallback',
    });
    expect(result.criticalPathHint).toContain('planner_agent');
  });
});
