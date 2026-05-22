import {
  findLatestProfilerOutputDir,
  type LatestProfilerOutputDir,
} from '@/utils/server/profilerArtifacts';
import {
  average,
  buildDerivedLlmCallMetrics,
  readProfilerCsvRows,
  type DerivedLlmCallMetrics,
} from '@/utils/server/profilerCsv';

export type ProfilerKpiKey =
  | 'avg_ttft_ms'
  | 'avg_itl_ms'
  | 'avg_duration_ms'
  | 'avg_tokens_per_sec'
  | 'total_llm_calls'
  | 'total_workflow_runs';

export interface ProfilerKpiCard {
  key: ProfilerKpiKey;
  label: string;
  description: string;
  unit: string;
  value: number | null;
  source: 'standardized_data_all.csv' | 'unavailable';
}

export interface ProfilerSummaryResponse {
  found: boolean;
  latestOutputDir: LatestProfilerOutputDir | null;
  csvAvailable: boolean;
  kpis: ProfilerKpiCard[];
}

function createUnavailableKpis(): ProfilerKpiCard[] {
  return [
    {
      key: 'avg_ttft_ms',
      label: 'Avg TTFT',
      description: 'LLM call 평균 time-to-first-token',
      unit: 'ms',
      value: null,
      source: 'unavailable',
    },
    {
      key: 'avg_itl_ms',
      label: 'Avg ITL',
      description: 'LLM call 평균 inter-token latency',
      unit: 'ms',
      value: null,
      source: 'unavailable',
    },
    {
      key: 'avg_duration_ms',
      label: 'Avg Duration',
      description: 'LLM call 평균 실행 시간',
      unit: 'ms',
      value: null,
      source: 'unavailable',
    },
    {
      key: 'avg_tokens_per_sec',
      label: 'Avg TPS',
      description: 'LLM call 평균 tokens per second',
      unit: 'tok/s',
      value: null,
      source: 'unavailable',
    },
    {
      key: 'total_llm_calls',
      label: 'Total LLM Calls',
      description: '프로파일된 전체 LLM 호출 수',
      unit: 'count',
      value: null,
      source: 'unavailable',
    },
    {
      key: 'total_workflow_runs',
      label: 'Total Workflow Runs',
      description: '프로파일된 전체 workflow 실행 수',
      unit: 'count',
      value: null,
      source: 'unavailable',
    },
  ];
}

function buildKpisFromDerivedMetrics(
  derivedMetrics: DerivedLlmCallMetrics[],
): ProfilerKpiCard[] {
  const avgTtftMs = average(derivedMetrics.map((metric) => metric.ttftSec)) ;
  const avgItlMs = average(derivedMetrics.map((metric) => metric.medianItlSec));
  const avgDurationMs = average(derivedMetrics.map((metric) => metric.durationSec));
  const avgTokensPerSec = average(derivedMetrics.map((metric) => metric.tokensPerSec));
  const workflowRuns = new Set(derivedMetrics.map((metric) => metric.exampleNumber));

  return [
    {
      key: 'avg_ttft_ms',
      label: 'Avg TTFT',
      description: 'LLM call 평균 time-to-first-token',
      unit: 'ms',
      value: avgTtftMs === null ? null : Math.round(avgTtftMs * 1000 * 100) / 100,
      source: 'standardized_data_all.csv',
    },
    {
      key: 'avg_itl_ms',
      label: 'Avg ITL',
      description: 'LLM call 평균 inter-token latency',
      unit: 'ms',
      value: avgItlMs === null ? null : Math.round(avgItlMs * 1000 * 100) / 100,
      source: 'standardized_data_all.csv',
    },
    {
      key: 'avg_duration_ms',
      label: 'Avg Duration',
      description: 'LLM call 평균 실행 시간',
      unit: 'ms',
      value: avgDurationMs === null ? null : Math.round(avgDurationMs * 1000 * 100) / 100,
      source: 'standardized_data_all.csv',
    },
    {
      key: 'avg_tokens_per_sec',
      label: 'Avg TPS',
      description: 'LLM call 평균 tokens per second',
      unit: 'tok/s',
      value: avgTokensPerSec === null ? null : Math.round(avgTokensPerSec * 100) / 100,
      source: 'standardized_data_all.csv',
    },
    {
      key: 'total_llm_calls',
      label: 'Total LLM Calls',
      description: '프로파일된 전체 LLM 호출 수',
      unit: 'count',
      value: derivedMetrics.length,
      source: 'standardized_data_all.csv',
    },
    {
      key: 'total_workflow_runs',
      label: 'Total Workflow Runs',
      description: '프로파일된 전체 workflow 실행 수',
      unit: 'count',
      value: workflowRuns.size,
      source: 'standardized_data_all.csv',
    },
  ];
}

export async function resolveProfilerSummary(): Promise<ProfilerSummaryResponse> {
  const latest = await findLatestProfilerOutputDir();
  const parsedRows = await readProfilerCsvRows(latest.latestOutputDir);

  if (!latest.found || parsedRows.length === 0) {
    return {
      found: latest.found,
      latestOutputDir: latest.latestOutputDir,
      csvAvailable: false,
      kpis: createUnavailableKpis(),
    };
  }

  const derivedMetrics = buildDerivedLlmCallMetrics(parsedRows);

  return {
    found: latest.found,
    latestOutputDir: latest.latestOutputDir,
    csvAvailable: true,
    kpis:
      derivedMetrics.length > 0
        ? buildKpisFromDerivedMetrics(derivedMetrics)
        : createUnavailableKpis().map((kpi) => ({
            ...kpi,
            source: 'standardized_data_all.csv' as const,
          })),
  };
}
