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
  LlmConnectionTestResult,
  LlmManagementState,
  ManagedLlmConfig,
} from '@/types/llmManagement';

interface EditableLlm {
  localId: string;
  value: ManagedLlmConfig;
}

interface EditableLlmState {
  configPath: string;
  selectedLocalId: string;
  llms: EditableLlm[];
}

type TemplateField = 'apiKey' | 'baseUrl' | 'modelName';

type ParsedTemplateValue = {
  envName: string;
  fallbackOperator?: ':-' | '-';
  fallbackValue: string;
  raw: string;
};

const ENV_TEMPLATE_PATTERN = /^\$\{([A-Za-z_][A-Za-z0-9_]*)(?:(:-|-)([^}]*))?\}$/;

function createLocalId() {
  return `llm-row-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createEmptyLlm(): ManagedLlmConfig {
  return {
    id: `openai_llm_${Date.now()}`,
    provider: 'openai',
    apiType: 'chat_completion',
    baseUrl: '',
    apiKey: 'api.key.empty',
    modelName: '',
    temperature: 0.1,
  };
}

function toEditableState(state: LlmManagementState): EditableLlmState {
  const llms = state.llms.map((llm) => ({
    localId: createLocalId(),
    value: llm,
  }));
  const selectedLocalId =
    llms.find((item) => item.value.id === state.selectedLlmId)?.localId ?? llms[0]?.localId ?? '';

  return {
    configPath: state.configPath,
    selectedLocalId,
    llms,
  };
}

function toPersistedState(state: EditableLlmState): LlmManagementState {
  const selectedLlm =
    state.llms.find((item) => item.localId === state.selectedLocalId)?.value ?? state.llms[0]?.value;

  return {
    configPath: state.configPath,
    selectedLlmId: selectedLlm?.id ?? '',
    llms: state.llms.map((item) => item.value),
  };
}

function parseTemplateValue(value: string): ParsedTemplateValue | null {
  const match = value.trim().match(ENV_TEMPLATE_PATTERN);
  if (!match) {
    return null;
  }

  return {
    envName: match[1],
    fallbackOperator: match[2] as ParsedTemplateValue['fallbackOperator'],
    fallbackValue: match[3] || '',
    raw: value,
  };
}

function inferLlmRouteLabel(llm: ManagedLlmConfig) {
  if (llm.id.includes('private')) {
    return 'Private Route';
  }

  if (llm.id.includes('public')) {
    return 'Public Route';
  }

  return 'Custom Route';
}

function isLiteLlmGatewayConfig(llm: ManagedLlmConfig) {
  return (
    llm.id.includes('gateway') ||
    llm.baseUrl.includes('LITELLM_PROXY_BASE_URL') ||
    llm.apiKey.includes('LITELLM_MASTER_KEY')
  );
}

function getFieldLabel(field: TemplateField, envName: string) {
  if (envName === 'LITELLM_PROXY_BASE_URL') {
    return 'LiteLLM 게이트웨이 주소';
  }

  if (envName === 'LITELLM_MASTER_KEY') {
    return 'LiteLLM 게이트웨이 인증 키';
  }

  if (field === 'baseUrl') {
    return `환경변수 ${envName} 에서 API 주소를 읽어옵니다`;
  }

  if (field === 'apiKey') {
    return `환경변수 ${envName} 에서 인증 키를 읽어옵니다`;
  }

  return `환경변수 ${envName} 에서 모델명을 읽어옵니다`;
}

function getTemplateGuide(field: TemplateField, value: string) {
  const parsed = parseTemplateValue(value);
  if (!parsed) {
    return null;
  }

  const detail =
    parsed.fallbackOperator && parsed.fallbackValue
      ? `환경변수가 없으면 ${parsed.fallbackValue} 값을 기본값으로 사용합니다.`
      : '환경변수가 설정되어야 실제 연결값이 완성됩니다.';

  return {
    title: getFieldLabel(field, parsed.envName),
    detail,
    raw: parsed.raw,
  };
}

function FieldGuide({ field, value }: { field: TemplateField; value: string }) {
  const guide = getTemplateGuide(field, value);

  if (!guide) {
    return null;
  }

  return (
    <div className="mt-2 rounded-2xl border border-sky-400/15 bg-sky-400/10 px-3 py-3 text-xs leading-6 text-sky-50/95">
      <p className="font-semibold text-sky-100">{guide.title}</p>
      <p className="mt-1 text-sky-50/85">{guide.detail}</p>
      <p className="mt-2 break-all font-mono text-[11px] text-sky-100/75">{guide.raw}</p>
    </div>
  );
}

export function LlmManagementPanel() {
  const [state, setState] = useState<EditableLlmState | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [testingIds, setTestingIds] = useState<string[]>([]);
  const [testResults, setTestResults] = useState<Record<string, LlmConnectionTestResult>>({});

  const selectedLlm = useMemo(
    () => state?.llms.find((item) => item.localId === state.selectedLocalId)?.value ?? null,
    [state],
  );

  const loadState = async () => {
    setIsLoading(true);
    setLoadError('');

    try {
      const response = await fetch('/api/llm-management');
      const data = (await response.json()) as LlmManagementState & { error?: string };

      if (!response.ok) {
        throw new Error(data.error || 'Failed to load LLM config.');
      }

      setState(toEditableState(data));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load LLM config.';
      setLoadError(message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadState();
  }, []);

  const updateLlm = (localId: string, patch: Partial<ManagedLlmConfig>) => {
    setTestResults((current) => {
      const next = { ...current };
      delete next[localId];
      return next;
    });

    setState((current) => {
      if (!current) {
        return current;
      }

      return {
        ...current,
        llms: current.llms.map((llm) =>
          llm.localId === localId ? { ...llm, value: { ...llm.value, ...patch } } : llm,
        ),
      };
    });
  };

  const addLlm = () => {
    setState((current) => {
      const nextLlm = createEmptyLlm();
      const nextEditableLlm = {
        localId: createLocalId(),
        value: nextLlm,
      };

      if (!current) {
        return {
          configPath: '',
          selectedLocalId: nextEditableLlm.localId,
          llms: [nextEditableLlm],
        };
      }

      return {
        ...current,
        selectedLocalId: current.selectedLocalId || nextEditableLlm.localId,
        llms: [...current.llms, nextEditableLlm],
      };
    });
  };

  const removeLlm = (localId: string) => {
    setState((current) => {
      if (!current) {
        return current;
      }

      const nextLlms = current.llms.filter((llm) => llm.localId !== localId);
      return {
        ...current,
        llms: nextLlms,
        selectedLocalId:
          current.selectedLocalId === localId ? nextLlms[0]?.localId || '' : current.selectedLocalId,
      };
    });
  };

  const saveState = async () => {
    if (!state) {
      return;
    }

    if (state.llms.length === 0) {
      toast.error('최소 1개의 LLM을 등록해 주세요.');
      return;
    }

    if (
      state.llms.some(
        (llm) =>
          !llm.value.id.trim() || !llm.value.baseUrl.trim() || !llm.value.modelName.trim(),
      )
    ) {
      toast.error('모든 LLM 항목에 ID, Base URL, Model Name을 입력해 주세요.');
      return;
    }

    if (new Set(state.llms.map((llm) => llm.value.id.trim())).size !== state.llms.length) {
      toast.error('LLM ID는 중복될 수 없습니다.');
      return;
    }

    if (!state.selectedLocalId) {
      toast.error('기본 LLM을 선택해 주세요.');
      return;
    }

    setIsSaving(true);

    try {
      const payload = toPersistedState(state);
      const response = await fetch('/api/llm-management', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as LlmManagementState & {
        error?: string;
        message?: string;
      };

      if (!response.ok) {
        throw new Error(data.error || 'Failed to save LLM config.');
      }

      setState(toEditableState(data));
      toast.success(data.message || 'LLM config saved.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to save LLM config.';
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  };

  const testLlm = async (editableLlm: EditableLlm) => {
    const { localId, value: llm } = editableLlm;

    setTestingIds((current) => [...current, localId]);
    setTestResults((current) => {
      const next = { ...current };
      delete next[localId];
      return next;
    });

    try {
      const response = await fetch('/api/llm-management/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(llm),
      });
      const data = (await response.json()) as LlmConnectionTestResult & { error?: string };
      const result = response.ok
        ? data
        : {
            ok: false,
            status: data.status || response.status,
            message: data.error || data.message || 'Connection test failed.',
            preview: data.preview,
          };

      setTestResults((current) => ({
        ...current,
        [localId]: result,
      }));

      if (result.ok) {
        toast.success(`${llm.id} 연결 테스트 성공`);
      } else {
        toast.error(`${llm.id} 연결 테스트 실패`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Connection test failed.';
      setTestResults((current) => ({
        ...current,
        [localId]: {
          ok: false,
          status: 500,
          message: 'Connection test failed.',
          preview: message,
        },
      }));
      toast.error(`${llm.id} 연결 테스트 실패`);
    } finally {
      setTestingIds((current) => current.filter((item) => item !== localId));
    }
  };

  if (isLoading) {
    return (
      <section className="rounded-[28px] border border-white/10 bg-[#18191d] p-6 text-zinc-300">
        <div className="flex items-center gap-3">
          <IconLoader2 className="animate-spin" size={18} />
          <span>LLM 설정을 불러오는 중입니다.</span>
        </div>
      </section>
    );
  }

  if (loadError || !state) {
    return (
      <section className="rounded-[28px] border border-rose-500/30 bg-rose-500/10 p-6 text-rose-100">
        <p className="text-lg font-semibold">LLM 설정을 불러오지 못했습니다.</p>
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

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-[28px] border border-white/10 bg-[#18191d] p-6 shadow-[0_20px_60px_rgba(0,0,0,0.28)]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-emerald-300/80">
              OpenAI-Compatible Only
            </p>
            <h2 className="mt-2 text-2xl font-semibold text-white">LLM 등록 및 재시작 준비</h2>
            <p className="mt-3 max-w-3xl text-sm leading-7 text-zinc-300">
              이 화면에서 모델 연결 정보를 저장하면
              <span className="mx-1 font-semibold text-white">config 파일</span>
              에 반영됩니다. 저장 후 NAT 서버를 재시작하면 선택한 기본 LLM이 적용됩니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              className="inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-sm text-zinc-200 transition hover:border-emerald-400 hover:text-white"
              onClick={addLlm}
              type="button"
            >
              <IconPlus size={16} />
              LLM 추가
            </button>
            <button
              className="inline-flex items-center gap-2 rounded-full bg-emerald-400 px-4 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={isSaving}
              onClick={() => void saveState()}
              type="button"
            >
              {isSaving ? <IconLoader2 className="animate-spin" size={16} /> : <IconCircleCheck size={16} />}
              config 저장
            </button>
          </div>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-3">
          <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
            <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">Config Path</p>
            <p className="mt-3 break-all text-sm text-zinc-200">{state.configPath}</p>
          </div>
          <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
            <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">선택된 기본 LLM</p>
            <p className="mt-3 text-sm text-zinc-200">{selectedLlm?.id || '선택 안 됨'}</p>
          </div>
          <div className="rounded-3xl border border-amber-400/20 bg-amber-400/10 p-4">
            <p className="text-xs uppercase tracking-[0.18em] text-amber-100/70">적용 방식</p>
            <p className="mt-3 text-sm leading-6 text-amber-50">
              저장 즉시 파일은 바뀌지만, 실제 NAT 반영은 서버 재시작 후 이뤄집니다.
            </p>
          </div>
        </div>
      </section>

      <section className="grid gap-4">
        {state.llms.map((llm) => {
          const isTesting = testingIds.includes(llm.localId);
          const testResult = testResults[llm.localId];

          return (
            <article
              key={llm.localId}
              className="rounded-[28px] border border-white/10 bg-[#18191d] p-6 shadow-[0_20px_60px_rgba(0,0,0,0.18)]"
            >
              <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                <div className="flex flex-col gap-3">
                  <div className="flex items-center gap-3">
                    <input
                      checked={state.selectedLocalId === llm.localId}
                      className="h-4 w-4 accent-emerald-400"
                      name="selected-llm"
                      onChange={() =>
                        setState((current) =>
                          current ? { ...current, selectedLocalId: llm.localId } : current,
                        )
                      }
                      type="radio"
                    />
                    <div>
                      <p className="text-lg font-semibold text-white">{llm.value.id || '새 LLM'}</p>
                      <p className="text-sm text-zinc-400">기본 LLM으로 사용할 항목을 선택하세요.</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 pl-7">
                    <span className="rounded-full border border-white/10 bg-black/25 px-3 py-1 text-xs text-zinc-200">
                      {llm.value.apiType === 'responses' ? 'Responses API' : 'Chat Completions'}
                    </span>
                    {isLiteLlmGatewayConfig(llm.value) ? (
                      <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1 text-xs text-emerald-100">
                        LiteLLM Gateway
                      </span>
                    ) : null}
                    <span className="rounded-full border border-sky-400/20 bg-sky-400/10 px-3 py-1 text-xs text-sky-100">
                      {inferLlmRouteLabel(llm.value)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    className="inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-sm text-zinc-200 transition hover:border-emerald-400 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={isTesting}
                    onClick={() => void testLlm(llm)}
                    type="button"
                  >
                    {isTesting ? (
                      <IconLoader2 className="animate-spin" size={16} />
                    ) : (
                      <IconPlayerPlay size={16} />
                    )}
                    연결 테스트
                  </button>
                  <button
                    className="inline-flex items-center gap-2 rounded-full border border-rose-400/20 px-4 py-2 text-sm text-rose-200 transition hover:border-rose-300 hover:text-white"
                    onClick={() => removeLlm(llm.localId)}
                    type="button"
                  >
                    <IconTrash size={16} />
                    삭제
                  </button>
                </div>
              </div>

              <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                <label className="block">
                  <span className="mb-2 block text-xs uppercase tracking-[0.16em] text-zinc-500">LLM ID</span>
                  <input
                    className="w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white outline-none transition focus:border-emerald-400"
                    onChange={(event) => updateLlm(llm.localId, { id: event.target.value })}
                    value={llm.value.id}
                  />
                </label>

                <label className="block">
                  <span className="mb-2 block text-xs uppercase tracking-[0.16em] text-zinc-500">API Type</span>
                  <select
                    className="w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white outline-none transition focus:border-emerald-400"
                    onChange={(event) =>
                      updateLlm(llm.localId, {
                        apiType: event.target.value as ManagedLlmConfig['apiType'],
                      })
                    }
                    value={llm.value.apiType}
                  >
                    <option value="chat_completion">chat_completion</option>
                    <option value="responses">responses</option>
                  </select>
                </label>

                <label className="block">
                  <span className="mb-2 block text-xs uppercase tracking-[0.16em] text-zinc-500">Temperature</span>
                  <input
                    className="w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white outline-none transition focus:border-emerald-400"
                    max="2"
                    min="0"
                    onChange={(event) =>
                      updateLlm(llm.localId, {
                        temperature: Number.parseFloat(event.target.value || '0'),
                      })
                    }
                    step="0.1"
                    type="number"
                    value={llm.value.temperature}
                  />
                </label>

                <label className="block md:col-span-2 xl:col-span-3">
                  <span className="mb-2 block text-xs uppercase tracking-[0.16em] text-zinc-500">
                    API Endpoint URL
                  </span>
                  <input
                    className="w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white outline-none transition focus:border-emerald-400"
                    onChange={(event) => updateLlm(llm.localId, { baseUrl: event.target.value })}
                    placeholder="http://host:port/v1 또는 ${ENV_NAME:-기본값}"
                    value={llm.value.baseUrl}
                  />
                  <p className="mt-2 text-xs leading-6 text-zinc-500">
                    OpenAI 호환 엔드포인트의 `/v1` 주소입니다. LiteLLM을 쓰면 여러 모델이 이 주소 하나를 함께
                    사용할 수 있습니다.
                  </p>
                  <FieldGuide field="baseUrl" value={llm.value.baseUrl} />
                </label>

                <label className="block md:col-span-2 xl:col-span-2">
                  <span className="mb-2 block text-xs uppercase tracking-[0.16em] text-zinc-500">Model Name</span>
                  <input
                    className="w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white outline-none transition focus:border-emerald-400"
                    onChange={(event) => updateLlm(llm.localId, { modelName: event.target.value })}
                    placeholder="예: private-gemma-31b"
                    value={llm.value.modelName}
                  />
                  <p className="mt-2 text-xs leading-6 text-zinc-500">
                    같은 게이트웨이 주소를 써도, 실제 어떤 모델로 라우팅할지는 이 이름으로 구분됩니다.
                  </p>
                  <FieldGuide field="modelName" value={llm.value.modelName} />
                </label>

                <label className="block">
                  <span className="mb-2 block text-xs uppercase tracking-[0.16em] text-zinc-500">인증 키</span>
                  <input
                    className="w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white outline-none transition focus:border-emerald-400"
                    onChange={(event) => updateLlm(llm.localId, { apiKey: event.target.value })}
                    placeholder="직접 입력 또는 ${ENV_NAME:-기본값}"
                    type="password"
                    value={llm.value.apiKey}
                  />
                  <p className="mt-2 text-xs leading-6 text-zinc-500">
                    보통 운영 환경에서는 직접 키를 적기보다 환경변수로 분리해서 관리하는 편이 안전합니다.
                  </p>
                  <FieldGuide field="apiKey" value={llm.value.apiKey} />
                </label>
              </div>

              {testResult ? (
                <div
                  className={`mt-5 rounded-3xl border px-4 py-4 text-sm ${
                    testResult.ok
                      ? 'border-emerald-400/20 bg-emerald-400/10 text-emerald-100'
                      : 'border-rose-400/20 bg-rose-400/10 text-rose-100'
                  }`}
                >
                  <p className="font-semibold">
                    {testResult.message} <span className="opacity-70">(HTTP {testResult.status})</span>
                  </p>
                  {testResult.preview ? (
                    <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-6 opacity-90">
                      {testResult.preview}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </article>
          );
        })}
      </section>
    </div>
  );
}
