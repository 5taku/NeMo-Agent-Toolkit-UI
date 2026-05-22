'use client';

import {
  IconActivityHeartbeat,
  IconAlertTriangle,
  IconArrowUpRight,
  IconCheck,
  IconClockHour4,
  IconHierarchy3,
  IconPlayerTrackNext,
  IconSearch,
  IconTimeline,
  IconTool,
} from '@tabler/icons-react';
import { env } from 'next-runtime-env';
import { useContext, useEffect, useMemo, useState } from 'react';

import { getReactMarkDownCustomComponents } from '@/components/Markdown/CustomComponents';
import { MemoizedReactMarkdown } from '@/components/Markdown/MemoizedReactMarkdown';
import HomeContext from '@/pages/api/home/home.context';
import type { Conversation, Message } from '@/types/chat';

type ExecutionStatus = 'success' | 'error' | 'needs_input' | 'pending';
type TimelineEntryKind = 'request' | 'step' | 'tool' | 'result' | 'error' | 'interaction';
type DetailTab = 'overview' | 'timeline' | 'metadata';

interface TokenUsageEntry {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  isEstimated?: boolean;
  projectName?: string;
}

interface FlattenedIntermediateStep {
  id: string;
  depth: number;
  name: string;
  payload: string;
  index: number;
}

interface TimelineEntry {
  id: string;
  order?: number;
  title: string;
  summary: string;
  kind: TimelineEntryKind;
  depth: number;
  status: 'complete' | 'warning' | 'error' | 'pending';
  timestampLabel: string;
}

export interface ExecutionTraceRow {
  id: string;
  conversation: Conversation;
  conversationName: string;
  userMessage: Message;
  assistantMessage?: Message;
  requestPreview: string;
  responsePreview: string;
  startedAtLabel: string;
  durationLabel: string;
  durationMs?: number;
  status: ExecutionStatus;
  traceId?: string;
  stepCount: number;
  toolCount: number;
  toolNames: string[];
  timeline: TimelineEntry[];
}

function getMessageText(message?: Message): string {
  if (!message || typeof message.content !== 'string') {
    return '';
  }

  return message.content.trim();
}

