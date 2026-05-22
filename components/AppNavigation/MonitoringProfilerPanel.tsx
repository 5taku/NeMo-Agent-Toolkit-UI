'use client';

import {
  IconDatabase,
  IconFileDescription,
  IconHierarchy3,
  IconClockHour4,
  IconRefresh,
  IconSparkles,
} from '@tabler/icons-react';
import { useEffect, useState } from 'react';

interface ProfilerArtifactFileInfo {
  name: string;
  path: string;
  updatedAt: string;
  updatedAtMs: number;
}

interface LatestProfilerOutputDir {
  path: string;
  relativePath: string;
  updatedAt: string;
  updatedAtMs: number;
  artifactFiles: ProfilerArtifactFileInfo[];
}

interface LatestProfilerOutputLookupResult {
  found: boolean;
  latestOutputDir: LatestProfilerOutputDir | null;
  searchRoots: string[];
}

interface ProfilerKpiCard {
  key: string;
  label: string;
  description: string;
  unit: string;
  value: number | null;
  source: 'standardized_data_all.csv' | 'unavailable';
}

interface ProfilerSummaryResponse {
  found: boolean;
  latestOutputDir: LatestProfilerOutputDir | null;
  csvAvailable: boolean;
  kpis: ProfilerKpiCard[];
}

interface ProfilerStepRow {
  stepName: string;
  llmName: string;
  calls: number;
  workflowRuns: number;
  avgDurationMs: number | null;
  p90DurationMs: number | null;
  avgCompletionTokens: number | null;
  avgTotalTokens: number | null;
  avgTokensPerSec: number | null;
}

interface ProfilerStepsResponse {
  found: boolean;
  latestOutputDir: LatestProfilerOutputDir | null;
  csvAvailable: boolean;
  rows: ProfilerStepRow[];
}

interface ProfilerBottleneckItem {
  name: string;
  operationType: 'LLM' | 'TOOL' | 'STEP';
  avgDurationMs: number | null;
  p95DurationMs: number | null;
  bottleneckScore: number | null;
  concurrency: number | null;
  source: 'nested_stack_analysis' | 'simple_stack_analysis' | 'step_fallback';
}

interface ProfilerBottleneckResponse {
  found: boolean;
  latestOutputDir: LatestProfilerOutputDir | null;
  metricsAvailable: boolean;
  fallbackUsed: boolean;
  overallMaxConcurrency: number | null;
  criticalPathHint: string | null;
  topBottlenecks: ProfilerBottleneckItem[];
}

interface ProfilerConcurrencySpikeInterval {
  startTimeSec: number;
  endTimeSec: number;
  concurrency: number;
  activeUuids: string[];
}

interface ProfilerLatencyByConcurrency {
  concurrency: number;
  avgDurationMs: number;
}

interface ProfilerConcurrencyResponse {
  found: boolean;
  latestOutputDir: LatestProfilerOutputDir | null;
  metricsAvailable: boolean;
  fallbackUsed: boolean;
  spikeThreshold: number;
  p50Concurrency: number;
  p90Concurrency: number;
  p95Concurrency: number;
  p99Concurrency: number;
  spikeCount: number;
  avgPromptTokensInSpikes: number | null;
  avgTotalTokensInSpikes: number | null;
  spikeIntervals: ProfilerConcurrencySpikeInterval[];
  averageLatencyByConcurrency: ProfilerLatencyByConcurrency[];
}

interface ProfilerOptimizationCard {
  label: string;
  value: number | null;
  unit: string;
  description: string;
}

interface ProfilerPrefixHint {
  group: string;
  totalCalls: number | null;
  prefix: string;
  prefixLength: number | null;
  callsCount: number | null;
  callsPercentage: number | null;
}

interface ProfilerTokenUniquenessHint {
  llmName: string;
  p90: number | null;
  p95: number | null;
  p99: number | null;
}

interface ProfilerOptimizationResponse {
  found: boolean;
  latestOutputDir: LatestProfilerOutputDir | null;
  metricsAvailable: boolean;
  cards: ProfilerOptimizationCard[];
  workflowRuntimeForecast: {
    p90: number | null;
    p95: number | null;
    p99: number | null;
  };
  prefixHints: ProfilerPrefixHint[];
  tokenUniquenessHints: ProfilerTokenUniquenessHint[];
  recommendedActions: string[];
}

