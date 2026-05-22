import fs from 'node:fs/promises';
import path from 'node:path';

import YAML from 'yaml';

import type {
  AgentConnectionTestResult,
  AgentManagementState,
  ManagedAgentConfig,
} from '@/types/agentManagement';

function createDefaultGithubAgent(): ManagedAgentConfig {
  return {
    id: 'github_agent',
    name: 'GitHub Agent',
    description: 'GitHub specialist agent that routes requests to the connected GitHub MCP server.',
    enabled: true,
    llmName: 'private_gateway_llm',
    mcpEnabled: true,
    mcp: {
      transport: 'streamable-http',
      url: 'https://code.sdsdev.co.kr/mcp',
      command: '',
      argsText: '',
      authProvider: 'github',
      customHeadersText: '',
    },
  };
}

function getDefaultState(configPath: string): AgentManagementState {
  const githubAgent = createDefaultGithubAgent();
  return {
    configPath,
    selectedAgentId: githubAgent.id,
    agents: [githubAgent],
  };
}

type RawConfigMap = Record<string, unknown>;

function toRecord(value: unknown): RawConfigMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  return value as RawConfigMap;
}

function toStringRecord(value: unknown): Record<string, string> {
  const record = toRecord(value);
  return Object.fromEntries(Object.entries(record).map(([key, item]) => [String(key), String(item)]));
}

