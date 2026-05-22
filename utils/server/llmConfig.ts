import fs from 'node:fs/promises';
import path from 'node:path';

import type {
  LlmConnectionTestResult,
  LlmManagementState,
  ManagedLlmConfig,
} from '@/types/llmManagement';

const TOP_LEVEL_SECTION_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]*:\s*$/;
const LLM_ENTRY_PATTERN = /^  ([A-Za-z0-9_-]+):\s*$/;
const ENV_TEMPLATE_PATTERN = /^\$\{([A-Za-z_][A-Za-z0-9_]*)(?:(:-|-)([^}]*))?\}$/;

function unquoteYamlValue(value: string) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }

  return trimmed;
}

function quoteYamlString(value: string) {
  return JSON.stringify(value ?? '');
}

function readScalar(entryLines: string[], key: string) {
  const prefix = `    ${key}:`;
  const line = entryLines.find((item) => item.startsWith(prefix));
  if (!line) {
    return '';
  }

  return unquoteYamlValue(line.slice(prefix.length));
}

function findSectionRange(lines: string[], sectionName: string) {
  const start = lines.findIndex((line) => line.trim() === `${sectionName}:`);
  if (start === -1) {
    return null;
  }

  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (TOP_LEVEL_SECTION_PATTERN.test(lines[index])) {
      end = index;
      break;
    }
  }

  return { start, end };
}

function parseLlmsSection(lines: string[]) {
  const range = findSectionRange(lines, 'llms');
  if (!range) {
    return [];
  }

  const entries: ManagedLlmConfig[] = [];
  const sectionLines = lines.slice(range.start + 1, range.end);

  for (let index = 0; index < sectionLines.length; index += 1) {
    const line = sectionLines[index];
    const match = line.match(LLM_ENTRY_PATTERN);
    if (!match) {
      continue;
    }

    const id = match[1];
    const entryLines: string[] = [];
    index += 1;

    while (index < sectionLines.length && !LLM_ENTRY_PATTERN.test(sectionLines[index])) {
      entryLines.push(sectionLines[index]);
      index += 1;
    }

    index -= 1;

    const provider = readScalar(entryLines, '_type');
    if (provider !== 'openai') {
      continue;
    }

    const temperatureValue = readScalar(entryLines, 'temperature');
    const parsedTemperature = Number.parseFloat(temperatureValue || '0');

    entries.push({
      id,
      provider: 'openai',
      apiType:
        readScalar(entryLines, 'api_type') === 'responses'
          ? 'responses'
          : 'chat_completion',
      baseUrl: readScalar(entryLines, 'base_url'),
      apiKey: readScalar(entryLines, 'api_key'),
      modelName: readScalar(entryLines, 'model_name'),
      temperature: Number.isFinite(parsedTemperature) ? parsedTemperature : 0,
    });
  }

  return entries;
}

function parseSelectedLlm(lines: string[]) {
  const range = findSectionRange(lines, 'workflow');
  if (!range) {
    return '';
  }

  const llmLine = lines
    .slice(range.start + 1, range.end)
    .find((line) => line.trimStart().startsWith('llm_name:'));

  if (!llmLine) {
    return '';
  }

  return unquoteYamlValue(llmLine.split(':').slice(1).join(':'));
}

function serializeLlmsSection(llms: ManagedLlmConfig[]) {
  const lines = ['llms:'];

  for (const llm of llms) {
    lines.push(`  ${llm.id}:`);
    lines.push(`    _type: ${llm.provider}`);
    lines.push(`    api_type: ${quoteYamlString(llm.apiType)}`);
    lines.push(`    base_url: ${quoteYamlString(llm.baseUrl)}`);
    lines.push(`    api_key: ${quoteYamlString(llm.apiKey)}`);
    lines.push(`    model_name: ${quoteYamlString(llm.modelName)}`);
    lines.push(`    temperature: ${llm.temperature}`);
    lines.push('    default_headers:');
    lines.push('      Authorization: ""');
  }

  return lines;
}

function replaceSection(lines: string[], sectionName: string, replacement: string[]) {
  const range = findSectionRange(lines, sectionName);
  if (!range) {
    return [...lines, '', ...replacement];
  }

  return [...lines.slice(0, range.start), ...replacement, ...lines.slice(range.end)];
}

