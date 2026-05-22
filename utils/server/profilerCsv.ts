import fs from 'node:fs/promises';
import path from 'node:path';

import {
  type LatestProfilerOutputDir,
} from '@/utils/server/profilerArtifacts';

export interface CsvRow {
  [key: string]: string;
}

export interface DerivedLlmCallMetrics {
  exampleNumber: string;
  functionName: string;
  llmName: string;
  uuid: string;
  startTimeSec: number;
  endTimeSec: number;
  durationSec: number;
  promptTokens: number | null;
  completionTokens: number;
  totalTokens: number | null;
  numTokens: number;
  ttftSec: number | null;
  medianItlSec: number | null;
  tokensPerSec: number | null;
}

interface ActiveCallState {
  startTimeSec: number;
  exampleNumber: string;
  functionName: string;
  llmName: string;
  uuid: string;
  promptTokens: number | null;
  tokenTimesSec: number[];
}

function splitCsvLine(line: string): string[] {
  const values: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];

    if (char === '"') {
      const nextChar = line[index + 1];
      if (inQuotes && nextChar === '"') {
        current += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === ',' && !inQuotes) {
      values.push(current);
      current = '';
      continue;
    }

    current += char;
  }

  values.push(current);
  return values;
}

export function parseCsv(content: string): CsvRow[] {
  const normalized = content.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return [];
  }

  const lines = normalized.split('\n');
  if (lines.length < 2) {
    return [];
  }

  const headers = splitCsvLine(lines[0]).map((header) => header.trim());

  return lines.slice(1).reduce<CsvRow[]>((rows, line) => {
    if (!line.trim()) {
      return rows;
    }

    const values = splitCsvLine(line);
    const row: CsvRow = {};

    headers.forEach((header, index) => {
      row[header] = values[index] ?? '';
    });

    rows.push(row);
    return rows;
  }, []);
}

export function toNumber(value: string | undefined): number | null {
  if (!value) {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function average(values: Array<number | null>): number | null {
  const filtered = values.filter((value): value is number => value !== null);
  if (filtered.length === 0) {
    return null;
  }

  return filtered.reduce((sum, value) => sum + value, 0) / filtered.length;
}

export function percentile(values: number[], percentileValue: number): number | null {
  if (values.length === 0) {
    return null;
  }

  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.ceil((percentileValue / 100) * sorted.length) - 1;
  return sorted[Math.min(sorted.length - 1, Math.max(index, 0))];
}

export function median(values: number[]): number | null {
  return percentile(values, 50);
}

export async function resolveProfilerCsvPath(
  latestOutputDir: LatestProfilerOutputDir | null,
): Promise<string | null> {
  if (!latestOutputDir) {
    return null;
  }

  const csvArtifact = latestOutputDir.artifactFiles.find(
    (artifact) => artifact.name === 'standardized_data_all.csv',
  );

  return csvArtifact?.path ?? null;
}

export async function readProfilerCsvRows(
  latestOutputDir: LatestProfilerOutputDir | null,
): Promise<CsvRow[]> {
  const csvPath = await resolveProfilerCsvPath(latestOutputDir);
  if (!csvPath) {
    return [];
  }

  const csvContent = await fs.readFile(path.resolve(csvPath), 'utf8');
  return parseCsv(csvContent);
}

function deriveActiveCallKey(row: CsvRow, rowIndex: number): string {
  const explicitUuid = row.UUID || row.uuid;
  if (explicitUuid) {
    return explicitUuid;
  }

  const exampleNumber = row.example_number || row.exampleNumber || 'unknown';
  return `${exampleNumber}::${rowIndex}`;
}

export function buildDerivedLlmCallMetrics(rows: CsvRow[]): DerivedLlmCallMetrics[] {
  const sortedRows = [...rows].sort((left, right) => {
    const leftTimestamp = toNumber(left.event_timestamp) ?? 0;
    const rightTimestamp = toNumber(right.event_timestamp) ?? 0;
    return leftTimestamp - rightTimestamp;
  });

  const activeCalls = new Map<string, ActiveCallState>();
  const fallbackActiveKeysByExample = new Map<string, string[]>();
  const derived: DerivedLlmCallMetrics[] = [];

  sortedRows.forEach((row, rowIndex) => {
    const eventType = row.event_type;
    const eventTimestamp = toNumber(row.event_timestamp);

    if (!eventType || eventTimestamp === null) {
      return;
    }

    const exampleNumber = row.example_number || row.exampleNumber || 'unknown';
    const explicitUuid = row.UUID || row.uuid;

    if (eventType === 'LLM_START') {
      const callKey = deriveActiveCallKey(row, rowIndex);
      const functionName =
        row.function_name || row.functionName || row.parent_function_name || '<unknown>';
      const llmName = row.llm_name || row.llmName || row.name || functionName;
      const promptTokens = toNumber(row.prompt_tokens);

      activeCalls.set(callKey, {
        startTimeSec: eventTimestamp,
        exampleNumber,
        functionName,
        llmName,
        uuid: explicitUuid || callKey,
        promptTokens,
        tokenTimesSec: [],
      });

      const fallbackKeys = fallbackActiveKeysByExample.get(exampleNumber) || [];
      fallbackKeys.push(callKey);
      fallbackActiveKeysByExample.set(exampleNumber, fallbackKeys);
      return;
    }

    const fallbackKeys = fallbackActiveKeysByExample.get(exampleNumber) || [];
    const callKey =
      explicitUuid && activeCalls.has(explicitUuid)
        ? explicitUuid
        : fallbackKeys[fallbackKeys.length - 1];

    if (!callKey) {
      return;
    }

    const activeCall = activeCalls.get(callKey);
    if (!activeCall) {
      return;
    }

    if (eventType === 'LLM_NEW_TOKEN') {
      activeCall.tokenTimesSec.push(eventTimestamp);
      return;
    }

    if (eventType !== 'LLM_END') {
      return;
    }

    const durationSec = Math.max(0, eventTimestamp - activeCall.startTimeSec);
    const completionTokens =
      toNumber(row.completion_tokens) ?? activeCall.tokenTimesSec.length;
    const totalTokens = toNumber(row.total_tokens);
    const ttftSec =
      activeCall.tokenTimesSec.length > 0
        ? Math.max(0, activeCall.tokenTimesSec[0] - activeCall.startTimeSec)
        : null;
    const medianItlSec =
      activeCall.tokenTimesSec.length > 1
        ? median(
            activeCall.tokenTimesSec
              .slice(1)
              .map((value, index) => value - activeCall.tokenTimesSec[index])
              .filter((value) => Number.isFinite(value) && value >= 0),
          )
        : null;
    const tokensPerSec =
      durationSec > 0 && completionTokens > 0 ? completionTokens / durationSec : null;

    derived.push({
      exampleNumber: activeCall.exampleNumber,
      functionName:
        row.function_name || row.functionName || activeCall.functionName || '<unknown>',
      llmName: row.llm_name || row.llmName || activeCall.llmName,
      uuid: activeCall.uuid,
      startTimeSec: activeCall.startTimeSec,
      endTimeSec: eventTimestamp,
      durationSec,
      promptTokens: activeCall.promptTokens,
      completionTokens,
      totalTokens,
      numTokens: activeCall.tokenTimesSec.length,
      ttftSec,
      medianItlSec,
      tokensPerSec,
    });

    activeCalls.delete(callKey);
    fallbackActiveKeysByExample.set(
      exampleNumber,
      fallbackKeys.filter((key) => key !== callKey),
    );
  });

  return derived;
}
