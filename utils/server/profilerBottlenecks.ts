import fs from 'node:fs/promises';
import path from 'node:path';

import {
  findLatestProfilerOutputDir,
  type LatestProfilerOutputDir,
} from '@/utils/server/profilerArtifacts';
import { resolveProfilerSteps } from '@/utils/server/profilerSteps';

export interface ProfilerBottleneckItem {
  name: string;
  operationType: 'LLM' | 'TOOL' | 'STEP';
  avgDurationMs: number | null;
  p95DurationMs: number | null;
  bottleneckScore: number | null;
  concurrency: number | null;
  source: 'nested_stack_analysis' | 'simple_stack_analysis' | 'step_fallback';
}

export interface ProfilerBottleneckResponse {
  found: boolean;
  latestOutputDir: LatestProfilerOutputDir | null;
  metricsAvailable: boolean;
  fallbackUsed: boolean;
  overallMaxConcurrency: number | null;
  criticalPathHint: string | null;
  topBottlenecks: ProfilerBottleneckItem[];
}

interface WorkflowProfilingMetricsJson {
  simple_stack_analysis?: Record<
    string,
    {
      operation_type?: string;
      operation_name?: string;
      usage_count?: number;
      avg_duration?: number;
      p95_duration?: number;
      p99_duration?: number;
      max_concurrency?: number;
      bottleneck_score?: number;
    }
  >;
  nested_stack_analysis?: {
    concurrency?: {
      p50?: number;
      p90?: number;
      p95?: number;
      p99?: number;
    };
    top_bottlenecks?: Array<{
      operation_type?: string;
      operation_name?: string;
      duration?: number;
      subtree_time?: number;
      concurrency_midpoint?: number;
      bottleneck_score?: number;
    }>;
  };
}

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

function buildCriticalPathHintFromItem(item: ProfilerBottleneckItem | undefined): string | null {
  if (!item) {
    return null;
  }

  if (item.source === 'nested_stack_analysis') {
    return `${item.name} is the strongest nested critical-path candidate in the latest profiler run.`;
  }

  if (item.source === 'simple_stack_analysis') {
    return `${item.name} has the highest simple bottleneck score and should be reviewed first.`;
  }

  return `${item.name} is currently the slowest step based on average duration.`;
}

function buildFromNestedAnalysis(
  nested: NonNullable<WorkflowProfilingMetricsJson['nested_stack_analysis']>,
): { items: ProfilerBottleneckItem[]; overallMaxConcurrency: number | null } {
  const items =
    nested.top_bottlenecks?.map((item) => ({
      name: item.operation_name || '<unknown>',
      operationType:
        item.operation_type === 'TOOL' ? 'TOOL' : 'LLM',
      avgDurationMs: roundValue(
        ((item.subtree_time ?? item.duration ?? null) as number | null) === null
          ? null
          : (item.subtree_time ?? item.duration ?? 0) * 1000,
      ),
      p95DurationMs: null,
      bottleneckScore: roundValue(item.bottleneck_score ?? null, 3),
      concurrency: roundValue(item.concurrency_midpoint ?? null, 2),
      source: 'nested_stack_analysis' as const,
    })) ?? [];

  return {
    items,
    overallMaxConcurrency: nested.concurrency?.p99 ?? nested.concurrency?.p95 ?? null,
  };
}

function buildFromSimpleAnalysis(
  simple: NonNullable<WorkflowProfilingMetricsJson['simple_stack_analysis']>,
): { items: ProfilerBottleneckItem[]; overallMaxConcurrency: number | null } {
  const stats = Object.values(simple);
  const items = stats
    .map((stat) => ({
      name: stat.operation_name || '<unknown>',
      operationType:
        stat.operation_type === 'TOOL' ? 'TOOL' : 'LLM',
      avgDurationMs: roundValue(
        stat.avg_duration === undefined ? null : stat.avg_duration * 1000,
      ),
      p95DurationMs: roundValue(
        stat.p95_duration === undefined ? null : stat.p95_duration * 1000,
      ),
      bottleneckScore: roundValue(stat.bottleneck_score ?? null, 3),
      concurrency: stat.max_concurrency ?? null,
      source: 'simple_stack_analysis' as const,
    }))
    .sort(
      (left, right) =>
        (right.bottleneckScore ?? -1) - (left.bottleneckScore ?? -1),
    )
    .slice(0, 5);

  const overallMaxConcurrency = stats.reduce<number>(
    (maxValue, stat) => Math.max(maxValue, stat.max_concurrency ?? 0),
    0,
  );

  return {
    items,
    overallMaxConcurrency,
  };
}

async function buildFallbackFromSteps() {
  const steps = await resolveProfilerSteps();
  const items = steps.rows.slice(0, 5).map((row) => ({
    name: row.stepName,
    operationType: 'STEP' as const,
    avgDurationMs: row.avgDurationMs,
    p95DurationMs: row.p90DurationMs,
    bottleneckScore:
      row.avgDurationMs !== null && row.calls > 0
        ? roundValue(row.avgDurationMs * row.calls, 3)
        : null,
    concurrency: null,
    source: 'step_fallback' as const,
  }));

  return {
    latestOutputDir: steps.latestOutputDir,
    found: steps.found,
    metricsAvailable: steps.csvAvailable,
    fallbackUsed: true,
    overallMaxConcurrency: null,
    criticalPathHint: buildCriticalPathHintFromItem(items[0]),
    topBottlenecks: items,
  };
}

export async function resolveProfilerBottlenecks(): Promise<ProfilerBottleneckResponse> {
  const latest = await findLatestProfilerOutputDir();
  const workflowMetrics = await readWorkflowProfilingMetrics(latest.latestOutputDir);

  if (!workflowMetrics) {
    return buildFallbackFromSteps();
  }

  if (workflowMetrics.nested_stack_analysis?.top_bottlenecks?.length) {
    const nested = buildFromNestedAnalysis(workflowMetrics.nested_stack_analysis);
    return {
      found: latest.found,
      latestOutputDir: latest.latestOutputDir,
      metricsAvailable: true,
      fallbackUsed: false,
      overallMaxConcurrency: nested.overallMaxConcurrency,
      criticalPathHint: buildCriticalPathHintFromItem(nested.items[0]),
      topBottlenecks: nested.items.slice(0, 5),
    };
  }

  if (workflowMetrics.simple_stack_analysis) {
    const simple = buildFromSimpleAnalysis(workflowMetrics.simple_stack_analysis);
    return {
      found: latest.found,
      latestOutputDir: latest.latestOutputDir,
      metricsAvailable: true,
      fallbackUsed: false,
      overallMaxConcurrency: simple.overallMaxConcurrency,
      criticalPathHint: buildCriticalPathHintFromItem(simple.items[0]),
      topBottlenecks: simple.items,
    };
  }

  return buildFallbackFromSteps();
}