function updateWorkflowSelectedLlm(lines: string[], selectedLlmId: string) {
  const range = findSectionRange(lines, 'workflow');
  if (!range) {
    return lines;
  }

  const updated = [...lines];
  let replaced = false;

  for (let index = range.start + 1; index < range.end; index += 1) {
    if (updated[index].trimStart().startsWith('llm_name:')) {
      updated[index] = `  llm_name: ${selectedLlmId}`;
      replaced = true;
      break;
    }
  }

  if (!replaced) {
    updated.splice(range.start + 1, 0, `  llm_name: ${selectedLlmId}`);
  }

  return updated;
}

function normalizeState(state: LlmManagementState): LlmManagementState {
  const llms = state.llms
    .map((llm) => ({
      ...llm,
      id: llm.id.trim(),
      baseUrl: llm.baseUrl.trim(),
      apiKey: llm.apiKey.trim(),
      modelName: llm.modelName.trim(),
      temperature: Number.isFinite(llm.temperature) ? llm.temperature : 0,
    }))
    .filter((llm) => llm.id && llm.baseUrl && llm.modelName);

  const selectedLlmId =
    llms.find((llm) => llm.id === state.selectedLlmId)?.id ?? llms[0]?.id ?? '';

  return {
    ...state,
    selectedLlmId,
    llms,
  };
}

