import { encode } from 'gpt-3-encoder';
import { NextApiRequest, NextApiResponse } from 'next';

interface PhoenixProjectItem {
  name?: string;
}

interface PhoenixTraceItem {
  trace_id?: string;
  token_count_prompt?: number;
  token_count_completion?: number;
  token_count_total?: number;
}

interface PhoenixSpanItem {
  context?: {
    trace_id?: string;
  };
  attributes?: Record<string, unknown>;
  token_count_prompt?: number;
  token_count_completion?: number;
  token_count_total?: number;
}

interface PhoenixCollectionResponse<T> {
  data?: T[];
  traces?: T[];
  next_cursor?: string | null;
  nextCursor?: string | null;
}

interface TokenUsageEntry {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  isEstimated?: boolean;
  projectName?: string;
}

interface PhoenixTokenUsageResponse {
  tokenUsageByTraceId: Record<string, TokenUsageEntry>;
  phoenixAvailable: boolean;
  projectName: string;
}

const TRACE_PAGE_LIMIT = 200;
const MAX_PAGES = 10;

function normalizePhoenixBaseUrl(url: string): string {
  return url.replace(/\/v1\/traces\/?$/, '').replace(/\/$/, '');
}

function buildHeaders(apiKey?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  return headers;
}

async function fetchPhoenixJson<T>(
  url: string,
  apiKey?: string,
): Promise<{ payload: T; contentType: string }> {
  const response = await fetch(url, {
    method: 'GET',
    headers: buildHeaders(apiKey),
  });

  if (!response.ok) {
    throw new Error(`Phoenix lookup failed with status ${response.status}`);
  }

  const contentType = response.headers.get('content-type') || '';
  const text = await response.text();

  try {
    return {
      payload: JSON.parse(text) as T,
      contentType,
    };
  } catch {
    throw new Error(`Phoenix returned non-JSON response for ${url}`);
  }
}

function tryParseJson(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }

  const trimmedValue = value.trim();
  if (!trimmedValue) {
    return undefined;
  }

  if (
    !trimmedValue.startsWith('{') &&
    !trimmedValue.startsWith('[') &&
    !trimmedValue.startsWith('"')
  ) {
    return undefined;
  }

  try {
    return JSON.parse(trimmedValue);
  } catch {
    return undefined;
  }
}

function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return undefined;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function extractNestedUsage(value: unknown): Partial<TokenUsageEntry> | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }

  const usageCandidate = (value as Record<string, unknown>).usage;
  if (!usageCandidate || typeof usageCandidate !== 'object') {
    return undefined;
  }

  const usage = usageCandidate as Record<string, unknown>;
  const promptTokens = toNumber(usage.prompt_tokens);
  const completionTokens = toNumber(usage.completion_tokens);
  const totalTokens = toNumber(usage.total_tokens);

  if (
    promptTokens === undefined &&
    completionTokens === undefined &&
    totalTokens === undefined
  ) {
    return undefined;
  }

  return {
    promptTokens,
    completionTokens,
    totalTokens,
  };
}

function getAttributeUsage(
  attributes?: Record<string, unknown>,
): Partial<TokenUsageEntry> | undefined {
  if (!attributes) {
    return undefined;
  }

  const promptTokens =
    toNumber(attributes['llm.token_count.prompt']) ??
    toNumber(attributes.token_count_prompt);
  const completionTokens =
    toNumber(attributes['llm.token_count.completion']) ??
    toNumber(attributes.token_count_completion);
  const totalTokens =
    toNumber(attributes['llm.token_count.total']) ??
    toNumber(attributes.token_count_total);

  if (
    promptTokens === undefined &&
    completionTokens === undefined &&
    totalTokens === undefined
  ) {
    const nestedSources = [
      tryParseJson(attributes['output.value_obj']),
      tryParseJson(attributes['output.value']),
      tryParseJson(attributes.output),
    ];

    for (const source of nestedSources) {
      const usage = extractUsageFromStructuredPayload(source);
      if (usage) {
        return usage;
      }
    }

    return undefined;
  }

  return {
    promptTokens,
    completionTokens,
    totalTokens,
  };
}

function extractUsageFromStructuredPayload(
  payload: unknown,
): Partial<TokenUsageEntry> | undefined {
  if (Array.isArray(payload)) {
    let bestUsage: Partial<TokenUsageEntry> | undefined;

    payload.forEach((item) => {
      const usage = extractUsageFromStructuredPayload(item);
      if (!usage) {
        return;
      }

      if ((usage.totalTokens ?? 0) > (bestUsage?.totalTokens ?? 0)) {
        bestUsage = usage;
      }
    });

    return bestUsage;
  }

  if (!payload || typeof payload !== 'object') {
    return undefined;
  }

  const directUsage = extractNestedUsage(payload);
  if (directUsage) {
    return directUsage;
  }

  for (const value of Object.values(payload as Record<string, unknown>)) {
    const nestedUsage = extractUsageFromStructuredPayload(value);
    if (nestedUsage) {
      return nestedUsage;
    }
  }

  return undefined;
}