function truncateText(value: string, maxLength = 120): string {
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return '';
  }

  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength - 1)}...`;
}

function formatTimestamp(timestamp?: number): string {
  if (!timestamp) {
    return '-';
  }

  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return '-';
  }

  return new Intl.DateTimeFormat('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function formatDuration(durationMs?: number): string {
  if (!durationMs || durationMs <= 0) {
    return '-';
  }

  const totalSeconds = Math.round(durationMs / 1000);
  if (totalSeconds < 1) {
    return '<1s';
  }

  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  if (minutes === 0) {
    return `${seconds}s`;
  }

  return `${minutes}m ${seconds}s`;
}

function getAssistantMessage(
  conversation: Conversation,
  userMessageIndex: number,
): Message | undefined {
  for (let index = userMessageIndex + 1; index < conversation.messages.length; index += 1) {
    const message = conversation.messages[index];
    if (message.role === 'user') {
      return undefined;
    }

    if (message.role === 'assistant') {
      return message;
    }
  }

  return undefined;
}

function normalizePayload(payload: unknown): string {
  if (typeof payload === 'string') {
    return payload.trim();
  }

  if (payload == null) {
    return '';
  }

  try {
    return JSON.stringify(payload);
  } catch {
    return String(payload);
  }
}

function flattenIntermediateSteps(
  intermediateSteps: any[] = [],
  depth = 0,
): FlattenedIntermediateStep[] {
  const flattened: FlattenedIntermediateStep[] = [];

  intermediateSteps.forEach((step, index) => {
    if (!step || typeof step !== 'object') {
      return;
    }

    const stepId = typeof step.id === 'string' && step.id
      ? step.id
      : `step-${depth}-${index}`;
    const name = typeof step.content?.name === 'string' && step.content.name.trim()
      ? step.content.name.trim()
      : 'Intermediate Step';
    const payload = normalizePayload(step.content?.payload);
    const stepIndex = typeof step.index === 'number' ? step.index : index;

    flattened.push({
      id: stepId,
      depth,
      name,
      payload,
      index: stepIndex,
    });

    if (Array.isArray(step.intermediate_steps) && step.intermediate_steps.length > 0) {
      flattened.push(...flattenIntermediateSteps(step.intermediate_steps, depth + 1));
    }
  });

  return flattened;
}

function inferExecutionStatus(assistantMessage?: Message): ExecutionStatus {
  if (!assistantMessage) {
    return 'pending';
  }

  if (Array.isArray(assistantMessage.errorMessages) && assistantMessage.errorMessages.length > 0) {
    return 'error';
  }

  if (
    Array.isArray(assistantMessage.humanInteractionMessages) &&
    assistantMessage.humanInteractionMessages.length > 0
  ) {
    return 'needs_input';
  }

  return 'success';
}

function inferTimelineKind(stepName: string, payload: string): TimelineEntryKind {
  const normalized = `${stepName} ${payload}`.toLowerCase();
  if (
    normalized.includes('tool') ||
    normalized.includes('mcp') ||
    normalized.includes('calculator') ||
    normalized.includes('search') ||
    normalized.includes('function')
  ) {
    return 'tool';
  }

  return 'step';
}

function summarizeStep(step: FlattenedIntermediateStep): string {
  const payload = truncateText(step.payload, 140);
  return payload || '중간 실행 단계';
}

function buildTimeline(
  userMessage: Message,
  assistantMessage?: Message,
): TimelineEntry[] {
  const timeline: TimelineEntry[] = [
    {
      id: `request-${userMessage.id ?? 'message'}`,
      title: 'User Request Received',
      summary: truncateText(getMessageText(userMessage) || '(내용 없음)', 180),
      kind: 'request',
      depth: 0,
      status: 'complete',
      timestampLabel: formatTimestamp(userMessage.timestamp),
    },
  ];

  if (!assistantMessage) {
    timeline.push({
      id: `pending-${userMessage.id ?? 'message'}`,
      title: 'Response Pending',
      summary: '아직 assistant 응답이 저장되지 않았습니다.',
      kind: 'result',
      depth: 0,
      status: 'pending',
      timestampLabel: '-',
    });
    return timeline.map((entry, index) => ({
      ...entry,
      order: index + 1,
    }));
  }

  const flattenedSteps = flattenIntermediateSteps(assistantMessage.intermediateSteps || []);
  flattenedSteps.forEach((step) => {
    timeline.push({
      id: step.id,
      title: step.name,
      summary: summarizeStep(step),
      kind: inferTimelineKind(step.name, step.payload),
      depth: step.depth,
      status: 'complete',
      timestampLabel: formatTimestamp(assistantMessage.timestamp),
    });
  });

  if (
    Array.isArray(assistantMessage.humanInteractionMessages) &&
    assistantMessage.humanInteractionMessages.length > 0
  ) {
    assistantMessage.humanInteractionMessages.forEach((interaction: any, index: number) => {
      timeline.push({
        id: `interaction-${assistantMessage.id ?? 'assistant'}-${index}`,
        title: 'Human Interaction Requested',
        summary: truncateText(
          interaction?.content?.text ||
            interaction?.content?.input_type ||
            '사용자 입력 또는 승인 대기',
          160,
        ),
        kind: 'interaction',
        depth: 0,
        status: 'warning',
        timestampLabel: formatTimestamp(assistantMessage.timestamp),
      });
    });
  }

  if (Array.isArray(assistantMessage.errorMessages) && assistantMessage.errorMessages.length > 0) {
    assistantMessage.errorMessages.forEach((error: any, index: number) => {
      timeline.push({
        id: `error-${assistantMessage.id ?? 'assistant'}-${index}`,
        title: error?.content?.message || 'Workflow Error',
        summary: truncateText(error?.content?.details || '오류 세부정보가 없습니다.', 160),
        kind: 'error',
        depth: 0,
        status: 'error',
        timestampLabel: formatTimestamp(assistantMessage.timestamp),
      });
    });
  }

  timeline.push({
    id: `response-${assistantMessage.id ?? 'assistant'}`,
    title: 'Final Response Returned',
    summary: truncateText(getMessageText(assistantMessage) || '응답 내용 없음', 200),
    kind: 'result',
    depth: 0,
    status:
      inferExecutionStatus(assistantMessage) === 'error'
        ? 'error'
        : inferExecutionStatus(assistantMessage) === 'needs_input'
          ? 'warning'
          : 'complete',
    timestampLabel: formatTimestamp(assistantMessage.timestamp),
  });

  return timeline.map((entry, index) => ({
    ...entry,
    order: index + 1,
  }));
}

export function buildExecutionTraceRows(
  conversations: Conversation[],
): ExecutionTraceRow[] {
  const rows: ExecutionTraceRow[] = [];

  conversations
    .slice()
    .reverse()
    .forEach((conversation) => {
      conversation.messages
        .map((message, index) => ({ message, index }))
        .filter(({ message }) => message.role === 'user')
        .reverse()
        .forEach(({ message, index }) => {
          const assistantMessage = getAssistantMessage(conversation, index);
          const status = inferExecutionStatus(assistantMessage);
          const flattenedSteps = flattenIntermediateSteps(assistantMessage?.intermediateSteps || []);
          const toolNames = Array.from(
            new Set(
              flattenedSteps
                .filter((step) => inferTimelineKind(step.name, step.payload) === 'tool')
                .map((step) => step.name),
            ),
          );

          const durationMs =
            message.timestamp && assistantMessage?.timestamp
              ? Math.max(0, assistantMessage.timestamp - message.timestamp)
              : undefined;

          rows.push({
            id: `${conversation.id}-${message.id ?? index}-execution`,
            conversation,
            conversationName: conversation.name,
            userMessage: message,
            assistantMessage,
            requestPreview: truncateText(getMessageText(message) || '(내용 없음)', 120),
            responsePreview: truncateText(
              getMessageText(assistantMessage) ||
                (status === 'pending' ? '응답 대기 중' : '응답 내용 없음'),
              140,
            ),
            startedAtLabel: formatTimestamp(message.timestamp),
            durationLabel: formatDuration(durationMs),
            durationMs,
            status,
            traceId: assistantMessage?.observabilityTraceId,
            stepCount: flattenedSteps.length,
            toolCount: toolNames.length,
            toolNames,
            timeline: buildTimeline(message, assistantMessage),
          });
        });
    });

  return rows;
}

function statusBadgeClasses(status: ExecutionStatus) {
  if (status === 'success') {
    return 'border-emerald-400/20 bg-emerald-500/10 text-emerald-200';
  }

  if (status === 'needs_input') {
    return 'border-amber-300/20 bg-amber-500/10 text-amber-100';
  }

  if (status === 'error') {
    return 'border-rose-400/20 bg-rose-500/10 text-rose-200';
  }

  return 'border-white/10 bg-white/5 text-zinc-300';
}

function timelineBadgeClasses(status: TimelineEntry['status']) {
  if (status === 'complete') {
    return 'bg-emerald-400';
  }

  if (status === 'warning') {
    return 'bg-amber-300';
  }

  if (status === 'error') {
    return 'bg-rose-400';
  }

  return 'bg-zinc-500';
}

function statusLabel(status: ExecutionStatus): string {
  if (status === 'success') {
    return 'Success';
  }

  if (status === 'needs_input') {
    return 'Needs Input';
  }

  if (status === 'error') {
    return 'Error';
  }

  return 'Pending';
}

function timelineIcon(kind: TimelineEntryKind) {
  if (kind === 'tool') {
    return <IconTool size={16} />;
  }

  if (kind === 'error') {
    return <IconAlertTriangle size={16} />;
  }

  if (kind === 'result') {
    return <IconCheck size={16} />;
  }

  return <IconPlayerTrackNext size={16} />;
}

function timelineKindChipClasses(kind: TimelineEntryKind) {
  if (kind === 'tool') {
    return 'border-sky-400/20 bg-sky-500/10 text-sky-200';
  }

  if (kind === 'result') {
    return 'border-emerald-400/20 bg-emerald-500/10 text-emerald-200';
  }

  if (kind === 'error') {
    return 'border-rose-400/20 bg-rose-500/10 text-rose-200';
  }

  if (kind === 'interaction') {
    return 'border-amber-300/20 bg-amber-500/10 text-amber-100';
  }

  if (kind === 'request') {
    return 'border-violet-400/20 bg-violet-500/10 text-violet-200';
  }

  return 'border-white/10 bg-white/5 text-zinc-300';
}

function timelineKindLabel(kind: TimelineEntryKind) {
  if (kind === 'tool') {
    return 'Tool';
  }

  if (kind === 'result') {
    return 'Result';
  }

  if (kind === 'error') {
    return 'Error';
  }

  if (kind === 'interaction') {
    return 'Input';
  }

  if (kind === 'request') {
    return 'Request';
  }

  return 'Step';
}

export function MonitoringExecutionTracePanel({
  onEnterChat,
}: {
  onEnterChat?: () => void;
}) {
  const {
    state: { conversations },
    handleSelectConversation,
  } = useContext(HomeContext);

  const rows = useMemo(() => buildExecutionTraceRows(conversations), [conversations]);
  const [tokenUsageByTraceId, setTokenUsageByTraceId] = useState<Record<string, TokenUsageEntry>>({});
  const [tokenUsageLoading, setTokenUsageLoading] = useState(false);
  const [tokenUsageError, setTokenUsageError] = useState<string | null>(null);
  const [phoenixAvailable, setPhoenixAvailable] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ExecutionStatus>('all');
  const [selectedTraceId, setSelectedTraceId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('overview');
  const [copiedTraceId, setCopiedTraceId] = useState<string | null>(null);

  const traceIds = useMemo(
    () =>
      Array.from(
        new Set(
          rows
            .map((row) => row.traceId)
            .filter((traceId): traceId is string => Boolean(traceId)),
        ),
      ),
    [rows],
  );

  useEffect(() => {
    let isCancelled = false;

    const fetchTokenUsage = async () => {
      if (traceIds.length === 0) {
        setTokenUsageByTraceId({});
        setPhoenixAvailable(false);
        setTokenUsageLoading(false);
        setTokenUsageError(null);
        return;
      }

      setTokenUsageLoading(true);
      setTokenUsageError(null);

      try {
        const response = await fetch('/api/observability/phoenix-token-usage', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ traceIds }),
        });

        const payload = await response.json();

        if (!response.ok) {
          throw new Error(payload?.error || 'Failed to fetch Phoenix token usage');
        }

        if (!isCancelled) {
          setTokenUsageByTraceId(payload.tokenUsageByTraceId || {});
          setPhoenixAvailable(Boolean(payload.phoenixAvailable));
        }
      } catch (error) {
        if (!isCancelled) {
          setTokenUsageByTraceId({});
          setPhoenixAvailable(false);
          setTokenUsageError(
            error instanceof Error ? error.message : 'Phoenix token usage lookup failed',
          );
        }
      } finally {
        if (!isCancelled) {
          setTokenUsageLoading(false);
        }
      }
    };

    fetchTokenUsage();

    return () => {
      isCancelled = true;
    };
  }, [traceIds]);

  const filteredRows = useMemo(() => {
    return rows.filter((row) => {
      const matchesStatus = statusFilter === 'all' || row.status === statusFilter;
      const normalizedSearch = searchTerm.trim().toLowerCase();
      const matchesSearch =
        normalizedSearch.length === 0 ||
        row.requestPreview.toLowerCase().includes(normalizedSearch) ||
        row.responsePreview.toLowerCase().includes(normalizedSearch) ||
        row.conversationName.toLowerCase().includes(normalizedSearch) ||
        (row.traceId || '').toLowerCase().includes(normalizedSearch);

      return matchesStatus && matchesSearch;
    });
  }, [rows, searchTerm, statusFilter]);

  useEffect(() => {
    if (filteredRows.length === 0) {
      setSelectedTraceId(null);
      return;
    }

    const selectedExists = filteredRows.some((row) => row.id === selectedTraceId);
    if (!selectedExists) {
      setSelectedTraceId(filteredRows[0].id);
    }
  }, [filteredRows, selectedTraceId]);

  const selectedRow =
    filteredRows.find((row) => row.id === selectedTraceId) ||
    filteredRows[0] ||
    null;

  const successfulRuns = rows.filter((row) => row.status === 'success').length;
  const failedRuns = rows.filter((row) => row.status === 'error').length;
  const averageDurationMs = (() => {
    const durations = rows
      .map((row) => row.durationMs)
      .filter((value): value is number => Boolean(value));

    if (durations.length === 0) {
      return undefined;
    }

    return durations.reduce((sum, value) => sum + value, 0) / durations.length;
  })();

  const averageTokens = (() => {
    const totals = rows
      .map((row) => (row.traceId ? tokenUsageByTraceId[row.traceId]?.totalTokens : undefined))
      .filter((value): value is number => typeof value === 'number');

    if (totals.length === 0) {
      return undefined;
    }

    return Math.round(totals.reduce((sum, value) => sum + value, 0) / totals.length);
  })();

  const phoenixBaseUrl =
    env('NEXT_PUBLIC_PHOENIX_BASE_URL') ||
    process?.env?.NEXT_PUBLIC_PHOENIX_BASE_URL ||
    process?.env?.PHOENIX_BASE_URL ||
    '';

  const phoenixStatusLabel =
    traceIds.length === 0
      ? rows.length > 0
        ? 'Trace 미수신'
        : '대기 중'
      : phoenixAvailable
        ? 'Phoenix 연결됨'
        : tokenUsageLoading
          ? 'Phoenix 조회 중'
          : tokenUsageError
            ? 'Phoenix 조회 실패'
            : 'Phoenix 미연결';

  const markdownComponents = useMemo(
    () =>
      getReactMarkDownCustomComponents(
        0,
        selectedRow?.assistantMessage?.id || 'execution-trace-response',
      ),
    [selectedRow?.assistantMessage?.id],
  );

  const openConversation = (row: ExecutionTraceRow) => {
    handleSelectConversation(row.conversation);
    onEnterChat?.();
  };

  const copyTraceId = async (traceId?: string) => {
    if (!traceId || !navigator?.clipboard?.writeText) {
      return;
    }

    await navigator.clipboard.writeText(traceId);
    setCopiedTraceId(traceId);
    setTimeout(() => {
      setCopiedTraceId((current) => (current === traceId ? null : current));
    }, 1500);
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-3xl border border-white/10 bg-[#18191d] p-5 text-sm text-zinc-300">
          <div className="flex items-center gap-3 text-emerald-200">
            <IconActivityHeartbeat size={18} />
            <span className="text-xs uppercase tracking-[0.18em] text-zinc-500">
              Total Runs
            </span>
          </div>
          <p className="mt-4 text-3xl font-semibold text-white">{rows.length}</p>
          <p className="mt-2 leading-6 text-zinc-400">
            브라우저 세션에 저장된 실행 단위 수입니다.
          </p>
        </div>

        <div className="rounded-3xl border border-white/10 bg-[#18191d] p-5 text-sm text-zinc-300">
          <div className="flex items-center gap-3 text-emerald-200">
            <IconCheck size={18} />
            <span className="text-xs uppercase tracking-[0.18em] text-zinc-500">
              Success Rate
            </span>
          </div>
          <p className="mt-4 text-3xl font-semibold text-white">
            {rows.length > 0 ? `${Math.round((successfulRuns / rows.length) * 100)}%` : '-'}
          </p>
          <p className="mt-2 leading-6 text-zinc-400">
            성공 {successfulRuns}건, 실패 {failedRuns}건입니다.
          </p>
        </div>

        <div className="rounded-3xl border border-white/10 bg-[#18191d] p-5 text-sm text-zinc-300">
          <div className="flex items-center gap-3 text-emerald-200">
            <IconClockHour4 size={18} />
            <span className="text-xs uppercase tracking-[0.18em] text-zinc-500">
              Avg Duration
            </span>
          </div>
          <p className="mt-4 text-3xl font-semibold text-white">
            {formatDuration(averageDurationMs)}
          </p>
          <p className="mt-2 leading-6 text-zinc-400">
            요청부터 최종 응답까지의 평균 시간입니다.
          </p>
        </div>

        <div className="rounded-3xl border border-white/10 bg-[#18191d] p-5 text-sm text-zinc-300">
          <div className="flex items-center gap-3 text-emerald-200">
            <IconHierarchy3 size={18} />
            <span className="text-xs uppercase tracking-[0.18em] text-zinc-500">
              Avg Tokens
            </span>
          </div>
          <p className="mt-4 text-3xl font-semibold text-white">
            {averageTokens ? averageTokens.toLocaleString('ko-KR') : '-'}
          </p>
          <p className="mt-2 leading-6 text-zinc-400">
            {phoenixStatusLabel}
          </p>
        </div>
      </section>

      <section className="rounded-[28px] border border-white/10 bg-[#18191d] p-6 shadow-[0_20px_60px_rgba(0,0,0,0.2)]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-xl font-semibold text-white">Execution Trace</h2>
            <p className="mt-2 text-sm text-zinc-400">
              각 사용자 요청이 어떤 step과 tool call을 거쳐 응답되었는지 trace 단위로 살펴보는 화면입니다.
            </p>
          </div>

          <div className="flex flex-col gap-3 lg:items-end">
            <label className="flex min-w-[280px] items-center gap-3 rounded-full border border-white/10 bg-black/20 px-4 py-3 text-sm text-zinc-300">
              <IconSearch size={16} className="text-zinc-500" />
              <input
                className="w-full bg-transparent outline-none placeholder:text-zinc-500"
                placeholder="trace id, 요청문, 대화명 검색"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
              />
            </label>

            <div className="flex flex-wrap gap-2">
              {(['all', 'success', 'needs_input', 'error', 'pending'] as const).map((status) => (
                <button
                  key={status}
                  className={`rounded-full border px-3 py-2 text-xs transition ${
                    statusFilter === status
                      ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                      : 'border-white/10 bg-black/20 text-zinc-400 hover:border-white/20 hover:text-white'
                  }`}
                  onClick={() => setStatusFilter(status)}
                  type="button"
                >
                  {status === 'all' ? 'All' : statusLabel(status)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {filteredRows.length === 0 ? (
        <section className="flex min-h-[320px] flex-col items-center justify-center rounded-[28px] border border-dashed border-white/10 bg-[#18191d] px-6 text-center">
          <IconTimeline size={28} className="text-zinc-500" />
          <p className="mt-4 text-lg font-semibold text-white">
            표시할 execution trace가 없습니다.
          </p>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-400">
            채팅을 실행하거나 필터 조건을 완화하면 trace 목록이 이 영역에 표시됩니다.
          </p>
        </section>
      ) : (
        <section className="grid gap-5 2xl:grid-cols-[minmax(0,1.1fr)_minmax(460px,0.9fr)]">
          <div className="rounded-[28px] border border-white/10 bg-[#18191d] p-4 shadow-[0_20px_60px_rgba(0,0,0,0.2)]">
            <div className="mb-4 flex items-center justify-between px-2">
              <div>
                <h3 className="text-lg font-semibold text-white">Trace 목록</h3>
                <p className="mt-1 text-sm text-zinc-400">
                  총 {filteredRows.length}건
                </p>
              </div>
              <div className="rounded-full border border-white/10 bg-black/20 px-3 py-2 text-xs text-zinc-400">
                {phoenixStatusLabel}
              </div>
            </div>

            <div className="space-y-3">
              {filteredRows.map((row) => {
                const totalTokens = row.traceId
                  ? tokenUsageByTraceId[row.traceId]?.totalTokens
                  : undefined;
                const isSelected = row.id === selectedRow?.id;

                return (
                  <button
                    key={row.id}
                    className={`w-full rounded-3xl border p-4 text-left transition ${
                      isSelected
                        ? 'border-emerald-400/30 bg-emerald-500/10'
                        : 'border-white/10 bg-black/20 hover:border-white/20 hover:bg-white/[0.03]'
                    }`}
                    onClick={() => {
                      setSelectedTraceId(row.id);
                      setDetailTab('overview');
                    }}
                    type="button"
                  >
                    <div className="flex min-h-[304px] flex-col gap-4">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] ${statusBadgeClasses(row.status)}`}>
                            {statusLabel(row.status)}
                          </span>
                          <span className="text-xs text-zinc-500">{row.startedAtLabel}</span>
                        </div>
                        <p className="mt-3 line-clamp-2 text-lg font-semibold leading-7 text-white">
                          {row.requestPreview}
                        </p>
                        <p className="mt-2 text-[11px] uppercase tracking-[0.18em] text-zinc-500">
                          Final Response Preview
                        </p>
                        <p className="mt-2 line-clamp-4 text-sm leading-7 text-zinc-300">
                          {row.responsePreview}
                        </p>
                      </div>

                      <div className="mt-auto grid gap-2 text-xs text-zinc-400 sm:grid-cols-4">
                        <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3">
                          <p className="text-[10px] uppercase tracking-[0.16em] text-zinc-500">
                            Duration
                          </p>
                          <p className="mt-1 text-sm font-semibold text-white">
                            {row.durationLabel}
                          </p>
                        </div>
                        <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3">
                          <p className="text-[10px] uppercase tracking-[0.16em] text-zinc-500">
                            Tokens
                          </p>
                          <p className="mt-1 text-sm font-semibold text-white">
                            {typeof totalTokens === 'number'
                              ? totalTokens.toLocaleString('ko-KR')
                              : tokenUsageLoading
                                ? '...'
                                : '-'}
                          </p>
                        </div>
                        <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3">
                          <p className="text-[10px] uppercase tracking-[0.16em] text-zinc-500">
                            Steps
                          </p>
                          <p className="mt-1 text-sm font-semibold text-white">
                            {row.stepCount}
                          </p>
                        </div>
                        <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3">
                          <p className="text-[10px] uppercase tracking-[0.16em] text-zinc-500">
                            Tools
                          </p>
                          <p className="mt-1 text-sm font-semibold text-white">
                            {row.toolCount}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                        <span className="rounded-full border border-white/10 bg-black/20 px-2.5 py-1">
                          {row.conversationName}
                        </span>
                        {row.traceId ? (
                          <span className="break-all text-zinc-500">trace: {row.traceId}</span>
                        ) : (
                          <span>trace 없음</span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-[28px] border border-white/10 bg-[#18191d] p-5 shadow-[0_20px_60px_rgba(0,0,0,0.2)] 2xl:sticky 2xl:top-6 2xl:max-h-[calc(100vh-4rem)] 2xl:overflow-y-auto">
            {selectedRow ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] ${statusBadgeClasses(selectedRow.status)}`}>
                        {statusLabel(selectedRow.status)}
                      </span>
                      <span className="text-xs text-zinc-500">{selectedRow.startedAtLabel}</span>
                    </div>
                    <h3 className="mt-3 text-xl font-semibold leading-8 text-white">
                      {selectedRow.requestPreview}
                    </h3>
                    <p className="mt-2 text-sm text-zinc-400">
                      {selectedRow.conversationName}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      className="rounded-full border border-white/10 bg-black/20 px-3 py-2 text-xs text-zinc-300 transition hover:border-emerald-400/30 hover:text-white"
                      onClick={() => openConversation(selectedRow)}
                      type="button"
                    >
                      Chat으로 이동
                    </button>
                    {selectedRow.traceId && (
                      <button
                        className="rounded-full border border-white/10 bg-black/20 px-3 py-2 text-xs text-zinc-300 transition hover:border-emerald-400/30 hover:text-white"
                        onClick={() => copyTraceId(selectedRow.traceId)}
                        type="button"
                      >
                        {copiedTraceId === selectedRow.traceId ? 'Trace ID 복사됨' : 'Trace ID 복사'}
                      </button>
                    )}
                    {selectedRow.traceId && phoenixBaseUrl && (
                      <a
                        className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-black/20 px-3 py-2 text-xs text-zinc-300 transition hover:border-emerald-400/30 hover:text-white"
                        href={phoenixBaseUrl}
                        rel="noreferrer"
                        target="_blank"
                      >
                        Phoenix 열기
                        <IconArrowUpRight size={14} />
                      </a>
                    )}
                  </div>
                </div>

                <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-2">
                  <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                    <p className="text-[10px] uppercase tracking-[0.18em] text-zinc-500">
                      Duration
                    </p>
                    <p className="mt-2 text-lg font-semibold text-white">
                      {selectedRow.durationLabel}
                    </p>
                  </div>
                  <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                    <p className="text-[10px] uppercase tracking-[0.18em] text-zinc-500">
                      Timeline Events
                    </p>
                    <p className="mt-2 text-lg font-semibold text-white">
                      {selectedRow.timeline.length}
                    </p>
                  </div>
                  <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                    <p className="text-[10px] uppercase tracking-[0.18em] text-zinc-500">
                      Tokens
                    </p>
                    <p className="mt-2 text-lg font-semibold text-white">
                      {selectedRow.traceId &&
                      typeof tokenUsageByTraceId[selectedRow.traceId]?.totalTokens === 'number'
                        ? tokenUsageByTraceId[selectedRow.traceId].totalTokens.toLocaleString('ko-KR')
                        : '-'}
                    </p>
                  </div>
                  <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                    <p className="text-[10px] uppercase tracking-[0.18em] text-zinc-500">
                      Tool Count
                    </p>
                    <p className="mt-2 text-lg font-semibold text-white">
                      {selectedRow.toolCount}
                    </p>
                  </div>
                </div>

                <div className="mt-5 flex gap-2 rounded-full border border-white/10 bg-black/20 p-1">
                  {([
                    { key: 'overview', label: 'Overview' },
                    { key: 'timeline', label: 'Timeline' },
                    { key: 'metadata', label: 'Metadata' },
                  ] as const).map((tab) => (
                    <button
                      key={tab.key}
                      className={`flex-1 rounded-full px-3 py-2 text-sm transition ${
                        detailTab === tab.key
                          ? 'bg-emerald-500/10 text-emerald-200'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                      onClick={() => setDetailTab(tab.key)}
                      type="button"
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {detailTab === 'overview' && (
                  <div className="mt-5 space-y-4">
                    <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                      <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                        User Request
                      </p>
                      <p className="mt-3 whitespace-pre-wrap text-[15px] leading-8 text-zinc-100">
                        {getMessageText(selectedRow.userMessage) || '(내용 없음)'}
                      </p>
                    </div>

                    <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                      <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                        Final Response
                      </p>
                      <div className="mt-3 max-h-[360px] overflow-y-auto pr-2">
                        <MemoizedReactMarkdown
                          className="prose prose-invert max-w-none text-[15px] leading-8 prose-p:my-3 prose-headings:text-white prose-strong:text-white prose-code:text-[#76b900] prose-pre:bg-black/40 prose-li:my-1 prose-ul:my-3 prose-ol:my-3"
                          components={markdownComponents}
                        >
                          {getMessageText(selectedRow.assistantMessage) || '응답 내용이 아직 없습니다.'}
                        </MemoizedReactMarkdown>
                      </div>
                    </div>

                    <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                      <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                        Tool Summary
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {selectedRow.toolNames.length > 0 ? (
                          selectedRow.toolNames.map((toolName) => (
                            <span
                              key={toolName}
                              className="rounded-full border border-emerald-400/20 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-100"
                            >
                              {toolName}
                            </span>
                          ))
                        ) : (
                          <span className="text-sm text-zinc-400">
                            기록된 tool call이 없습니다.
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {detailTab === 'timeline' && (
                  <div className="mt-5 space-y-3">
                    {selectedRow.timeline.map((entry) => (
                      <div
                        key={entry.id}
                        className="rounded-3xl border border-white/10 bg-black/20 p-4"
                        style={{ marginLeft: `${entry.depth * 12}px` }}
                      >
                        <div className="flex items-start gap-3">
                          <div className={`mt-1 h-2.5 w-2.5 rounded-full ${timelineBadgeClasses(entry.status)}`} />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 text-sm text-zinc-400">
                              <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-300">
                                Step {entry.order}
                              </span>
                              <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.14em] ${timelineKindChipClasses(entry.kind)}`}>
                                {timelineKindLabel(entry.kind)}
                              </span>
                              <span className="flex items-center gap-1 text-zinc-300">
                                {timelineIcon(entry.kind)}
                                {entry.title}
                              </span>
                              <span>{entry.timestampLabel}</span>
                            </div>
                            <p className="mt-2 text-sm leading-7 text-zinc-200">
                              {entry.summary}
                            </p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {detailTab === 'metadata' && (
                  <div className="mt-5 space-y-4">
                    <div className="rounded-3xl border border-white/10 bg-black/20 p-4 text-sm text-zinc-300">
                      <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                        Identifiers
                      </p>
                      <div className="mt-3 space-y-2">
                        <p>
                          <span className="text-zinc-500">Conversation ID</span>
                          <br />
                          <span className="break-all text-white">{selectedRow.conversation.id}</span>
                        </p>
                        <p>
                          <span className="text-zinc-500">Trace ID</span>
                          <br />
                          <span className="break-all text-white">
                            {selectedRow.traceId || '미수신'}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="rounded-3xl border border-white/10 bg-black/20 p-4 text-sm text-zinc-300">
                      <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                        Phoenix
                      </p>
                      <p className="mt-3 leading-6 text-zinc-300">
                        {phoenixAvailable
                          ? '현재 token usage는 Phoenix 기준으로 조회되었습니다. 상세 span 분석은 Phoenix UI에서 trace id로 이어서 볼 수 있습니다.'
                          : 'Phoenix 연결이 없더라도 이 화면에서는 브라우저 세션 기준 실행 구조를 확인할 수 있습니다.'}
                      </p>
                      {tokenUsageError && (
                        <p className="mt-3 text-sm text-rose-200">
                          {tokenUsageError}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </div>
        </section>
      )}
    </div>
  );
}
