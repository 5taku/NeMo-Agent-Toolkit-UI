import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { resolveProfilerConcurrency } from '@/utils/server/profilerConcurrency';

describe('resolveProfilerConcurrency', () => {
  const originalRepoRoot = process.env.NAT_MONOREPO_ROOT;

  afterEach(() => {
    process.env.NAT_MONOREPO_ROOT = originalRepoRoot;
  });

  test('uses workflow_profiling_metrics concurrency analysis when available', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'profiler-concurrency-json-'));
    process.env.NAT_MONOREPO_ROOT = tempRoot;

    const outputDir = path.join(tempRoot, '.tmp', 'profile-job');
    await fs.mkdir(outputDir, { recursive: true });

    await fs.writeFile(
      path.join(outputDir, 'workflow_profiling_metrics.json'),
      JSON.stringify(
        {
          concurrency_spike_analysis: {
            concurrency_distribution: { 1: 2.5, 2: 1.4 },
            p50_concurrency: 1,
            p90_concurrency: 2,
            p95_concurrency: 3,
            p99_concurrency: 4,
            spike_threshold: 3,
            spike_intervals: [
              {
                start_time: 2.5,
                end_time: 2.9,
                concurrency: 3,
                active_uuids: ['u1', 'u2', 'u3'],
              },
            ],
            correlation_stats: {
              avg_prompt_tokens: 120.4,
              avg_total_tokens: 510.2,
            },
            average_latency_by_concurrency: {
              1: 0.18,
              3: 0.42,
            },
          },
        },
        null,
        2,
      ),
      'utf8',
    );

    const result = await resolveProfilerConcurrency();

    expect(result.fallbackUsed).toBe(false);
    expect(result.spikeThreshold).toBe(3);
    expect(result.p99Concurrency).toBe(4);
    expect(result.avgTotalTokensInSpikes).toBe(510.2);
    expect(result.averageLatencyByConcurrency).toEqual([
      { concurrency: 1, avgDurationMs: 180 },
      { concurrency: 3, avgDurationMs: 420 },
    ]);
  });

  test('falls back to csv-derived concurrency when workflow metrics are unavailable', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'profiler-concurrency-fallback-'));
    process.env.NAT_MONOREPO_ROOT = tempRoot;

    const outputDir = path.join(tempRoot, '.tmp', 'profile-job');
    await fs.mkdir(outputDir, { recursive: true });

    const csvContent = [
      'example_number,event_timestamp,event_type,llm_name,function_name,UUID,prompt_tokens,completion_tokens,total_tokens',
      '1,0.0,LLM_START,private-gemma-31b,planner_agent,uuid-1,100,,',
      '1,0.2,LLM_NEW_TOKEN,private-gemma-31b,planner_agent,uuid-1,,,',
      '1,1.0,LLM_END,private-gemma-31b,planner_agent,uuid-1,,40,140',
      '2,0.4,LLM_START,private-gemma-31b,retrieval_agent,uuid-2,60,,',
      '2,0.5,LLM_NEW_TOKEN,private-gemma-31b,retrieval_agent,uuid-2,,,',
      '2,1.1,LLM_END,private-gemma-31b,retrieval_agent,uuid-2,,20,80',
      '3,0.6,LLM_START,private-gemma-31b,draft_agent,uuid-3,80,,',
      '3,0.7,LLM_NEW_TOKEN,private-gemma-31b,draft_agent,uuid-3,,,',
      '3,1.4,LLM_END,private-gemma-31b,draft_agent,uuid-3,,30,110',
    ].join('\n');

    await fs.writeFile(
      path.join(outputDir, 'standardized_data_all.csv'),
      csvContent,
      'utf8',
    );

    const result = await resolveProfilerConcurrency();

    expect(result.fallbackUsed).toBe(true);
    expect(result.spikeThreshold).toBe(2);
    expect(result.spikeCount).toBeGreaterThan(0);
    expect(result.p90Concurrency).toBeGreaterThanOrEqual(2);
    expect(result.avgPromptTokensInSpikes).toBeGreaterThan(0);
    expect(result.averageLatencyByConcurrency.length).toBeGreaterThan(0);
  });
});