function normalizeUsage(
  usage: Partial<TokenUsageEntry>,
  projectName?: string,
  isEstimated?: boolean,
): TokenUsageEntry | undefined {
  const promptTokens = Math.max(0, usage.promptTokens ?? 0);
  const completionTokens = Math.max(0, usage.completionTokens ?? 0);
  const totalTokens =
    usage.totalTokens !== undefined
      ? Math.max(0, usage.totalTokens)
      : promptTokens + completionTokens;

  if (promptTokens === 0 && completionTokens === 0 && totalTokens === 0) {
    return undefined;
  }

  return {
    promptTokens,
    completionTokens,
    totalTokens,
    ...(isEstimated ? { isEstimated: true } : {}),
    ...(projectName ? { projectName } : {}),
  };
}

function extractReportedUsageFromTrace(
  trace: PhoenixTraceItem,
  projectName?: string,
): TokenUsageEntry | undefined {
  const attributes = (trace as PhoenixSpanItem).attributes;
  const directUsage = normalizeUsage(
    {
      promptTokens:
        trace.token_count_prompt ??
        getAttributeUsage(attributes)?.promptTokens,
      completionTokens:
        trace.token_count_completion ??
        getAttributeUsage(attributes)?.completionTokens,
      totalTokens:
        trace.token_count_total ??
        getAttributeUsage(attributes)?.totalTokens,
    },
    projectName,
  );

  return directUsage;
}

function extractMessageContentText(content: unknown): string[] {
  if (isNonEmptyString(content)) {
    return [content.trim()];
  }

  if (!Array.isArray(content)) {
    return [];
  }

  return content
    .flatMap((item) => {
      if (!item || typeof item !== 'object') {
        return [];
      }

      const value = item as Record<string, unknown>;
      if (isNonEmptyString(value.text)) {
        return [value.text.trim()];
      }
      if (isNonEmptyString(value.content)) {
        return [value.content.trim()];
      }

      return [];
    })
    .filter(Boolean);
}

function extractPromptText(attributes?: Record<string, unknown>): string {
  if (!attributes) {
    return '';
  }

  const parsedInput =
    tryParseJson(attributes['input.value_obj']) ??
    tryParseJson(attributes['input.value']);

  if (!parsedInput || typeof parsedInput !== 'object') {
    return '';
  }

  const messages = (parsedInput as Record<string, unknown>).messages;
  if (!Array.isArray(messages)) {
    return '';
  }

  return messages
    .flatMap((message) => {
      if (!message || typeof message !== 'object') {
        return [];
      }

      const value = message as Record<string, unknown>;
      if (value.role !== 'user') {
        return [];
      }

      return extractMessageContentText(value.content);
    })
    .join('\n')
    .trim();
}

function extractCompletionTextFromChoices(choice: Record<string, unknown>): string[] {
  const delta = choice.delta;
  if (delta && typeof delta === 'object') {
    const deltaContent = (delta as Record<string, unknown>).content;
    if (isNonEmptyString(deltaContent)) {
      return [deltaContent.trim()];
    }
  }

  const message = choice.message;
  if (message && typeof message === 'object') {
    const messageContent = (message as Record<string, unknown>).content;
    return extractMessageContentText(messageContent);
  }

  return [];
}

function extractCompletionText(attributes?: Record<string, unknown>): string {
  if (!attributes) {
    return '';
  }

  const parsedOutput =
    tryParseJson(attributes['output.value_obj']) ??
    tryParseJson(attributes['output.value']);

  if (Array.isArray(parsedOutput)) {
    const chunks = parsedOutput.flatMap((item) => {
      if (!item || typeof item !== 'object') {
        return [];
      }

      const value = item as Record<string, unknown>;
      if (Array.isArray(value.choices)) {
        return value.choices.flatMap((choice) =>
          choice && typeof choice === 'object'
            ? extractCompletionTextFromChoices(choice as Record<string, unknown>)
            : [],
        );
      }

      if (isNonEmptyString(value.content)) {
        return [value.content.trim()];
      }

      return [];
    });

    return chunks.join('').trim();
  }

  if (parsedOutput && typeof parsedOutput === 'object') {
    const value = parsedOutput as Record<string, unknown>;
    if (Array.isArray(value.choices)) {
      return value.choices
        .flatMap((choice) =>
          choice && typeof choice === 'object'
            ? extractCompletionTextFromChoices(choice as Record<string, unknown>)
            : [],
        )
        .join('')
        .trim();
    }

    if (isNonEmptyString(value.content)) {
      return value.content.trim();
    }
  }

  return '';
}