const FALLBACK_KPIS: ProfilerKpiCard[] = [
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

const ARTIFACT_COPY = {
  'standardized_data_all.csv': {
    label: 'Standardized CSV',
    description: 'LLM/tool 호출의 표준화된 raw profiler 행 데이터입니다.',
  },
  'workflow_profiling_metrics.json': {
    label: 'Workflow Metrics',
    description: 'bottleneck, concurrency, nested/simple stack 분석 결과 JSON입니다.',
  },
  'workflow_profiling_report.txt': {
    label: 'Workflow Report',
    description: '사람이 읽기 쉬운 profiler 텍스트 리포트입니다.',
  },
  'inference_optimization.json': {
    label: 'Optimization Metrics',
    description: 'caching, token uniqueness, runtime forecast 같은 최적화 신호입니다.',
  },
  'prediction_trie.json': {
    label: 'Prediction Trie',
    description: 'Dynamo routing hint와 sensitivity 분석에 쓰이는 prediction trie입니다.',
  },
} as const;

function formatTimestamp(value?: string): string {
  if (!value) {
    return '-';
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '-';
  }

  return new Intl.DateTimeFormat('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function artifactLinkFor(name: string): string {
  return `/api/monitoring/profiler/artifact?name=${encodeURIComponent(name)}`;
}

export function MonitoringProfilerPanel() {
  const [data, setData] = useState<LatestProfilerOutputLookupResult | null>(null);
  const [summary, setSummary] = useState<ProfilerSummaryResponse | null>(null);
  const [steps, setSteps] = useState<ProfilerStepsResponse | null>(null);
  const [bottlenecks, setBottlenecks] = useState<ProfilerBottleneckResponse | null>(null);
  const [concurrency, setConcurrency] = useState<ProfilerConcurrencyResponse | null>(null);
  const [optimization, setOptimization] = useState<ProfilerOptimizationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setError(null);

      try {
        const [
          latestResponse,
          summaryResponse,
          stepsResponse,
          bottlenecksResponse,
          concurrencyResponse,
          optimizationResponse,
        ] = await Promise.all([
          fetch('/api/monitoring/profiler/latest'),
          fetch('/api/monitoring/profiler/summary'),
          fetch('/api/monitoring/profiler/steps'),
          fetch('/api/monitoring/profiler/bottlenecks'),
          fetch('/api/monitoring/profiler/concurrency'),
          fetch('/api/monitoring/profiler/optimization'),
        ]);
        const latestPayload = await latestResponse.json();
        const summaryPayload = await summaryResponse.json();
        const stepsPayload = await stepsResponse.json();
        const bottlenecksPayload = await bottlenecksResponse.json();
        const concurrencyPayload = await concurrencyResponse.json();
        const optimizationPayload = await optimizationResponse.json();

        if (!latestResponse.ok) {
          throw new Error(
            latestPayload?.error || 'Failed to load profiler output directory.',
          );
        }

        if (!summaryResponse.ok) {
          throw new Error(
            summaryPayload?.error || 'Failed to load profiler summary.',
          );
        }

        if (!stepsResponse.ok) {
          throw new Error(
            stepsPayload?.error || 'Failed to load profiler step metrics.',
          );
        }

        if (!bottlenecksResponse.ok) {
          throw new Error(
            bottlenecksPayload?.error || 'Failed to load profiler bottleneck summary.',
          );
        }

        if (!concurrencyResponse.ok) {
          throw new Error(
            concurrencyPayload?.error || 'Failed to load profiler concurrency summary.',
          );
        }

        if (!optimizationResponse.ok) {
          throw new Error(
            optimizationPayload?.error || 'Failed to load profiler optimization hints.',
          );
        }

        if (!cancelled) {
          setData(latestPayload);
          setSummary(summaryPayload);
          setSteps(stepsPayload);
          setBottlenecks(bottlenecksPayload);
          setConcurrency(concurrencyPayload);
          setOptimization(optimizationPayload);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'Failed to load profiler output directory.',
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    load();

    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const kpis = summary?.kpis ?? FALLBACK_KPIS;
  const stepRows = steps?.rows ?? [];
  const bottleneckItems = bottlenecks?.topBottlenecks ?? [];
  const concurrencySpikes = concurrency?.spikeIntervals ?? [];
  const latencyByConcurrency = concurrency?.averageLatencyByConcurrency ?? [];
  const optimizationCards = optimization?.cards ?? [];
  const prefixHints = optimization?.prefixHints ?? [];
  const tokenHints = optimization?.tokenUniquenessHints ?? [];
  const recommendedActions = optimization?.recommendedActions ?? [];
  const latestOutputDir = data?.latestOutputDir ?? summary?.latestOutputDir ?? null;
  const hasProfilerData = Boolean(data?.found && latestOutputDir);
  const artifactCount = latestOutputDir?.artifactFiles.length ?? 0;

  const sourceStatus = error
    ? 'API error'
    : loading
      ? 'Loading source'
      : hasProfilerData
        ? 'Source connected'
        : 'No artifacts yet';

  const iconForKpi = (key: string) => {
    if (key.includes('duration') || key.includes('ttft') || key.includes('itl')) {
      return <IconClockHour4 size={18} />;
    }

    if (key.includes('total')) {
      return <IconHierarchy3 size={18} />;
    }

    return <IconSparkles size={18} />;
  };

  const formatKpiValue = (kpi: ProfilerKpiCard) => {
    if (loading) {
      return '조회 중';
    }

    if (kpi.value === null) {
      return '-';
    }

    if (kpi.unit === 'count') {
      return kpi.value.toLocaleString('ko-KR');
    }

    if (kpi.unit === 'ms') {
      return `${kpi.value.toLocaleString('ko-KR')} ms`;
    }

    if (kpi.unit === 'tok/s') {
      return `${kpi.value.toLocaleString('ko-KR')} tok/s`;
    }

    return kpi.value.toLocaleString('ko-KR');
  };

  const formatTableValue = (value: number | null, suffix?: string) => {
    if (loading) {
      return '조회 중';
    }

    if (value === null) {
      return '-';
    }

    const rendered = value.toLocaleString('ko-KR');
    return suffix ? `${rendered} ${suffix}` : rendered;
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="overflow-hidden rounded-[28px] border border-white/10 bg-[#18191d] shadow-[0_20px_60px_rgba(0,0,0,0.2)]">
        <div className="bg-[radial-gradient(circle_at_top_left,_rgba(52,211,153,0.16),_transparent_32%),linear-gradient(135deg,_rgba(255,255,255,0.03),_transparent_55%)] p-6">
          <div className="flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
            <div className="max-w-3xl">
              <div className="flex flex-wrap items-center gap-3">
                <span className="rounded-full border border-emerald-400/20 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.22em] text-emerald-200">
                  Profiler Source
                </span>
                <span className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                  {sourceStatus}
                </span>
              </div>
              <h2 className="mt-4 text-2xl font-semibold tracking-tight text-white">
                Latest NAT profiler artifact overview
              </h2>
              <p className="mt-3 text-sm leading-7 text-zinc-300">
                현재 화면은 가장 최근 profiler output directory를 기준으로 KPI, 병목,
                concurrency, optimization 힌트를 집계합니다.
              </p>

              <div className="mt-4 flex flex-wrap gap-2">
                <span className="rounded-full border border-white/10 bg-black/20 px-3 py-2 text-xs text-zinc-300">
                  {hasProfilerData
                    ? latestOutputDir?.relativePath
                    : 'No active profiler directory'}
                </span>
                <span className="rounded-full border border-white/10 bg-black/20 px-3 py-2 text-xs text-zinc-300">
                  Last updated {formatTimestamp(latestOutputDir?.updatedAt)}
                </span>
                <span className="rounded-full border border-white/10 bg-black/20 px-3 py-2 text-xs text-zinc-300">
                  Artifacts {artifactCount.toLocaleString('ko-KR')}
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-3 xl:min-w-[280px]">
              <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-1">
                <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
                  <div className="flex items-center gap-2 text-emerald-200">
                    <IconDatabase size={16} />
                    <span className="text-[11px] uppercase tracking-[0.18em] text-zinc-500">
                      Data Status
                    </span>
                  </div>
                  <p className="mt-3 text-sm font-medium text-white">{sourceStatus}</p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
                  <div className="flex items-center gap-2 text-emerald-200">
                    <IconFileDescription size={16} />
                    <span className="text-[11px] uppercase tracking-[0.18em] text-zinc-500">
                      Artifact Count
                    </span>
                  </div>
                  <p className="mt-3 text-sm font-medium text-white">
                    {artifactCount.toLocaleString('ko-KR')}
                  </p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
                  <div className="flex items-center gap-2 text-emerald-200">
                    <IconClockHour4 size={16} />
                    <span className="text-[11px] uppercase tracking-[0.18em] text-zinc-500">
                      Search Roots
                    </span>
                  </div>
                  <p className="mt-3 text-sm font-medium text-white">
                    {(data?.searchRoots.length ?? 0).toLocaleString('ko-KR')}
                  </p>
                </div>
              </div>

              <button
                className="inline-flex items-center justify-center gap-2 rounded-full border border-white/10 bg-black/20 px-4 py-3 text-sm font-medium text-zinc-200 transition hover:border-emerald-400/30 hover:bg-emerald-500/10 hover:text-white"
                onClick={() => setReloadToken((value) => value + 1)}
                type="button"
              >
                <IconRefresh size={16} />
                Refresh profiler data
              </button>
            </div>
          </div>
        </div>
      </section>

      {error ? (
        <section className="rounded-[28px] border border-rose-400/20 bg-rose-500/10 p-5 text-sm text-rose-100">
          <p className="text-xs uppercase tracking-[0.18em] text-rose-200/80">
            Profiler API Error
          </p>
          <p className="mt-3 text-base font-semibold">
            profiler 데이터를 불러오지 못했습니다.
          </p>
          <p className="mt-2 leading-6 text-rose-100/85">
            {error}
          </p>
          <div className="mt-4 space-y-2 text-xs text-rose-100/80">
            {data?.searchRoots?.map((root) => (
              <p key={root} className="break-all">
                {root}
              </p>
            ))}
          </div>
        </section>
      ) : null}

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {kpis.map((kpi) => (
          <div
            key={kpi.key}
            className="rounded-3xl border border-white/10 bg-[#18191d] p-5 text-sm text-zinc-300"
          >
            <div className="flex items-center gap-3 text-emerald-200">
              {iconForKpi(kpi.key)}
              <span className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                {kpi.label}
              </span>
            </div>
            <p className="mt-4 text-2xl font-semibold text-white">
              {formatKpiValue(kpi)}
            </p>
            <p className="mt-2 leading-6 text-zinc-400">
              {kpi.description}
            </p>
            <p className="mt-3 text-[11px] uppercase tracking-[0.18em] text-zinc-500">
              {kpi.source === 'standardized_data_all.csv'
                ? 'Source: standardized_data_all.csv'
                : 'Source unavailable'}
            </p>
          </div>
        ))}
      </section>

      <section className="rounded-[28px] border border-white/10 bg-[#18191d] p-6 shadow-[0_20px_60px_rgba(0,0,0,0.2)]">
        <div className="flex flex-col gap-2">
          <h2 className="text-xl font-semibold text-white">Step Latency &amp; Tokens</h2>
          <p className="text-sm text-zinc-400">
            `standardized_data_all.csv`의 LLM call을 step 단위로 묶어, 어떤 함수가 오래 걸리고 토큰을 많이 쓰는지 먼저 확인하는 표입니다.
          </p>
        </div>

        {loading ? (
          <div className="mt-5 rounded-3xl border border-white/10 bg-black/20 px-4 py-8 text-sm text-zinc-400">
            step latency/tokens 표를 준비하는 중입니다.
          </div>
        ) : stepRows.length > 0 ? (
          <div className="mt-5 overflow-hidden rounded-3xl border border-white/10 bg-black/20">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-white/10 text-sm text-zinc-200">
                <thead className="bg-white/[0.03] text-left text-[11px] uppercase tracking-[0.18em] text-zinc-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Step</th>
                    <th className="px-4 py-3 font-medium">LLM</th>
                    <th className="px-4 py-3 font-medium">Calls</th>
                    <th className="px-4 py-3 font-medium">Runs</th>
                    <th className="px-4 py-3 font-medium">Avg Duration</th>
                    <th className="px-4 py-3 font-medium">P90 Duration</th>
                    <th className="px-4 py-3 font-medium">Avg Completion</th>
                    <th className="px-4 py-3 font-medium">Avg Total</th>
                    <th className="px-4 py-3 font-medium">Avg TPS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {stepRows.map((row) => (
                    <tr key={`${row.stepName}-${row.llmName}`} className="align-top">
                      <td className="px-4 py-4">
                        <div className="font-medium text-white">{row.stepName}</div>
                      </td>
                      <td className="px-4 py-4">
                        <span className="inline-flex rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-100">
                          {row.llmName}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-zinc-300">
                        {row.calls.toLocaleString('ko-KR')}
                      </td>
                      <td className="px-4 py-4 text-zinc-300">
                        {row.workflowRuns.toLocaleString('ko-KR')}
                      </td>
                      <td className="px-4 py-4 text-zinc-300">
                        {formatTableValue(row.avgDurationMs, 'ms')}
                      </td>
                      <td className="px-4 py-4 text-zinc-300">
                        {formatTableValue(row.p90DurationMs, 'ms')}
                      </td>
                      <td className="px-4 py-4 text-zinc-300">
                        {formatTableValue(row.avgCompletionTokens)}
                      </td>
                      <td className="px-4 py-4 text-zinc-300">
                        {formatTableValue(row.avgTotalTokens)}
                      </td>
                      <td className="px-4 py-4 text-zinc-300">
                        {formatTableValue(row.avgTokensPerSec, 'tok/s')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="mt-5 rounded-3xl border border-dashed border-white/10 bg-black/20 px-4 py-8">
            <p className="text-base font-semibold text-white">
              아직 step 집계에 사용할 profiler CSV가 없습니다.
            </p>
            <p className="mt-2 text-sm leading-6 text-zinc-400">
              profiler 결과가 생기면 이 영역에 함수별 latency, tokens, TPS가 표시됩니다.
            </p>
            <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.02] px-4 py-3 text-xs leading-6 text-zinc-500">
              먼저 profiler batch를 한 번 실행해서 `standardized_data_all.csv`를
              생성하면 이 표부터 채워집니다.
            </div>
          </div>
        )}
      </section>

      <section className="rounded-[28px] border border-white/10 bg-[#18191d] p-6 shadow-[0_20px_60px_rgba(0,0,0,0.2)]">
        <div className="flex flex-col gap-2">
          <h2 className="text-xl font-semibold text-white">Bottleneck Summary</h2>
          <p className="text-sm text-zinc-400">
            nested/simple stack analysis가 있으면 그 결과를 우선 보여주고, 없으면 현재 step latency 데이터로 가장 느린 지점을 요약합니다.
          </p>
        </div>

        {loading ? (
          <div className="mt-5 rounded-3xl border border-white/10 bg-black/20 px-4 py-8 text-sm text-zinc-400">
            bottleneck summary를 준비하는 중입니다.
          </div>
        ) : bottleneckItems.length > 0 ? (
          <div className="mt-5 space-y-4">
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                  Critical Path Hint
                </p>
                <p className="mt-3 text-base leading-7 text-white">
                  {bottlenecks?.criticalPathHint || '-'}
                </p>
                <p className="mt-3 text-xs text-zinc-500">
                  {bottlenecks?.fallbackUsed
                    ? 'Source: step fallback'
                    : bottleneckItems[0]?.source || '-'}
                </p>
              </div>
              <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                  Overall Concurrency
                </p>
                <p className="mt-3 text-2xl font-semibold text-white">
                  {formatTableValue(bottlenecks?.overallMaxConcurrency ?? null)}
                </p>
                <p className="mt-2 text-sm leading-6 text-zinc-400">
                  nested/simple stack 결과가 있으면 profiler가 계산한 concurrency를, 없으면 아직 집계 불가 상태를 보여줍니다.
                </p>
              </div>
            </div>

            <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
              <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                Top Bottlenecks
              </p>
              <div className="mt-4 space-y-3">
                {bottleneckItems.map((item, index) => (
                  <div
                    key={`${item.name}-${item.source}-${index}`}
                    className="rounded-2xl border border-white/10 bg-white/[0.02] p-4"
                  >
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-emerald-500/15 px-2 text-xs font-semibold text-emerald-200">
                            {index + 1}
                          </span>
                          <span className="font-medium text-white">{item.name}</span>
                          <span className="inline-flex rounded-full border border-white/10 px-2.5 py-1 text-[11px] uppercase tracking-[0.16em] text-zinc-400">
                            {item.operationType}
                          </span>
                        </div>
                        <p className="mt-2 text-xs uppercase tracking-[0.16em] text-zinc-500">
                          {item.source}
                        </p>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <div>
                          <p className="text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                            Avg Duration
                          </p>
                          <p className="mt-1 text-sm text-zinc-200">
                            {formatTableValue(item.avgDurationMs, 'ms')}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                            P95 Duration
                          </p>
                          <p className="mt-1 text-sm text-zinc-200">
                            {formatTableValue(item.p95DurationMs, 'ms')}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                            Score
                          </p>
                          <p className="mt-1 text-sm text-zinc-200">
                            {formatTableValue(item.bottleneckScore)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                            Concurrency
                          </p>
                          <p className="mt-1 text-sm text-zinc-200">
                            {formatTableValue(item.concurrency)}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-5 rounded-3xl border border-dashed border-white/10 bg-black/20 px-4 py-8">
            <p className="text-base font-semibold text-white">
              아직 표시할 bottleneck summary가 없습니다.
            </p>
            <p className="mt-2 text-sm leading-6 text-zinc-400">
              `workflow_profiling_metrics.json`이 생기면 profiler의 nested/simple stack 결과를, 없으면 step fallback 결과를 이 영역에 보여줍니다.
            </p>
            <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.02] px-4 py-3 text-xs leading-6 text-zinc-500">
              nested stack analysis까지 보이려면 profiler run에서
              `workflow_profiling_metrics.json`이 함께 생성돼야 합니다.
            </div>
          </div>
        )}
      </section>

      <section className="rounded-[28px] border border-white/10 bg-[#18191d] p-6 shadow-[0_20px_60px_rgba(0,0,0,0.2)]">
        <div className="flex flex-col gap-2">
          <h2 className="text-xl font-semibold text-white">Concurrency Spike Summary</h2>
          <p className="text-sm text-zinc-400">
            profiler가 계산한 concurrency spike가 있으면 그 결과를 그대로 쓰고, 없으면 현재 CSV 타임라인으로 겹치는 LLM call 구간을 추정해서 보여줍니다.
          </p>
        </div>

        {loading ? (
          <div className="mt-5 rounded-3xl border border-white/10 bg-black/20 px-4 py-8 text-sm text-zinc-400">
            concurrency spike summary를 준비하는 중입니다.
          </div>
        ) : concurrency ? (
          <div className="mt-5 space-y-4">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">P90</p>
                <p className="mt-3 text-2xl font-semibold text-white">
                  {formatTableValue(concurrency.p90Concurrency)}
                </p>
              </div>
              <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">P99</p>
                <p className="mt-3 text-2xl font-semibold text-white">
                  {formatTableValue(concurrency.p99Concurrency)}
                </p>
              </div>
              <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">Spike Count</p>
                <p className="mt-3 text-2xl font-semibold text-white">
                  {formatTableValue(concurrency.spikeCount)}
                </p>
                <p className="mt-2 text-xs text-zinc-500">
                  threshold {concurrency.spikeThreshold}
                </p>
              </div>
              <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">Spike Avg Tokens</p>
                <p className="mt-3 text-lg font-semibold text-white">
                  {formatTableValue(concurrency.avgTotalTokensInSpikes)}
                </p>
                <p className="mt-2 text-xs text-zinc-500">
                  prompt {formatTableValue(concurrency.avgPromptTokensInSpikes)}
                </p>
              </div>
            </div>

            <div className="grid gap-4 xl:grid-cols-[1.1fr,0.9fr]">
              <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                  Average Latency By Concurrency
                </p>
                {latencyByConcurrency.length > 0 ? (
                  <div className="mt-4 space-y-3">
                    {latencyByConcurrency.map((entry) => (
                      <div key={entry.concurrency}>
                        <div className="flex items-center justify-between text-sm text-zinc-300">
                          <span>Concurrency {entry.concurrency}</span>
                          <span>{formatTableValue(entry.avgDurationMs, 'ms')}</span>
                        </div>
                        <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/5">
                          <div
                            className="h-full rounded-full bg-emerald-400/80"
                            style={{
                              width: `${Math.max(
                                8,
                                Math.min(
                                  100,
                                  (entry.avgDurationMs /
                                    Math.max(
                                      ...latencyByConcurrency.map((item) => item.avgDurationMs),
                                      1,
                                    )) *
                                    100,
                                ),
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-zinc-400">
                    아직 concurrency별 latency를 계산할 데이터가 없습니다.
                  </p>
                )}
              </div>

              <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                  Spike Intervals
                </p>
                {concurrencySpikes.length > 0 ? (
                  <div className="mt-4 space-y-3">
                    {concurrencySpikes.map((spike, index) => (
                      <div
                        key={`${spike.startTimeSec}-${spike.endTimeSec}-${index}`}
                        className="rounded-2xl border border-white/10 bg-white/[0.02] p-3"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-sm font-medium text-white">
                            Spike {index + 1}
                          </span>
                          <span className="rounded-full border border-amber-400/20 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-100">
                            concurrency {spike.concurrency}
                          </span>
                        </div>
                        <p className="mt-2 text-sm text-zinc-300">
                          {spike.startTimeSec}s - {spike.endTimeSec}s
                        </p>
                        <p className="mt-2 text-xs text-zinc-500">
                          active calls {spike.activeUuids.length}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-zinc-400">
                    현재 threshold를 넘는 concurrency spike는 없습니다.
                  </p>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-5 rounded-3xl border border-dashed border-white/10 bg-black/20 px-4 py-8">
            <p className="text-base font-semibold text-white">
              아직 표시할 concurrency summary가 없습니다.
            </p>
            <p className="mt-2 text-sm leading-6 text-zinc-400">
              profiler 결과 또는 CSV 타임라인이 생기면 이 영역에 동시성 분포와 spike interval이 표시됩니다.
            </p>
            <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.02] px-4 py-3 text-xs leading-6 text-zinc-500">
              CSV만 있어도 fallback 추정치는 만들 수 있지만, spike 품질은 profiler
              metrics JSON이 있을 때 가장 좋습니다.
            </div>
          </div>
        )}
      </section>

      <section className="rounded-[28px] border border-white/10 bg-[#18191d] p-6 shadow-[0_20px_60px_rgba(0,0,0,0.2)]">
        <div className="flex flex-col gap-2">
          <h2 className="text-xl font-semibold text-white">Optimization Hints</h2>
          <p className="text-sm text-zinc-400">
            `inference_optimization.json`을 기준으로 caching 후보, runtime forecast, token uniqueness, 권장 액션을 요약하는 영역입니다.
          </p>
        </div>

        {loading ? (
          <div className="mt-5 rounded-3xl border border-white/10 bg-black/20 px-4 py-8 text-sm text-zinc-400">
            optimization hints를 준비하는 중입니다.
          </div>
        ) : optimization?.metricsAvailable ? (
          <div className="mt-5 space-y-4">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {optimizationCards.map((card) => (
                <div
                  key={card.label}
                  className="rounded-3xl border border-white/10 bg-black/20 p-4"
                >
                  <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                    {card.label}
                  </p>
                  <p className="mt-3 text-2xl font-semibold text-white">
                    {formatTableValue(card.value, card.unit)}
                  </p>
                  <p className="mt-2 text-sm leading-6 text-zinc-400">
                    {card.description}
                  </p>
                </div>
              ))}
            </div>

            <div className="grid gap-4 xl:grid-cols-[1fr,1fr]">
              <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                  Workflow Runtime Forecast
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                      P90
                    </p>
                    <p className="mt-1 text-base text-white">
                      {formatTableValue(optimization.workflowRuntimeForecast.p90, 's')}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                      P95
                    </p>
                    <p className="mt-1 text-base text-white">
                      {formatTableValue(optimization.workflowRuntimeForecast.p95, 's')}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                      P99
                    </p>
                    <p className="mt-1 text-base text-white">
                      {formatTableValue(optimization.workflowRuntimeForecast.p99, 's')}
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                  Recommended Actions
                </p>
                <div className="mt-4 space-y-3">
                  {recommendedActions.map((action) => (
                    <div
                      key={action}
                      className="rounded-2xl border border-emerald-400/10 bg-emerald-500/5 px-3 py-3 text-sm leading-6 text-zinc-200"
                    >
                      {action}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid gap-4 xl:grid-cols-[1.1fr,0.9fr]">
              <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                  Prompt Caching Candidates
                </p>
                {prefixHints.length > 0 ? (
                  <div className="mt-4 space-y-3">
                    {prefixHints.map((hint) => (
                      <div
                        key={`${hint.group}-${hint.prefix}`}
                        className="rounded-2xl border border-white/10 bg-white/[0.02] p-4"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-medium text-white">{hint.group}</span>
                          <span className="rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-100">
                            {formatTableValue(hint.callsPercentage, '%')}
                          </span>
                        </div>
                        <p className="mt-2 text-sm leading-6 text-zinc-300">
                          {hint.prefix}
                        </p>
                        <p className="mt-2 text-xs text-zinc-500">
                          calls {formatTableValue(hint.callsCount)} / total {formatTableValue(hint.totalCalls)} / len {formatTableValue(hint.prefixLength)}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-zinc-400">
                    아직 prefix caching 후보가 없습니다.
                  </p>
                )}
              </div>

              <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                  Token Uniqueness
                </p>
                {tokenHints.length > 0 ? (
                  <div className="mt-4 space-y-3">
                    {tokenHints.map((hint) => (
                      <div
                        key={hint.llmName}
                        className="rounded-2xl border border-white/10 bg-white/[0.02] p-4"
                      >
                        <div className="font-medium text-white">{hint.llmName}</div>
                        <div className="mt-3 grid gap-3 sm:grid-cols-3">
                          <div>
                            <p className="text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                              P90
                            </p>
                            <p className="mt-1 text-sm text-zinc-200">
                              {formatTableValue(hint.p90)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                              P95
                            </p>
                            <p className="mt-1 text-sm text-zinc-200">
                              {formatTableValue(hint.p95)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                              P99
                            </p>
                            <p className="mt-1 text-sm text-zinc-200">
                              {formatTableValue(hint.p99)}
                            </p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-zinc-400">
                    아직 token uniqueness forecast가 없습니다.
                  </p>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-5 rounded-3xl border border-dashed border-white/10 bg-black/20 px-4 py-8">
            <p className="text-base font-semibold text-white">
              아직 표시할 optimization hints가 없습니다.
            </p>
            <p className="mt-2 text-sm leading-6 text-zinc-400">
              `inference_optimization.json`이 생성되면 이 영역에 caching candidate, runtime forecast, token uniqueness가 표시됩니다.
            </p>
            <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.02] px-4 py-3 text-xs leading-6 text-zinc-500">
              optimization 섹션은 profiler 옵션 중 `compute_llm_metrics`,
              `workflow_runtime_forecast`, `token_uniqueness_forecast`가 켜져 있어야
              충분히 채워집니다.
            </div>
          </div>
        )}
      </section>

      <section className="rounded-[28px] border border-white/10 bg-[#18191d] p-6 shadow-[0_20px_60px_rgba(0,0,0,0.2)]">
        <div>
          <h2 className="text-xl font-semibold text-white">Profiler Output Discovery</h2>
          <p className="mt-2 text-sm text-zinc-400">
            현재 KPI 카드가 어떤 profiler output directory와 artifact를 기준으로 계산되었는지 확인하는 영역입니다.
          </p>
        </div>

        {error ? (
          <div className="mt-5 rounded-3xl border border-rose-400/20 bg-rose-500/10 px-4 py-4 text-sm text-rose-200">
            {error}
          </div>
        ) : loading ? (
          <div className="mt-5 rounded-3xl border border-white/10 bg-black/20 px-4 py-8 text-sm text-zinc-400">
            최근 profiler output directory를 찾는 중입니다.
          </div>
        ) : data?.found && data.latestOutputDir ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
              <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                Selected Directory
              </p>
              <p className="mt-3 break-all text-sm leading-7 text-white">
                {data.latestOutputDir.relativePath}
              </p>
              <p className="mt-2 break-all text-xs text-zinc-500">
                {data.latestOutputDir.path}
              </p>
              <p className="mt-2 text-xs text-zinc-500">
                마지막 수정: {formatTimestamp(data.latestOutputDir.updatedAt)}
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-white/10 bg-white/[0.02] px-3 py-3">
                  <p className="text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                    Artifact Files
                  </p>
                  <p className="mt-2 text-sm font-medium text-white">
                    {data.latestOutputDir.artifactFiles.length.toLocaleString('ko-KR')}
                  </p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.02] px-3 py-3">
                  <p className="text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                    CSV Ready
                  </p>
                  <p className="mt-2 text-sm font-medium text-white">
                    {summary?.csvAvailable ? 'Yes' : 'No'}
                  </p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.02] px-3 py-3">
                  <p className="text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                    Metrics Ready
                  </p>
                  <p className="mt-2 text-sm font-medium text-white">
                    {bottlenecks?.metricsAvailable || optimization?.metricsAvailable
                      ? 'Yes'
                      : 'No'}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
              <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                Raw Artifacts
              </p>
              <div className="mt-4 grid gap-3">
                {data.latestOutputDir.artifactFiles.map((artifact) => {
                  const copy =
                    ARTIFACT_COPY[artifact.name as keyof typeof ARTIFACT_COPY];

                  return (
                    <div
                      key={artifact.path}
                      className="rounded-2xl border border-white/10 bg-white/[0.02] p-4"
                    >
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-white">
                              {copy?.label || artifact.name}
                            </span>
                            <span className="rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-100">
                              {artifact.name}
                            </span>
                          </div>
                          <p className="mt-2 text-sm leading-6 text-zinc-400">
                            {copy?.description || 'Profiler가 생성한 raw artifact 파일입니다.'}
                          </p>
                          <p className="mt-3 break-all text-xs text-zinc-500">
                            {artifact.path}
                          </p>
                          <p className="mt-2 text-xs text-zinc-500">
                            마지막 수정: {formatTimestamp(artifact.updatedAt)}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <a
                            href={artifactLinkFor(artifact.name)}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-full border border-white/10 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-emerald-400/30 hover:bg-emerald-500/10 hover:text-white"
                          >
                            Open Raw
                          </a>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-5 rounded-3xl border border-dashed border-white/10 bg-black/20 px-4 py-8">
            <p className="text-lg font-semibold text-white">
              아직 찾은 profiler output directory가 없습니다.
            </p>
            <p className="mt-2 text-sm leading-6 text-zinc-400">
              다음 단계에서 KPI와 표를 붙이기 전에, profiler 결과가 생성되면 이 영역에서 가장 최근 디렉토리를 확인할 수 있습니다.
            </p>
            <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.02] px-4 py-3 text-xs leading-6 text-zinc-500">
              static smoke test나 transcript 기반 profiler batch를 한 번 돌린 뒤 다시
              새로고침하면 이 영역부터 채워집니다.
            </div>
            <div className="mt-4 space-y-2 text-xs text-zinc-500">
              {data?.searchRoots.map((root) => (
                <p key={root} className="break-all">
                  {root}
                </p>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
