'use client';

import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import {
  IconCircleCheck,
  IconLoader2,
  IconPlayerPlay,
  IconPlus,
  IconRefresh,
  IconTrash,
} from '@tabler/icons-react';

import type {
  AgentConnectionTestResult,
  AgentManagementState,
  ManagedAgentConfig,
  ManagedMcpTransport,
} from '@/types/agentManagement';

interface EditableAgent {
  localId: string;
  value: ManagedAgentConfig;
}

interface EditableAgentState {
  configPath: string;
  selectedLocalId: string;
  agents: EditableAgent[];
}

function createLocalId() {
  return `agent-row-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createEmptyAgent(): ManagedAgentConfig {
  return {
    id: `agent_${Date.now()}`,
    name: 'New Agent',
    description: '',
    enabled: true,
    llmName: 'private_gateway_llm',
    mcpEnabled: true,
    mcp: {
      transport: 'streamable-http',
      url: '',
      command: '',
      argsText: '',
      authProvider: '',
      customHeadersText: '',
    },
  };
}

function toEditableState(state: AgentManagementState): EditableAgentState {
  const agents = state.agents.map((agent) => ({
    localId: createLocalId(),
    value: agent,
  }));

  const selectedLocalId =
    agents.find((agent) => agent.value.id === state.selectedAgentId)?.localId ?? agents[0]?.localId ?? '';

  return {
    configPath: state.configPath,
    selectedLocalId,
    agents,
  };
}

function toPersistedState(state: EditableAgentState): AgentManagementState {
  const selectedAgent =
    state.agents.find((agent) => agent.localId === state.selectedLocalId)?.value ?? state.agents[0]?.value;

  return {
    configPath: state.configPath,
    selectedAgentId: selectedAgent?.id ?? '',
    agents: state.agents.map((agent) => agent.value),
  };
}

function transportLabel(transport: ManagedMcpTransport) {
  if (transport === 'streamable-http') {
    return 'Streamable HTTP';
  }

  if (transport === 'stdio') {
    return 'STDIO';
  }

  return 'SSE';
}

export function AgentManagementPanel({
  focus = 'agent',
}: {
  focus?: 'agent' | 'mcp';
}) {
  const [state, setState] = useState<EditableAgentState | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [testingIds, setTestingIds] = useState<string[]>([]);
  const [testResults, setTestResults] = useState<Record<string, AgentConnectionTestResult>>({});

  const selectedAgent = useMemo(
    () => state?.agents.find((agent) => agent.localId === state.selectedLocalId) ?? null,
    [state],
  );

  const loadState = async () => {
    setIsLoading(true);
    setLoadError('');

    try {
      const response = await fetch('/api/agent-management');
      const data = (await response.json()) as AgentManagementState & { error?: string };

      if (!response.ok) {
        throw new Error(data.error || 'Failed to load agent registry.');
      }

      setState(toEditableState(data));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load agent registry.';
      setLoadError(message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadState();
  }, []);

  const clearTestResult = (localId: string) => {
    setTestResults((current) => {
      const next = { ...current };
      delete next[localId];
      return next;
    });
  };

  const updateAgent = (localId: string, patch: Partial<ManagedAgentConfig>) => {
    clearTestResult(localId);

    setState((current) => {
      if (!current) {
        return current;
      }

      return {
        ...current,
        agents: current.agents.map((agent) =>
          agent.localId === localId ? { ...agent, value: { ...agent.value, ...patch } } : agent,
        ),
      };
    });
  };

  const updateMcp = (localId: string, patch: Partial<ManagedAgentConfig['mcp']>) => {
    clearTestResult(localId);

    setState((current) => {
      if (!current) {
        return current;
      }

      return {
        ...current,
        agents: current.agents.map((agent) =>
          agent.localId === localId
            ? {
                ...agent,
                value: {
                  ...agent.value,
                  mcp: { ...agent.value.mcp, ...patch },
                },
              }
            : agent,
        ),
      };
    });
  };

  const addAgent = () => {
    setState((current) => {
      const nextAgent = {
        localId: createLocalId(),
        value: createEmptyAgent(),
      };

      if (!current) {
        return {
          configPath: '',
          selectedLocalId: nextAgent.localId,
          agents: [nextAgent],
        };
      }

      return {
        ...current,
        selectedLocalId: nextAgent.localId,
        agents: [...current.agents, nextAgent],
      };
    });
  };

  const removeAgent = (localId: string) => {
    clearTestResult(localId);
    setState((current) => {
      if (!current) {
        return current;
      }

      const nextAgents = current.agents.filter((agent) => agent.localId !== localId);
      return {
        ...current,
        agents: nextAgents,
        selectedLocalId:
          current.selectedLocalId === localId ? nextAgents[0]?.localId || '' : current.selectedLocalId,
      };
    });
  };

  const testSelectedAgent = async () => {
    if (!selectedAgent) {
      toast.error('테스트할 Agent를 먼저 선택해 주세요.');
      return;
    }

    const { localId, value } = selectedAgent;
    setTestingIds((current) => [...current, localId]);
    clearTestResult(localId);

    try {
      const response = await fetch('/api/agent-management/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(value),
      });
      const data = (await response.json()) as AgentConnectionTestResult & { error?: string };
      const result = response.ok
        ? data
        : {
            ok: false,
            status: data.status || response.status,
            message: data.error || data.message || 'Agent connection test failed.',
            preview: data.preview,
            latencyMs: data.latencyMs,
          };

      setTestResults((current) => ({
        ...current,
        [localId]: result,
      }));

      if (result.ok) {
        toast.success(`${value.name} 연결 테스트 성공`);
      } else {
        toast.error(`${value.name} 연결 테스트 실패`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Agent connection test failed.';
      setTestResults((current) => ({
        ...current,
        [localId]: {
          ok: false,
          status: 500,
          message: 'Agent connection test failed.',
          preview: message,
        },
      }));
      toast.error(`${value.name} 연결 테스트 실패`);
    } finally {
      setTestingIds((current) => current.filter((item) => item !== localId));
    }
  };

  const saveState = async () => {
    if (!state) {
      return;
    }

    if (state.agents.some((agent) => !agent.value.id.trim() || !agent.value.name.trim() || !agent.value.llmName.trim())) {
      toast.error('모든 Agent 항목에 ID, Name, LLM Name을 입력해 주세요.');
      return;
    }

    if (new Set(state.agents.map((agent) => agent.value.id.trim())).size !== state.agents.length) {
      toast.error('Agent ID는 중복될 수 없습니다.');
      return;
    }

    if (selectedAgent?.value.mcpEnabled && !testResults[selectedAgent.localId]?.ok) {
      toast.error('선택한 Agent는 MCP 연결 테스트를 먼저 통과해야 등록할 수 있습니다.');
      return;
    }

    setIsSaving(true);

    try {
      const payload = toPersistedState(state);
      const response = await fetch('/api/agent-management', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as AgentManagementState & {
        error?: string;
        message?: string;
      };

      if (!response.ok) {
        throw new Error(data.error || 'Failed to save agent registry.');
      }

      setState(toEditableState(data));
      toast.success(data.message || 'Agent registry saved.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to save agent registry.';
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <section className="rounded-[28px] border border-white/10 bg-[#18191d] p-6 text-zinc-300">
        <div className="flex items-center gap-3">
          <IconLoader2 className="animate-spin" size={18} />
          <span>Agent registry를 불러오는 중입니다.</span>
        </div>
      </section>
    );
  }

  if (loadError || !state) {
    return (
      <section className="rounded-[28px] border border-rose-500/30 bg-rose-500/10 p-6 text-rose-100">
        <p className="text-lg font-semibold">Agent registry를 불러오지 못했습니다.</p>
        <p className="mt-2 text-sm text-rose-200/90">{loadError || 'Unknown error'}</p>
        <button
          className="mt-4 inline-flex items-center gap-2 rounded-full border border-rose-200/30 px-4 py-2 text-sm transition hover:border-rose-100 hover:text-white"
          onClick={() => void loadState()}
          type="button"
        >
          <IconRefresh size={16} />
          다시 시도
        </button>
      </section>
    );
  }

  const selectedTestResult = selectedAgent ? testResults[selectedAgent.localId] : null;
  const isTestingSelected = selectedAgent ? testingIds.includes(selectedAgent.localId) : false;

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-[28px] border border-white/10 bg-[#18191d] p-6 shadow-[0_20px_60px_rgba(0,0,0,0.28)]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-emerald-300/80">
              Agent First Registration
            </p>
            <h2 className="mt-2 text-2xl font-semibold text-white">Agent 등록 안에 MCP를 묶는 화면</h2>
            <p className="mt-3 max-w-3xl text-sm leading-7 text-zinc-300">
              오케스트레이션은 Agent만 보고, 각 Agent가 필요한 MCP 서버를 내부에 품도록 등록하는 화면입니다.
              현재 저장 결과는
              <span className="mx-1 font-semibold text-white">agent registry</span>
              로 관리되며, 선택한 Agent는 MCP 테스트를 통과한 뒤에만 저장할 수 있습니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              className="inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-sm text-zinc-200 transition hover:border-emerald-400 hover:text-white"
              onClick={addAgent}
              type="button"
            >
              <IconPlus size={16} />
              Agent 추가
            </button>
            <button
              className="inline-flex items-center gap-2 rounded-full bg-emerald-400 px-4 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={isSaving}
              onClick={() => void saveState()}
              type="button"
            >
              {isSaving ? <IconLoader2 className="animate-spin" size={16} /> : <IconCircleCheck size={16} />}
              Agent 저장
            </button>
          </div>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-3">
          <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
            <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">Registry Path</p>
            <p className="mt-3 break-all text-sm text-zinc-200">{state.configPath}</p>
          </div>
          <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
            <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">선택된 Agent</p>
            <p className="mt-3 text-sm text-zinc-200">{selectedAgent?.value.name || '선택 안 됨'}</p>
          </div>
          <div className="rounded-3xl border border-sky-400/20 bg-sky-400/10 p-4">
            <p className="text-xs uppercase tracking-[0.18em] text-sky-100/70">현재 목표 구조</p>
            <p className="mt-3 text-sm leading-6 text-sky-50">
              orchestration
              <span className="mx-1 text-sky-200">-&gt;</span>
              agent
              <span className="mx-1 text-sky-200">-&gt;</span>
              mcp server
            </p>
          </div>
        </div>
      </section>

      <section className="grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
        <div className="rounded-[28px] border border-white/10 bg-[#18191d] p-5 shadow-[0_20px_60px_rgba(0,0,0,0.18)]">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">Agent Catalog</p>
              <h3 className="mt-2 text-lg font-semibold text-white">등록 대상 Agent</h3>
            </div>
            <span className="rounded-full border border-white/10 bg-black/20 px-3 py-1 text-xs text-zinc-300">
              {state.agents.length} agents
            </span>
          </div>

          <div className="mt-4 space-y-3">
            {state.agents.map((agent) => {
              const isActive = state.selectedLocalId === agent.localId;
              const result = testResults[agent.localId];

              return (
                <button
                  key={agent.localId}
                  className={[
                    'w-full rounded-3xl border px-4 py-4 text-left transition',
                    isActive
                      ? 'border-emerald-400/40 bg-emerald-400/10'
                      : 'border-white/10 bg-black/20 hover:border-white/20',
                  ].join(' ')}
                  onClick={() =>
                    setState((current) =>
                      current ? { ...current, selectedLocalId: agent.localId } : current,
                    )
                  }
                  type="button"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-white">{agent.value.name || '새 Agent'}</p>
                      <p className="mt-1 text-xs text-zinc-400">{agent.value.id || 'id 미입력'}</p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-1 text-[11px] ${
                        agent.value.enabled
                          ? 'bg-emerald-400/15 text-emerald-100'
                          : 'bg-zinc-500/20 text-zinc-300'
                      }`}
                    >
                      {agent.value.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <span className="rounded-full border border-white/10 bg-black/25 px-2.5 py-1 text-[11px] text-zinc-300">
                      {agent.value.llmName}
                    </span>
                    <span className="rounded-full border border-sky-400/20 bg-sky-400/10 px-2.5 py-1 text-[11px] text-sky-100">
                      {agent.value.mcpEnabled ? transportLabel(agent.value.mcp.transport) : 'No MCP'}
                    </span>
                    {result ? (
                      <span
                        className={`rounded-full px-2.5 py-1 text-[11px] ${
                          result.ok ? 'bg-emerald-400/15 text-emerald-100' : 'bg-rose-500/15 text-rose-100'
                        }`}
                      >
                        {result.ok ? 'Test Passed' : 'Test Failed'}
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-[28px] border border-white/10 bg-[#18191d] p-6 shadow-[0_20px_60px_rgba(0,0,0,0.18)]">
          {!selectedAgent ? (
            <p className="text-sm text-zinc-300">선택된 Agent가 없습니다.</p>
          ) : (
            <div className="flex flex-col gap-6">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div>
                  <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                    {focus === 'mcp' ? 'MCP Focused Editor' : 'Agent Editor'}
                  </p>
                  <h3 className="mt-2 text-xl font-semibold text-white">{selectedAgent.value.name || '새 Agent'}</h3>
                  <p className="mt-2 text-sm leading-7 text-zinc-300">
                    Agent 자체 정보와, 그 Agent가 내부적으로 사용할 MCP 연결 정보를 같은 화면에서 관리합니다.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    className="inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-sm text-zinc-200 transition hover:border-emerald-400 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={isTestingSelected}
                    onClick={() => void testSelectedAgent()}
                    type="button"
                  >
                    {isTestingSelected ? (
                      <IconLoader2 className="animate-spin" size={16} />
                    ) : (
                      <IconPlayerPlay size={16} />
                    )}
                    MCP 연결 테스트
                  </button>
                  <button
                    className="inline-flex items-center gap-2 rounded-full border border-rose-400/20 px-4 py-2 text-sm text-rose-200 transition hover:border-rose-300 hover:text-white"
                    onClick={() => removeAgent(selectedAgent.localId)}
                    type="button"
                  >
                    <IconTrash size={16} />
                    삭제
                  </button>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                <label className="block">
                  <span className="mb-2 block text-xs uppercase tracking-[0.16em] text-zinc-500">Agent ID</span>
                  <input
                    className="w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white outline-none transition focus:border-emerald-400"
                    onChange={(event) => updateAgent(selectedAgent.localId, { id: event.target.value })}
                    value={selectedAgent.value.id}
                  />
                </label>

                <label className="block">
                  <span className="mb-2 block text-xs uppercase tracking-[0.16em] text-zinc-500">Display Name</span>
                  <input
                    className="w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white outline-none transition focus:border-emerald-400"
                    onChange={(event) => updateAgent(selectedAgent.localId, { name: event.target.value })}
                    value={selectedAgent.value.name}
                  />
                </label>

                <label className="block">
                  <span className="mb-2 block text-xs uppercase tracking-[0.16em] text-zinc-500">LLM Name</span>
                  <input
                    className="w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white outline-none transition focus:border-emerald-400"
                    onChange={(event) => updateAgent(selectedAgent.localId, { llmName: event.target.value })}
                    value={selectedAgent.value.llmName}
                  />
                </label>

                <label className="block md:col-span-2 xl:col-span-3">
                  <span className="mb-2 block text-xs uppercase tracking-[0.16em] text-zinc-500">Description</span>
                  <textarea
                    className="min-h-[110px] w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white outline-none transition focus:border-emerald-400"
                    onChange={(event) => updateAgent(selectedAgent.localId, { description: event.target.value })}
                    value={selectedAgent.value.description}
                  />
                </label>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <button
                  className={`rounded-3xl border px-4 py-4 text-left transition ${
                    selectedAgent.value.enabled
                      ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-50'
                      : 'border-white/10 bg-black/20 text-zinc-300'
                  }`}
                  onClick={() => updateAgent(selectedAgent.localId, { enabled: !selectedAgent.value.enabled })}
                  type="button"
                >
                  <p className="text-xs uppercase tracking-[0.18em] text-current/70">Agent 상태</p>
                  <p className="mt-2 text-sm font-semibold">
                    {selectedAgent.value.enabled ? '현재 Enabled' : '현재 Disabled'}
                  </p>
                </button>

                <button
                  className={`rounded-3xl border px-4 py-4 text-left transition ${
                    selectedAgent.value.mcpEnabled
                      ? 'border-sky-400/30 bg-sky-400/10 text-sky-50'
                      : 'border-white/10 bg-black/20 text-zinc-300'
                  }`}
                  onClick={() => updateAgent(selectedAgent.localId, { mcpEnabled: !selectedAgent.value.mcpEnabled })}
                  type="button"
                >
                  <p className="text-xs uppercase tracking-[0.18em] text-current/70">MCP 연결</p>
                  <p className="mt-2 text-sm font-semibold">
                    {selectedAgent.value.mcpEnabled ? 'Agent 내부에서 MCP 사용' : 'MCP 없이 Agent만 등록'}
                  </p>
                </button>
              </div>

              {selectedAgent.value.mcpEnabled ? (
                <section className="rounded-[28px] border border-sky-400/20 bg-sky-400/10 p-5">
                  <div className="flex flex-col gap-3">
                    <div>
                      <p className="text-xs uppercase tracking-[0.18em] text-sky-100/75">Nested MCP Settings</p>
                      <h4 className="mt-2 text-lg font-semibold text-white">Agent 하위 MCP 설정</h4>
                      <p className="mt-2 text-sm leading-7 text-sky-50/90">
                        이 영역은 오케스트레이터가 직접 보지 않는 내부 연결입니다. Agent가 필요할 때만 이 MCP를 사용합니다.
                      </p>
                    </div>

                    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                      <label className="block">
                        <span className="mb-2 block text-xs uppercase tracking-[0.16em] text-sky-100/70">Transport</span>
                        <select
                          className="w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none transition focus:border-emerald-400"
                          onChange={(event) =>
                            updateMcp(selectedAgent.localId, {
                              transport: event.target.value as ManagedMcpTransport,
                            })
                          }
                          value={selectedAgent.value.mcp.transport}
                        >
                          <option value="streamable-http">streamable-http</option>
                          <option value="sse">sse</option>
                          <option value="stdio">stdio</option>
                        </select>
                      </label>

                      <label className="block">
                        <span className="mb-2 block text-xs uppercase tracking-[0.16em] text-sky-100/70">Auth Provider</span>
                        <input
                          className="w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none transition focus:border-emerald-400"
                          onChange={(event) => updateMcp(selectedAgent.localId, { authProvider: event.target.value })}
                          placeholder="예: github"
                          value={selectedAgent.value.mcp.authProvider}
                        />
                      </label>

                      <div className="rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-sky-50/90">
                        <p className="text-xs uppercase tracking-[0.16em] text-sky-100/70">Binding Rule</p>
                        <p className="mt-2 leading-6">
                          orchestration은 이 MCP 정보를 모르고,
                          <br />
                          {selectedAgent.value.id || 'selected_agent'}만 호출합니다.
                        </p>
                      </div>

                      {selectedAgent.value.mcp.transport === 'stdio' ? (
                        <>
                          <label className="block md:col-span-2 xl:col-span-2">
                            <span className="mb-2 block text-xs uppercase tracking-[0.16em] text-sky-100/70">Command</span>
                            <input
                              className="w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none transition focus:border-emerald-400"
                              onChange={(event) => updateMcp(selectedAgent.localId, { command: event.target.value })}
                              placeholder="예: python"
                              value={selectedAgent.value.mcp.command}
                            />
                          </label>
                          <label className="block md:col-span-2 xl:col-span-3">
                            <span className="mb-2 block text-xs uppercase tracking-[0.16em] text-sky-100/70">Args</span>
                            <textarea
                              className="min-h-[110px] w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none transition focus:border-emerald-400"
                              onChange={(event) => updateMcp(selectedAgent.localId, { argsText: event.target.value })}
                              placeholder={'한 줄에 하나씩 입력\n예: -m\nmcp_server_time'}
                              value={selectedAgent.value.mcp.argsText}
                            />
                          </label>
                        </>
                      ) : (
                        <>
                          <label className="block md:col-span-2 xl:col-span-2">
                            <span className="mb-2 block text-xs uppercase tracking-[0.16em] text-sky-100/70">Endpoint URL</span>
                            <input
                              className="w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none transition focus:border-emerald-400"
                              onChange={(event) => updateMcp(selectedAgent.localId, { url: event.target.value })}
                              placeholder="예: https://code.sdsdev.co.kr/mcp"
                              value={selectedAgent.value.mcp.url}
                            />
                          </label>
                          <label className="block md:col-span-2 xl:col-span-3">
                            <span className="mb-2 block text-xs uppercase tracking-[0.16em] text-sky-100/70">Custom Headers JSON</span>
                            <textarea
                              className="min-h-[110px] w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm text-white outline-none transition focus:border-emerald-400"
                              onChange={(event) => updateMcp(selectedAgent.localId, { customHeadersText: event.target.value })}
                              placeholder={'{\n  "X-Project": "agent-admin"\n}'}
                              value={selectedAgent.value.mcp.customHeadersText}
                            />
                          </label>
                        </>
                      )}
                    </div>
                  </div>
                </section>
              ) : null}

              {selectedTestResult ? (
                <section
                  className={`rounded-[24px] border p-5 ${
                    selectedTestResult.ok
                      ? 'border-emerald-400/25 bg-emerald-400/10 text-emerald-50'
                      : 'border-rose-500/25 bg-rose-500/10 text-rose-50'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="rounded-full border border-current/20 px-3 py-1 text-xs uppercase tracking-[0.16em]">
                      {selectedTestResult.ok ? 'Connected' : 'Connection Failed'}
                    </span>
                    <span className="text-sm">
                      HTTP {selectedTestResult.status}
                      {selectedTestResult.latencyMs ? ` · ${selectedTestResult.latencyMs}ms` : ''}
                    </span>
                  </div>
                  <p className="mt-3 text-sm font-semibold">{selectedTestResult.message}</p>
                  {selectedTestResult.preview ? (
                    <pre className="mt-3 overflow-x-auto rounded-2xl bg-black/20 p-4 text-xs leading-6 text-current/90">
                      {selectedTestResult.preview}
                    </pre>
                  ) : null}
                </section>
              ) : (
                <section className="rounded-[24px] border border-dashed border-white/10 bg-black/20 p-5 text-sm text-zinc-300">
                  MCP를 쓰는 Agent는 저장 전에 연결 테스트를 한 번 통과해야 합니다.
                </section>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