function estimateUsageFromSpan(
  span: PhoenixSpanItem,
  projectName?: string,
): TokenUsageEntry | undefined {
  const promptText = extractPromptText(span.attributes);
  const completionText = extractCompletionText(span.attributes);

  if (!promptText && !completionText) {
    return undefined;
  }

  const promptTokens = promptText ? encode(promptText).length : 0;
  const completionTokens = completionText ? encode(completionText).length : 0;

  return normalizeUsage(
    {
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
    },
    projectName,
    true,
  );
}

function pickLargerUsage(
  currentUsage: TokenUsageEntry | undefined,
  nextUsage: TokenUsageEntry | undefined,
): TokenUsageEntry | undefined {
  if (!nextUsage) {
    return currentUsage;
  }

  if (!currentUsage) {
    return nextUsage;
  }

  return nextUsage.totalTokens > currentUsage.totalTokens
    ? nextUsage
    : currentUsage;
}

async function listProjectNames(baseUrl: string, apiKey?: string): Promise<string[]> {
  const { payload } = await fetchPhoenixJson<
    PhoenixCollectionResponse<PhoenixProjectItem>
  >(`${baseUrl}/v1/projects`, apiKey);

  return (payload.data || [])
    .map((project) => project.name)
    .filter((name): name is string => isNonEmptyString(name));
}

async function resolveFromTraceEndpoint(
  projectName: string,
  baseUrl: string,
  apiKey: string | undefined,
  traceIds: string[],
): Promise<Record<string, TokenUsageEntry>> {
  const unresolvedTraceIds = new Set(traceIds);
  const tokenUsageByTraceId: Record<string, TokenUsageEntry> = {};

  let cursor: string | undefined;
  let pagesFetched = 0;

  while (unresolvedTraceIds.size > 0 && pagesFetched < MAX_PAGES) {
    const query = new URLSearchParams({
      limit: String(TRACE_PAGE_LIMIT),
    });

    if (cursor) {
      query.set('cursor', cursor);
    }

    const { payload } = await fetchPhoenixJson<
      PhoenixCollectionResponse<PhoenixTraceItem>
    >(
      `${baseUrl}/v1/projects/${encodeURIComponent(projectName)}/traces?${query.toString()}`,
      apiKey,
    );

    const traces = Array.isArray(payload.data)
      ? payload.data
      : Array.isArray(payload.traces)
        ? payload.traces
        : [];

    traces.forEach((trace) => {
      const traceId = trace.trace_id;
      if (!traceId || !unresolvedTraceIds.has(traceId)) {
        return;
      }

      const usage = extractReportedUsageFromTrace(trace, projectName);
      if (!usage) {
        return;
      }

      tokenUsageByTraceId[traceId] = pickLargerUsage(
        tokenUsageByTraceId[traceId],
        usage,
      )!;
      unresolvedTraceIds.delete(traceId);
    });

    const nextCursor = payload.next_cursor || payload.nextCursor || undefined;
    if (!nextCursor) {
      break;
    }

    cursor = nextCursor;
    pagesFetched += 1;
  }

  return tokenUsageByTraceId;
}