function buildChatCompletionsUrl(baseUrl: string) {
  return `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
}

type ResolvedTemplateValue = {
  envName?: string;
  source: 'default' | 'empty' | 'env' | 'literal' | 'missing_env';
  summary: string;
  value: string;
};

function resolveTemplateValue(rawValue: string): ResolvedTemplateValue {
  const trimmedValue = rawValue.trim();

  if (!trimmedValue || trimmedValue === 'api.key.empty') {
    return {
      value: '',
      source: 'empty',
      summary: trimmedValue === 'api.key.empty' ? 'empty sentinel value' : 'empty value',
    };
  }

  const templateMatch = trimmedValue.match(ENV_TEMPLATE_PATTERN);
  if (!templateMatch) {
    return {
      value: rawValue,
      source: 'literal',
      summary: 'literal value from form input',
    };
  }

  const [, envName, fallbackOperator, fallbackValue = ''] = templateMatch;
  const envValue = process.env[envName];

  if (envValue !== undefined && envValue !== '') {
    return {
      envName,
      value: envValue,
      source: 'env',
      summary: `resolved from environment variable ${envName}`,
    };
  }

  if (fallbackOperator) {
    return {
      envName,
      value: fallbackValue,
      source: 'default',
      summary: `environment variable ${envName} was not set, fallback from placeholder was used`,
    };
  }

  return {
    envName,
    value: '',
    source: 'missing_env',
    summary: `environment variable ${envName} is not set`,
  };
}

function summarizeProxyEnvironment() {
  return [
    `HTTP_PROXY=${process.env.HTTP_PROXY || '(unset)'}`,
    `HTTPS_PROXY=${process.env.HTTPS_PROXY || '(unset)'}`,
    `NO_PROXY=${process.env.NO_PROXY || '(unset)'}`,
  ].join('\n');
}

function summarizeError(error: unknown) {
  if (!(error instanceof Error)) {
    return String(error);
  }

  const cause = 'cause' in error ? Reflect.get(error, 'cause') : undefined;
  const causeMessage =
    cause instanceof Error
      ? cause.message
      : typeof cause === 'string'
        ? cause
        : cause
          ? JSON.stringify(cause)
          : '';

  return causeMessage ? `${error.message}\nCause: ${causeMessage}` : error.message;
}

export function getManagedConfigPath() {
  return (
    process.env.NAT_MANAGED_CONFIG_PATH ||
    process.env.TEST_CONFIG_PATH ||
    path.resolve(process.cwd(), '..', 'configs', 'internal_llm.config.yml')
  );
}

export async function readLlmManagementState(configPath = getManagedConfigPath()): Promise<LlmManagementState> {
  const content = await fs.readFile(configPath, 'utf8');
  const lines = content.split(/\r?\n/);
  const llms = parseLlmsSection(lines);
  const selectedLlmId = parseSelectedLlm(lines) || llms[0]?.id || '';

  return {
    configPath,
    selectedLlmId,
    llms,
  };
}

export async function writeLlmManagementState(
  nextState: LlmManagementState,
  configPath = nextState.configPath || getManagedConfigPath(),
) {
  const normalizedState = normalizeState({ ...nextState, configPath });
  const content = await fs.readFile(configPath, 'utf8');
  const originalLines = content.split(/\r?\n/);
  const llmSectionLines = serializeLlmsSection(normalizedState.llms);
  const withLlms = replaceSection(originalLines, 'llms', llmSectionLines);
  const withSelectedLlm = updateWorkflowSelectedLlm(withLlms, normalizedState.selectedLlmId);

  await fs.writeFile(configPath, `${withSelectedLlm.join('\n').replace(/\n+$/, '\n')}`, 'utf8');

  return normalizedState;
}

export async function testLlmConnection(llm: ManagedLlmConfig): Promise<LlmConnectionTestResult> {
  const resolvedBaseUrl = resolveTemplateValue(llm.baseUrl);
  const resolvedModelName = resolveTemplateValue(llm.modelName);
  const resolvedApiKey = resolveTemplateValue(llm.apiKey);
  const chatCompletionsUrl = buildChatCompletionsUrl(resolvedBaseUrl.value || llm.baseUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (resolvedBaseUrl.source === 'missing_env' || resolvedModelName.source === 'missing_env') {
    const missingField = resolvedBaseUrl.source === 'missing_env' ? 'Base URL' : 'Model Name';
    const missingSummary =
      resolvedBaseUrl.source === 'missing_env' ? resolvedBaseUrl.summary : resolvedModelName.summary;

    return {
      ok: false,
      status: 400,
      message: 'Connection test failed.',
      preview: [
        `${missingField} placeholder could not be resolved.`,
        missingSummary,
      ].join('\n'),
    };
  }

  if (resolvedApiKey.source === 'missing_env') {
    return {
      ok: false,
      status: 400,
      message: 'Connection test failed.',
      preview: [
        'API key placeholder could not be resolved.',
        resolvedApiKey.summary,
        summarizeProxyEnvironment(),
      ].join('\n'),
    };
  }

  if (resolvedApiKey.value) {
    headers.Authorization = `Bearer ${resolvedApiKey.value}`;
  }

  try {
    const response = await fetch(chatCompletionsUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: resolvedModelName.value || llm.modelName,
        messages: [
          {
            role: 'user',
            content: 'Reply with the single word OK.',
          },
        ],
        temperature: llm.temperature,
        max_tokens: 16,
        stream: false,
      }),
    });

    const responseText = await response.text();
    let message = responseText;

    try {
      const parsed = JSON.parse(responseText) as {
        error?: { message?: string };
        choices?: Array<{ message?: { content?: string } }>;
      };
      message =
        parsed.choices?.[0]?.message?.content ||
        parsed.error?.message ||
        responseText;
    } catch {
      message = responseText;
    }

    const previewLines = [message.slice(0, 200)];
    if (!response.ok) {
      previewLines.push(
        `Request URL: ${chatCompletionsUrl}`,
        `Model: ${resolvedModelName.value || llm.modelName}`,
        `API key: ${resolvedApiKey.summary}${resolvedApiKey.envName ? ` (${resolvedApiKey.envName})` : ''}`,
        summarizeProxyEnvironment(),
      );
    }

    return {
      ok: response.ok,
      status: response.status,
      message: response.ok ? 'Connection test succeeded.' : 'Connection test failed.',
      preview: previewLines.join('\n'),
    };
  }

  catch (error) {
    return {
      ok: false,
      status: 502,
      message: 'Connection test failed.',
      preview: [
        `Network error while calling ${chatCompletionsUrl}`,
        `Model: ${resolvedModelName.value || llm.modelName}`,
        `API key: ${resolvedApiKey.summary}${resolvedApiKey.envName ? ` (${resolvedApiKey.envName})` : ''}`,
        summarizeProxyEnvironment(),
        `Error: ${summarizeError(error)}`,
      ].join('\n'),
    };
  }
}
