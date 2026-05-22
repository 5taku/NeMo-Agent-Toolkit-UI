import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { resolveProfilerSummary } from '@/utils/server/profilerSummary';

describe('resolveProfilerSummary', () => {
  const originalRepoRoot = process.env.NAT_MONOREPO_ROOT;

  afterEach(() => {
    process.env.NAT_MONOREPO_ROOT = originalRepoRoot;
  });

  test('computes six KPI cards from standardized profiler csv', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'profiler-summary-'));
    process.env.NAT_MONOREPO_ROOT = tempRoot;

    const outputDir = path.join(tempRoot, '.tmp', 'profile-job');
    await fs.mkdir(outputDir, { recursive: true });

    const csvContent = [
      'example_number,event_timestamp,event_type,llm_name',
      '1,0.0,LLM_START,private_gateway_llm',
      '1,0.1,LLM_NEW_TOKEN,private_gateway_llm',
      '1,0.2,LLM_NEW_TOKEN,private_gateway_llm',
      '1,0.5,LLM_END,private_gateway_llm',
      '2,1.0,LLM_START,private_gateway_llm',
      '2,1.2,LLM_NEW_TOKEN,private_gateway_llm',
      '2,1.6,LLM_END,private_gateway_llm',
    ].join('\n');

    await fs.writeFile(
      path.join(outputDir, 'standardized_data_all.csv'),
      csvContent,
      'utf8',
    );

    const summary = await resolveProfilerSummary();
    const kpiByKey = Object.fromEntries(summary.kpis.map((kpi) => [kpi.key, kpi]));

    expect(summary.found).toBe(true);
    expect(summary.csvAvailable).toBe(true);
    expect(kpiByKey.avg_ttft_ms.value).toBe(150);
    expect(kpiByKey.avg_itl_ms.value).toBe(100);
    expect(kpiByKey.avg_duration_ms.value).toBe(550);
    expect(kpiByKey.avg_tokens_per_sec.value).toBe(2.83);
    expect(kpiByKey.total_llm_calls.value).toBe(2);
    expect(kpiByKey.total_workflow_runs.value).toBe(2);
  });

  test('returns unavailable KPI values when no profiler csv exists', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'profiler-summary-empty-'));
    process.env.NAT_MONOREPO_ROOT = tempRoot;

    const summary = await resolveProfilerSummary();

    expect(summary.found).toBe(false);
    expect(summary.csvAvailable).toBe(false);
    expect(summary.kpis).toHaveLength(6);
    expect(summary.kpis.every((kpi) => kpi.value === null)).toBe(true);
  });
});