function titleFromAgentId(agentId: string) {
  return agentId
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function inferAgentDescription(agentId: string) {
  if (agentId.includes('github')) {
    return 'GitHub specialist agent that routes requests to the connected GitHub MCP server.';
  }

  if (agentId.includes('confluence')) {
    return 'Confluence specialist agent that routes requests to the connected Confluence MCP server.';
  }

  if (agentId.includes('jira')) {
    return 'Jira specialist agent that routes requests to the connected Jira MCP server.';
  }

  return 'Specialist agent that routes requests to its connected MCP server.';
}

function parseManagedAgentsFromNatConfig(rawConfig: string): ManagedAgentConfig[] {
  const parsed = YAML.parse(rawConfig) as RawConfigMap;
  const functions = toRecord(parsed.functions);
  const functionGroups = toRecord(parsed.function_groups);
  const workflow = toRecord(parsed.workflow);
  const workflowToolNames = Array.isArray(workflow.tool_names) ? workflow.tool_names.map(String) : [];
  const agentToolNames = workflowToolNames.filter((toolName) => toolName.endsWith('_tool'));

  const agents = agentToolNames
    .map((toolName) => {
      const wrapper = toRecord(functions[toolName]);
      if (String(wrapper._type || '') !== 'specialist_agent_wrapper') {
        return null;
      }

      const agentId = String(wrapper.agent_name || '').trim();
      if (!agentId) {
        return null;
      }

      const agent = toRecord(functions[agentId]);
      const agentToolNames = Array.isArray(agent.tool_names) ? agent.tool_names.map(String) : [];
      const mcpGroupName = agentToolNames.find((name) => name.endsWith('_mcp_tools')) || '';
      const mcpGroup = toRecord(functionGroups[mcpGroupName]);
      const server = toRecord(mcpGroup.server);
      const customHeaders = toStringRecord(server.custom_headers);

      return normalizeAgent({
        id: agentId,
        name: String(agent.description || '').trim()
          ? titleFromAgentId(agentId)
          : titleFromAgentId(agentId),
        description: String(agent.description || '').trim() || inferAgentDescription(agentId),
        enabled: true,
        llmName: String(agent.llm_name || 'private_gateway_llm'),
        mcpEnabled: Boolean(mcpGroupName),
        mcp: {
          transport: (String(server.transport || 'streamable-http') as ManagedAgentConfig['mcp']['transport']),
          url: String(server.url || ''),
          command: String(server.command || ''),
          argsText: Array.isArray(server.args) ? server.args.map(String).join(' ') : '',
          authProvider: String(server.auth_provider || ''),
          customHeadersText: Object.keys(customHeaders).length ? JSON.stringify(customHeaders, null, 2) : '',
        },
      });
    })
    .filter((agent): agent is ManagedAgentConfig => Boolean(agent));

  return agents;
}

async function buildDefaultState(configPath: string): Promise<AgentManagementState> {
  const managedConfigPath = process.env.NAT_MANAGED_CONFIG_PATH || process.env.TEST_CONFIG_PATH;
  if (!managedConfigPath) {
    return getDefaultState(configPath);
  }

  try {
    const rawConfig = await fs.readFile(managedConfigPath, 'utf-8');
    const agents = parseManagedAgentsFromNatConfig(rawConfig);
    if (!agents.length) {
      return getDefaultState(configPath);
    }

    return {
      configPath,
      selectedAgentId: agents[0]?.id ?? '',
      agents,
    };
  } catch {
    return getDefaultState(configPath);
  }
}

function normalizeText(value: string) {
  return value.trim();
}

function normalizeAgent(agent: ManagedAgentConfig): ManagedAgentConfig {
  return {
    ...agent,
    id: normalizeText(agent.id),
    name: normalizeText(agent.name),
    description: agent.description.trim(),
    llmName: normalizeText(agent.llmName),
    mcp: {
      ...agent.mcp,
      url: agent.mcp.url.trim(),
      command: agent.mcp.command.trim(),
      argsText: agent.mcp.argsText.trim(),
      authProvider: agent.mcp.authProvider.trim(),
      customHeadersText: agent.mcp.customHeadersText.trim(),
    },
  };
}

function normalizeState(state: AgentManagementState): AgentManagementState {
  const agents = state.agents
    .map(normalizeAgent)
    .filter((agent) => agent.id && agent.name && agent.llmName);

  const selectedAgentId =
    agents.find((agent) => agent.id === state.selectedAgentId)?.id ?? agents[0]?.id ?? '';

  return {
    configPath: state.configPath,
    selectedAgentId,
    agents,
  };
}

function safeJsonParseRecord(rawValue: string): Record<string, string> {
  if (!rawValue.trim()) {
    return {};
  }

  const parsed = JSON.parse(rawValue);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Custom headers must be a JSON object.');
  }

  return Object.fromEntries(
    Object.entries(parsed).map(([key, value]) => [String(key), String(value)]),
  );
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

export function getAgentRegistryPath() {
  const managedConfigPath = process.env.NAT_MANAGED_CONFIG_PATH || process.env.TEST_CONFIG_PATH;
  if (managedConfigPath) {
    return path.join(path.dirname(managedConfigPath), 'agent_registry.json');
  }

  return path.resolve(process.cwd(), '../configs/agent_registry.json');
}

export async function readAgentManagementState(
  configPath = getAgentRegistryPath(),
): Promise<AgentManagementState> {
  try {
    const raw = await fs.readFile(configPath, 'utf-8');
    const parsed = JSON.parse(raw) as AgentManagementState;
    return normalizeState({
      configPath,
      selectedAgentId: parsed.selectedAgentId || '',
      agents: Array.isArray(parsed.agents) ? parsed.agents : [],
    });
  } catch (error) {
    const nodeError = error as NodeJS.ErrnoException;
    if (nodeError.code === 'ENOENT') {
      return buildDefaultState(configPath);
    }

    throw error;
  }
}

export async function writeAgentManagementState(
  nextState: AgentManagementState,
  configPath = getAgentRegistryPath(),
): Promise<AgentManagementState> {
  const normalized = normalizeState({
    ...nextState,
    configPath,
  });

  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await fs.writeFile(configPath, JSON.stringify(normalized, null, 2) + '\n', 'utf-8');

  return normalized;
}

export async function testAgentConnection(
  agent: ManagedAgentConfig,
): Promise<AgentConnectionTestResult> {
  const normalized = normalizeAgent(agent);

  if (!normalized.mcpEnabled) {
    return {
      ok: true,
      status: 200,
      message: 'MCP를 사용하지 않는 에이전트입니다. 추가 연결 테스트는 필요하지 않습니다.',
    };
  }

  if (normalized.mcp.transport === 'stdio') {
    if (!normalized.mcp.command) {
      return {
        ok: false,
        status: 400,
        message: 'stdio transport는 command 값이 필요합니다.',
      };
    }

    return {
      ok: true,
      status: 200,
      message: 'stdio 설정 형식은 유효합니다. 실제 프로세스 실행 테스트는 NAT 런타임 통합 단계에서 확인됩니다.',
      preview: normalized.mcp.argsText || '(no args)',
    };
  }

  if (!normalized.mcp.url) {
    return {
      ok: false,
      status: 400,
      message: 'HTTP 기반 transport는 URL 값이 필요합니다.',
    };
  }

  let headers: Record<string, string> = {
    Accept: 'application/json, text/event-stream, */*',
  };

  if (normalized.mcp.customHeadersText) {
    headers = {
      ...headers,
      ...safeJsonParseRecord(normalized.mcp.customHeadersText),
    };
  }

  const startedAt = Date.now();

  try {
    const response = await fetchWithTimeout(
      normalized.mcp.url,
      {
        method: 'GET',
        headers,
      },
      5000,
    );
    const elapsedMs = Date.now() - startedAt;
    const preview = (await response.text()).slice(0, 280);
    const okStatuses = new Set([200, 204, 400, 401, 403, 405, 406]);
    const ok = okStatuses.has(response.status);

    return {
      ok,
      status: response.status,
      message: ok
        ? 'MCP endpoint에 도달했습니다.'
        : '응답은 받았지만 MCP endpoint로 보기 어려운 상태 코드였습니다.',
      preview,
      latencyMs: elapsedMs,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return {
      ok: false,
      status: 502,
      message: 'MCP endpoint 연결 테스트에 실패했습니다.',
      preview: message,
      latencyMs: Date.now() - startedAt,
    };
  }
}
