import fs from 'node:fs/promises';
import path from 'node:path';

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

export interface ProfilerConcurrencySpikeInterval {
  startTimeSec: number;
  endTimeSec: number;
  concurrency: number;
  activeUuids: string[];
}

export interface ProfilerLatencyByConcurrency {
  concurrency: number;
  avgDurationMs: number;
}

export interface ProfilerConcurrencyResponse {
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

interface WorkflowProfilingMetricsJson {
  concurrency_spike_analysis?: {
    concurrency_distribution?: Record<string, number>;
    p50_concurrency?: number;
    p90_concurrency?: number;
    p95_concurrency?: number;
    p99_concurrency?: number;
    spike_threshold?: number;
    spike_intervals?: Array<{
      start_time?: number;
      end_time?: number;
      concurrency?: number;
      active_uuids?: string[];
    }>;
    correlation_stats?: {
      avg_prompt_tokens?: number;
      avg_total_tokens?: number;
    };
    average_latency_by_concurrency?: Record<string, number>;
  };
}

interface ConcurrencySegment {
  startTimeSec: number;
  endTimeSec: number;
  concurrency: number;
}

const DEFAULT_SPIKE_THRESHOLD = 2;

function roundValue(value: number | null, digits = 2): number | null {
  if (value === null || !Number.isFinite(value)) {
    return null;
  }

  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

async function readWorkflowProfilingMetrics(
  latestOutputDir: LatestProfilerOutputDir | null,
): Promise<WorkflowProfilingMetricsJson | null> {
  if (!latestOutputDir) {
    return null;
  }

  const artifact = latestOutputDir.artifactFiles.find(
    (file) => file.name === 'workflow_profiling_metrics.json',
  );

  if (!artifact) {
    return null;
  }

  const content = await fs.readFile(path.resolve(artifact.path), 'utf8');
  return JSON.parse(content) as WorkflowProfilingMetricsJson;
}

function toDurationDistribution(
  calls: DerivedLlmCallMetrics[],
): Map<number, number> {
  const events = calls
    .flatMap((call) => [
      { time: call.startTimeSec, delta: 1 },
      { time: call.endTimeSec, delta: -1 },
    ])
    .sort((left, right) => left.time - right.time);

  const distribution = new Map<number, number>();
  if (events.length === 0) {
    return distribution;
  }

  let currentConcurrency = 0;
  let previousTime = events[0].time;

  events.forEach((event) => {
    if (event.time > previousTime) {
      distribution.set(
        currentConcurrency,
        (distribution.get(currentConcurrency) || 0) + (event.time - previousTime),
      );
    }
    currentConcurrency += event.delta;
    previousTime = event.time;
  });

  return distribution;
}

function buildConcurrencySegments(calls: DerivedLlmCallMetrics[]): ConcurrencySegment[] {
  const events = calls
    .flatMap((call) => [
      { time: call.startTimeSec, delta: 1 },
      { time: call.endTimeSec, delta: -1 },
    ])
    .sort((left, right) => left.time - right.time);

  if (events.length === 0) {
    return [];
  }

  const segments: ConcurrencySegment[] = [];
  let currentConcurrency = 0;
  let previousTime = events[0].time;

  events.forEach((event) => {
    if (event.time > previousTime) {
      segments.push({
        startTimeSec: previousTime,
        endTimeSec: event.time,
        concurrency: currentConcurrency,
      });
    }
    currentConcurrency += event.delta;
    previousTime = event.time;
  });

  return segments;
}

function percentileConcurrency(
  distribution: Map<number, number>,
  percentileValue: number,
): number {
  const entries = [...distribution.entries()].sort((left, right) => left[0] - right[0]);
  const totalDuration = entries.reduce((sum, [, duration]) => sum + duration, 0);
  if (totalDuration <= 0) {
    return 0;
  }

  const threshold = (percentileValue / 100) * totalDuration;
  let accumulated = 0;

  for (const [concurrency, duration] of entries) {
    accumulated += duration;
    if (accumulated >= threshold) {
      return concurrency;
    }
  }

  return entries[entries.length - 1]?.[0] ?? 0;
}

function detectSpikeIntervals(
  segments: ConcurrencySegment[],
  threshold: number,
  calls: DerivedLlmCallMetrics[],
): ProfilerConcurrencySpikeInterval[] {
  return segments
    .filter((segment) => segment.concurrency >= threshold && segment.endTimeSec > segment.startTimeSec)
    .map((segment) => ({
      startTimeSec: roundValue(segment.startTimeSec, 3) ?? 0,
      endTimeSec: roundValue(segment.endTimeSec, 3) ?? 0,
      concurrency: segment.concurrency,
      activeUuids: calls
        .filter(
          (call) =>
            call.startTimeSec < segment.endTimeSec && call.endTimeSec > segment.startTimeSec,
        )
        .map((call) => call.uuid),
    }));
}

function averageLatencyByConcurrency(
  calls: DerivedLlmCallMetrics[],
  segments: ConcurrencySegment[],
): ProfilerLatencyByConcurrency[] {
  const grouped = new Map<number, number[]>();

  calls.forEach((call) => {
    const midpoint = call.startTimeSec + (call.durationSec / 2);
    const matchingSegment = segments.find(
      (segment) =>
        midpoint >= segment.startTimeSec && midpoint < segment.endTimeSec,
    );
    const concurrency = matchingSegment?.concurrency ?? 0;
    const durations = grouped.get(concurrency) || [];
    durations.push(call.durationSec * 1000);
    grouped.set(concurrency, durations);
  });

  return [...grouped.entries()]
    .map(([concurrency, durations]) => ({
      concurrency,
      avgDurationMs: roundValue(average(durations), 2) ?? 0,
    }))
    .sort((left, right) => left.concurrency - right.concurrency);
}

function correlationStatsInSpikes(
  calls: DerivedLlmCallMetrics[],
  spikes: ProfilerConcurrencySpikeInterval[],
): { avgPromptTokensInSpikes: number | null; avgTotalTokensInSpikes: number | null } {
  const overlappingCalls = calls.filter((call) =>
    spikes.some(
      (spike) => call.startTimeSec < spike.endTimeSec && call.endTimeSec > spike.startTimeSec,
    ),
  );

  return {
    avgPromptTokensInSpikes: roundValue(
      average(overlappingCalls.map((call) => call.promptTokens)),
      2,
    ),
    avgTotalTokensInSpikes: roundValue(
      average(overlappingCalls.map((call) => call.totalTokens)),
      2,
    ),
  };
}

function buildFromWorkflowMetrics(
  latest: Awaited<ReturnType<typeof findLatestProfilerOutputDir>>,
  metrics: NonNullable<WorkflowProfilingMetricsJson['concurrency_spike_analysis']>,
): ProfilerConcurrencyResponse {
  const spikeIntervals =
    metrics.spike_intervals?.map((interval) => ({
      startTimeSec: roundValue(interval.start_time ?? 0, 3) ?? 0,
      endTimeSec: roundValue(interval.end_time ?? 0, 3) ?? 0,
      concurrency: interval.concurrency ?? 0,
      activeUuids: interval.active_uuids ?? [],
    })) ?? [];

  const averageLatency = Object.entries(metrics.average_latency_by_concurrency ?? {})
    .map(([concurrency, avgDurationSec]) => ({
      concurrency: Number(concurrency),
      avgDurationMs: roundValue(avgDurationSec * 1000, 2) ?? 0,
    }))
    .sort((left, right) => left.concurrency - right.concurrency);

  return {
    found: latest.found,
    latestOutputDir: latest.latestOutputDir,
    metricsAvailable: true,
    fallbackUsed: false,
    spikeThreshold: metrics.spike_threshold ?? DEFAULT_SPIKE_THRESHOLD,
    p50Concurrency: roundValue(metrics.p50_concurrency ?? 0, 2) ?? 0,
    p90Concurrency: roundValue(metrics.p90_concurrency ?? 0, 2) ?? 0,
    p95Concurrency: roundValue(metrics.p95_concurrency ?? 0, 2) ?? 0,
    p99Concurrency: roundValue(metrics.p99_concurrency ?? 0, 2) ?? 0,
    spikeCount: spikeIntervals.length,
    avgPromptTokensInSpikes: roundValue(
      metrics.correlation_stats?.avg_prompt_tokens ?? null,
      2,
    ),
    avgTotalTokensInSpikes: roundValue(
      metrics.correlation_stats?.avg_total_tokens ?? null,
      2,
    ),
    spikeIntervals,
    averageLatencyByConcurrency: averageLatency,
  };
}

function buildFallback(
  latest: Awaited<ReturnType<typeof findLatestProfilerOutputDir>>,
  calls: DerivedLlmCallMetrics[],
): ProfilerConcurrencyResponse {
  const distribution = toDurationDistribution(calls);
  const segments = buildConcurrencySegments(calls);
  const spikeIntervals = detectSpikeIntervals(segments, DEFAULT_SPIKE_THRESHOLD, calls).slice(0, 8);
  const correlationStats = correlationStatsInSpikes(calls, spikeIntervals);

  return {
    found: latest.found,
    latestOutputDir: latest.latestOutputDir,
    metricsAvailable: calls.length > 0,
    fallbackUsed: true,
    spikeThreshold: DEFAULT_SPIKE_THRESHOLD,
    p50Concurrency: percentileConcurrency(distribution, 50),
    p90Concurrency: percentileConcurrency(distribution, 90),
    p95Concurrency: percentileConcurrency(distribution, 95),
    p99Concurrency: percentileConcurrency(distribution, 99),
    spikeCount: spikeIntervals.length,
    avgPromptTokensInSpikes: correlationStats.avgPromptTokensInSpikes,
    avgTotalTokensInSpikes: correlationStats.avgTotalTokensInSpikes,
    spikeIntervals,
    averageLatencyByConcurrency: averageLatencyByConcurrency(calls, segments),
  };
}

export async function resolveProfilerConcurrency(): Promise<ProfilerConcurrencyResponse> {
  const latest = await findLatestProfilerOutputDir();
  const workflowMetrics = await readWorkflowProfilingMetrics(latest.latestOutputDir);

  if (workflowMetrics?.concurrency_spike_analysis) {
    return buildFromWorkflowMetrics(latest, workflowMetrics.concurrency_spike_analysis);
  }

  const parsedRows = await readProfilerCsvRows(latest.latestOutputDir);
  const calls = buildDerivedLlmCallMetrics(parsedRows);
  return buildFallback(latest, calls);
}
