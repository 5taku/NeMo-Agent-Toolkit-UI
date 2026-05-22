import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { resolveProfilerSteps } from '@/utils/server/profilerSteps';

describe('resolveProfilerSteps', () => {
  const originalRepoRoot = process.env.NAT_MONOREPO_ROOT;

  afterEach(() => {
    process.env.NAT_MONOREPO_ROOT = originalRepoRoot;
  });

  test('aggregates step latency and token metrics from standardized profiler csv', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'profiler-steps-'));
    process.env.NAT_MONOREPO_ROOT = tempRoot;

    const outputDir = path.join(tempRoot, '.tmp', 'profile-job');
    await fs.mkdir(outputDir, { recursive: true });

    const csvContent = [
      'example_number,event_timestamp,event_type,llm_name,function_name,UUID,prompt_tokens,completion_tokens,total_tokens',
      '1,0.0,LLM_START,private-gemma-31b,planner_agent,uuid-1,100,,',
      '1,0.1,LLM_NEW_TOKEN,private-gemma-31b,planner_agent,uuid-1,,,',
      '1,0.3,LLM_END,private-gemma-31b,planner_agent,uuid-1,,40,140',
      '1,0.4,LLM_START,private-gemma-31b,retrieval_agent,uuid-2,50,,',
      '1,0.5,LLM_NEW_TOKEN,private-gemma-31b,retrieval_agent,uuid-2,,,',
      '1,0.8,LLM_END,private-gemma-31b,retrieval_agent,uuid-2,,20,70',
      '2,1.0,LLM_START,private-gemma-31b,planner_agent,uuid-3,90,,',
      '2,1.2,LLM_NEW_TOKEN,private-gemma-31b,planner_agent,uuid-3,,,',
      '2,1.6,LLM_END,private-gemma-31b,planner_agent,uuid-3,,60,150',
    ].join('\n');

    await fs.writeFile(
      path.join(outputDir, 'standardized_data_all.csv'),
      csvContent,
      'utf8',
    );

    const result = await resolveProfilerSteps();

    expect(result.found).toBe(true);
    expect(result.csvAvailable).toBe(true);
    expect(result.rows).toHaveLength(2);

    expect(result.rows[0]).toEqual({
      stepName: 'planner_agent',
      llmName: 'private-gemma-31b',
      calls: 2,
      workflowRuns: 2,
      avgDurationMs: 450,
      p90DurationMs: 600,
      avgCompletionTokens: 50,
      avgTotalTokens: 145,
      avgTokensPerSec: 116.67,
    });

    expect(result.rows[1]).toEqual({
      stepName: 'retrieval_agent',
      llmName: 'private-gemma-31b',
      calls: 1,
      workflowRuns: 1,
      avgDurationMs: 400,
      p90DurationMs: 400,
      avgCompletionTokens: 20,
      avgTotalTokens: 70,
      avgTokensPerSec: 50,
    });
  });
});
