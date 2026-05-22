import {
  findLatestProfilerOutputDir,
  type LatestProfilerOutputDir,
} from '@/utils/server/profilerArtifacts';
import {
  average,
  buildDerivedLlmCallMetrics,
  percentile,
  readProfilerCsvRows,
  type DerivedLlmCallMetrics,
} from '@/utils/server/profilerCsv';

export interface ProfilerStepRow {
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

export interface ProfilerStepsResponse {
  found: boolean;
  latestOutputDir: LatestProfilerOutputDir | null;
  csvAvailable: boolean;
  rows: ProfilerStepRow[];
}

function roundValue(value: number | null, digits = 2): number | null {
  if (value === null) {
    return null;
  }

  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function toMilliseconds(value: number | null): number | null {
  return value === null ? null : value * 1000;
}

function buildStepRows(derivedMetrics: DerivedLlmCallMetrics[]): ProfilerStepRow[] {
  const grouped = new Map<string, DerivedLlmCallMetrics[]>();

  derivedMetrics.forEach((metric) => {
    const key = `${metric.functionName}::${metric.llmName}`;
    const records = grouped.get(key) || [];
    records.push(metric);
    grouped.set(key, records);
  });

  return [...grouped.entries()]
    .map(([key, records]) => {
      const [stepName, llmName] = key.split('::');
      const workflowRuns = new Set(records.map((record) => record.exampleNumber));

      return {
        stepName,
        llmName,
        calls: records.length,
        workflowRuns: workflowRuns.size,
        avgDurationMs: roundValue(
          toMilliseconds(average(records.map((record) => record.durationSec))),
          2,
        ),
        p90DurationMs: roundValue(
          toMilliseconds(
            percentile(
              records
                .map((record) => record.durationSec)
                .filter((value) => Number.isFinite(value) && value >= 0),
              90,
            ),
          ),
          2,
        ),
        avgCompletionTokens: roundValue(
          average(records.map((record) => record.completionTokens)),
          2,
        ),
        avgTotalTokens: roundValue(
          average(records.map((record) => record.totalTokens)),
          2,
        ),
        avgTokensPerSec: roundValue(
          average(records.map((record) => record.tokensPerSec)),
          2,
        ),
      };
    })
    .sort((left, right) => {
      const rightDuration = right.avgDurationMs ?? -1;
      const leftDuration = left.avgDurationMs ?? -1;
      if (rightDuration !== leftDuration) {
        return rightDuration - leftDuration;
      }

      return right.calls - left.calls;
    });
}

export async function resolveProfilerSteps(): Promise<ProfilerStepsResponse> {
  const latest = await findLatestProfilerOutputDir();
  const parsedRows = await readProfilerCsvRows(latest.latestOutputDir);

  if (!latest.found || parsedRows.length === 0) {
    return {
      found: latest.found,
      latestOutputDir: latest.latestOutputDir,
      csvAvailable: false,
      rows: [],
    };
  }

  const derivedMetrics = buildDerivedLlmCallMetrics(parsedRows);

  return {
    found: latest.found,
    latestOutputDir: latest.latestOutputDir,
    csvAvailable: true,
    rows: buildStepRows(derivedMetrics),
  };
}