async function resolveFromSpanEndpoint(
  projectName: string,
  baseUrl: string,
  apiKey: string | undefined,
  traceIds: string[],
): Promise<Record<string, TokenUsageEntry>> {
  const unresolvedTraceIds = new Set(traceIds);
  const reportedUsageByTraceId: Record<string, TokenUsageEntry> = {};
  const estimatedUsageByTraceId: Record<string, TokenUsageEntry> = {};

  let cursor: string | undefined;
  let pagesFetched = 0;

  while (unresolvedTraceIds.size > 0 && pagesFetched < MAX_PAGES) {
    const query = new URLSearchParams({
      limit: String(TRACE_PAGE_LIMIT),
    });

    if (cursor) {
      query.set('cursor', cursor);
    }

    const { payload } = await fetchPhoenixJson<
      PhoenixCollectionResponse<PhoenixSpanItem>
    >(
      `${baseUrl}/v1/projects/${encodeURIComponent(projectName)}/spans?${query.toString()}`,
      apiKey,
    );

    const spans = Array.isArray(payload.data) ? payload.data : [];

    spans.forEach((span) => {
      const traceId = span.context?.trace_id;
      if (!traceId || !unresolvedTraceIds.has(traceId)) {
        return;
      }

      const reportedUsage = extractReportedUsageFromTrace(span, projectName);
      if (reportedUsage) {
        reportedUsageByTraceId[traceId] = pickLargerUsage(
          reportedUsageByTraceId[traceId],
          reportedUsage,
        )!;
        return;
      }

      const estimatedUsage = estimateUsageFromSpan(span, projectName);
      if (estimatedUsage) {
        estimatedUsageByTraceId[traceId] = pickLargerUsage(
          estimatedUsageByTraceId[traceId],
          estimatedUsage,
        )!;
      }
    });

    unresolvedTraceIds.forEach((traceId) => {
      if (reportedUsageByTraceId[traceId] || estimatedUsageByTraceId[traceId]) {
        unresolvedTraceIds.delete(traceId);
      }
    });

    const nextCursor = payload.next_cursor || payload.nextCursor || undefined;
    if (!nextCursor) {
      break;
    }

    cursor = nextCursor;
    pagesFetched += 1;
  }

  const tokenUsageByTraceId: Record<string, TokenUsageEntry> = {};

  traceIds.forEach((traceId) => {
    const usage = reportedUsageByTraceId[traceId] || estimatedUsageByTraceId[traceId];
    if (usage) {
      tokenUsageByTraceId[traceId] = usage;
    }
  });

  return tokenUsageByTraceId;
}

export async function resolvePhoenixTokenUsage(
  traceIds: string[],
): Promise<PhoenixTokenUsageResponse> {
  const uniqueTraceIds = Array.from(
    new Set(traceIds.filter((traceId) => typeof traceId === 'string' && traceId.trim().length > 0)),
  );

  const configuredProjectName =
    process.env.PHOENIX_PROJECT_NAME ||
    process.env.NEXT_PUBLIC_PHOENIX_PROJECT_NAME ||
    'nemo_internal_llm';

  if (uniqueTraceIds.length === 0) {
    return {
      tokenUsageByTraceId: {},
      phoenixAvailable: false,
      projectName: configuredProjectName,
    };
  }

  const configuredBaseUrl =
    process.env.PHOENIX_BASE_URL ||
    process.env.NEXT_PUBLIC_PHOENIX_BASE_URL ||
    'http://localhost:6006';

  const apiKey = process.env.PHOENIX_API_KEY;
  const baseUrl = normalizePhoenixBaseUrl(configuredBaseUrl);
  const availableProjects = await listProjectNames(baseUrl, apiKey);

  const candidateProjects = Array.from(
    new Set(
      [configuredProjectName, ...availableProjects].filter((name) => isNonEmptyString(name)),
    ),
  );

  const tokenUsageByTraceId: Record<string, TokenUsageEntry> = {};
  const unresolvedTraceIds = new Set(uniqueTraceIds);

  for (const projectName of candidateProjects) {
    if (unresolvedTraceIds.size === 0) {
      break;
    }

    const unresolvedList = Array.from(unresolvedTraceIds);
    let projectResults: Record<string, TokenUsageEntry> = {};

    try {
      projectResults = await resolveFromTraceEndpoint(
        projectName,
        baseUrl,
        apiKey,
        unresolvedList,
      );
    } catch {
      projectResults = {};
    }

    unresolvedList.forEach((traceId) => {
      const usage = projectResults[traceId];
      if (usage) {
        tokenUsageByTraceId[traceId] = usage;
        unresolvedTraceIds.delete(traceId);
      }
    });

    if (unresolvedTraceIds.size === 0) {
      continue;
    }

    try {
      const spanResults = await resolveFromSpanEndpoint(
        projectName,
        baseUrl,
        apiKey,
        Array.from(unresolvedTraceIds),
      );

      Object.entries(spanResults).forEach(([traceId, usage]) => {
        tokenUsageByTraceId[traceId] = usage;
        unresolvedTraceIds.delete(traceId);
      });
    } catch {
      // Some Phoenix versions or missing projects return 404 per project.
      // Continue trying the remaining projects instead of failing the whole lookup.
    }
  }

  return {
    tokenUsageByTraceId,
    phoenixAvailable: true,
    projectName: candidateProjects[0] || configuredProjectName,
  };
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const traceIds = Array.isArray(req.body?.traceIds) ? req.body.traceIds : [];
    const payload = await resolvePhoenixTokenUsage(traceIds);
    return res.status(200).json(payload);
  } catch (error) {
    console.error('Error fetching Phoenix token usage:', error);

    const message =
      error instanceof Error ? error.message : 'Failed to fetch Phoenix token usage';

    return res.status(503).json({
      error: message,
      phoenixAvailable: false,
      tokenUsageByTraceId: {},
    });
  }
}
