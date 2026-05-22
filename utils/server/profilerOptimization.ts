import fs from 'node:fs/promises';
import path from 'node:path';

import {
  findLatestProfilerOutputDir,
  type LatestProfilerOutputDir,
} from '@/utils/server/profilerArtifacts';

export interface ProfilerOptimizationCard {
  label: string;
  value: number | null;
  unit: string;
  description: string;
}

export interface ProfilerPrefixHint {
  group: string;
  totalCalls: number | null;
  prefix: string;
  prefixLength: number | null;
  callsCount: number | null;
  callsPercentage: number | null;
}

export interface ProfilerTokenUniquenessHint {
  llmName: string;
  p90: number | null;
  p95: number | null;
  p99: number | null;
}

export interface ProfilerOptimizationResponse {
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

interface InferenceMetricsModelLike {
  mean?: number;
  p90?: number;
  p95?: number;
  p99?: number;
}

interface InferenceOptimizationJson {
  confidence_intervals?: {
    workflow_run_time_confidence_intervals?: InferenceMetricsModelLike;
    llm_latency_confidence_intervals?: InferenceMetricsModelLike;
    throughput_estimate_confidence_interval?: InferenceMetricsModelLike;
  };
  common_prefixes?: Record<
    string,
    {
      total_calls?: number;
      prefix_info?: Array<{
        prefix?: string;
        prefix_length?: number;
        calls_count?: number;
        calls_percentage?: number;
      }>;
    }
  >;
  token_uniqueness?: Record<
    string,
    {
      p90?: number;
      p95?: number;
      p99?: number;
    }
  >;
  workflow_runtimes?: {
    p90?: number;
    p95?: number;
    p99?: number;
  };
}

function roundValue(value: number | null, digits = 2): number | null {
  if (value === null || !Number.isFinite(value)) {
    return null;
  }

  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

async function readInferenceOptimization(
  latestOutputDir: LatestProfilerOutputDir | null,
): Promise<InferenceOptimizationJson | null> {
  if (!latestOutputDir) {
    return null;
  }

  const artifact = latestOutputDir.artifactFiles.find(
    (file) => file.name === 'inference_optimization.json',
  );

  if (!artifact) {
    return null;
  }

  const content = await fs.readFile(path.resolve(artifact.path), 'utf8');
  return JSON.parse(content) as InferenceOptimizationJson;
}

function buildCards(
  optimization: InferenceOptimizationJson,
): ProfilerOptimizationCard[] {
  const workflowRuntime =
    optimization.confidence_intervals?.workflow_run_time_confidence_intervals;
  const llmLatency =
    optimization.confidence_intervals?.llm_latency_confidence_intervals;
  const throughput =
    optimization.confidence_intervals?.throughput_estimate_confidence_interval;

  return [
    {
      label: 'Workflow Runtime P95',
      value: roundValue(workflowRuntime?.p95 ?? null, 2),
      unit: 's',
      description: 'workflow runtime confidence interval의 p95 추정치',
    },
    {
      label: 'LLM Latency P95',
      value: roundValue(llmLatency?.p95 ?? null, 2),
      unit: 's',
      description: 'LLM latency confidence interval의 p95 추정치',
    },
    {
      label: 'Throughput P95',
      value: roundValue(throughput?.p95 ?? null, 2),
      unit: 'tok/s',
      description: 'throughput confidence interval의 p95 추정치',
    },
  ];
}

function buildPrefixHints(
  optimization: InferenceOptimizationJson,
): ProfilerPrefixHint[] {
  const groups = optimization.common_prefixes ?? {};

  return Object.entries(groups)
    .flatMap(([group, value]) =>
      (value.prefix_info ?? []).map((prefix) => ({
        group,
        totalCalls: value.total_calls ?? null,
        prefix: prefix.prefix || '',
        prefixLength: prefix.prefix_length ?? null,
        callsCount: prefix.calls_count ?? null,
        callsPercentage: roundValue(
          prefix.calls_percentage === undefined ? null : prefix.calls_percentage * 100,
          2,
        ),
      })),
    )
    .sort(
      (left, right) => (right.callsPercentage ?? -1) - (left.callsPercentage ?? -1),
    )
    .slice(0, 5);
}

function buildTokenUniquenessHints(
  optimization: InferenceOptimizationJson,
): ProfilerTokenUniquenessHint[] {
  return Object.entries(optimization.token_uniqueness ?? {})
    .map(([llmName, metrics]) => ({
      llmName,
      p90: roundValue(metrics.p90 ?? null, 2),
      p95: roundValue(metrics.p95 ?? null, 2),
      p99: roundValue(metrics.p99 ?? null, 2),
    }))
    .sort((left, right) => (left.p95 ?? Number.MAX_SAFE_INTEGER) - (right.p95 ?? Number.MAX_SAFE_INTEGER));
}

function truncatePrefix(prefix: string, maxLength = 120): string {
  if (prefix.length <= maxLength) {
    return prefix;
  }

  return `${prefix.slice(0, maxLength).trim()}...`;
}

function buildRecommendedActions(
  cards: ProfilerOptimizationCard[],
  prefixHints: ProfilerPrefixHint[],
  tokenHints: ProfilerTokenUniquenessHint[],
): string[] {
  const actions: string[] = [];

  const strongestPrefix = prefixHints[0];
  if (strongestPrefix && (strongestPrefix.callsPercentage ?? 0) >= 50) {
    actions.push(
      `Prompt caching candidate: ${strongestPrefix.group} has a shared prefix reused in ${strongestPrefix.callsPercentage}% of calls.`,
    );
  }

  const throughputCard = cards.find((card) => card.label === 'Throughput P95');
  if (throughputCard?.value !== null && throughputCard.value < 20) {
    actions.push(
      `Throughput P95 is ${throughputCard.value} tok/s, so the slowest LLM path is worth reviewing before scaling concurrency.`,
    );
  }

  const lowestUniqueness = tokenHints[0];
  if (lowestUniqueness && lowestUniqueness.p95 !== null) {
    actions.push(
      `${lowestUniqueness.llmName} shows a token uniqueness p95 of ${lowestUniqueness.p95}, which is useful when deciding caching or prompt-template reuse.`,
    );
  }

  if (actions.length === 0) {
    actions.push(
      'Optimization artifacts are present, but there is not yet a strong standout hint. Compare this run against another profiler job for a clearer signal.',
    );
  }

  return actions;
}

export async function resolveProfilerOptimization(): Promise<ProfilerOptimizationResponse> {
  const latest = await findLatestProfilerOutputDir();
  const optimization = await readInferenceOptimization(latest.latestOutputDir);

  if (!optimization) {
    return {
      found: latest.found,
      latestOutputDir: latest.latestOutputDir,
      metricsAvailable: false,
      cards: [],
      workflowRuntimeForecast: {
        p90: null,
        p95: null,
        p99: null,
      },
      prefixHints: [],
      tokenUniquenessHints: [],
      recommendedActions: [],
    };
  }

  const cards = buildCards(optimization);
  const prefixHints = buildPrefixHints(optimization).map((hint) => ({
    ...hint,
    prefix: truncatePrefix(hint.prefix),
  }));
  const tokenUniquenessHints = buildTokenUniquenessHints(optimization);
  const recommendedActions = buildRecommendedActions(
    cards,
    prefixHints,
    tokenUniquenessHints,
  );

  return {
    found: latest.found,
    latestOutputDir: latest.latestOutputDir,
    metricsAvailable: true,
    cards,
    workflowRuntimeForecast: {
      p90: roundValue(optimization.workflow_runtimes?.p90 ?? null, 2),
      p95: roundValue(optimization.workflow_runtimes?.p95 ?? null, 2),
      p99: roundValue(optimization.workflow_runtimes?.p99 ?? null, 2),
    },
    prefixHints,
    tokenUniquenessHints,
    recommendedActions,
  };
}
