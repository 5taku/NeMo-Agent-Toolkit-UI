'use client';

import {
  IconHistory,
  IconMessageCircle2,
  IconMessages,
  IconSearch,
} from '@tabler/icons-react';
import { useContext, useEffect, useMemo, useState } from 'react';

import HomeContext from '@/pages/api/home/home.context';
import { saveConversation, saveConversations } from '@/utils/app/conversation';
import type { Conversation, Message, MessageTokenUsage } from '@/types/chat';

interface ChatHistoryRow {
  id: string;
  conversation: Conversation;
  conversationName: string;
  messageIndex: number;
  messageText: string;
  timestampLabel: string;
  assistantTraceId?: string;
  assistantTokenUsage?: MessageTokenUsage;
}

type TokenUsageEntry = MessageTokenUsage;

function getMessageText(message: Message): string {
  if (typeof message.content === 'string') {
    return message.content.trim();
  }

  return '';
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

function findAssistantMessage(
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

function pickPreferredTokenUsage(
  storedUsage?: MessageTokenUsage,
  tracedUsage?: TokenUsageEntry,
): MessageTokenUsage | undefined {
  if (!storedUsage) {
    return tracedUsage;
  }

  if (!tracedUsage) {
    return storedUsage;
  }

  if (storedUsage.isEstimated && !tracedUsage.isEstimated) {
    return tracedUsage;
  }

  if (!storedUsage.isEstimated && tracedUsage.isEstimated) {
    return storedUsage;
  }

  return tracedUsage.totalTokens >= storedUsage.totalTokens
    ? tracedUsage
    : storedUsage;
}

function areTokenUsagesEqual(
  left?: MessageTokenUsage,
  right?: MessageTokenUsage,
): boolean {
  if (!left && !right) {
    return true;
  }

  if (!left || !right) {
    return false;
  }

  return (
    left.promptTokens === right.promptTokens &&
    left.completionTokens === right.completionTokens &&
    left.totalTokens === right.totalTokens &&
    Boolean(left.isEstimated) === Boolean(right.isEstimated) &&
    (left.projectName || '') === (right.projectName || '')
  );
}

export function buildChatHistoryRows(
  conversations: Conversation[],
): ChatHistoryRow[] {
  const rows: ChatHistoryRow[] = [];

  conversations
    .slice()
    .reverse()
    .forEach((conversation) => {
      conversation.messages
        .map((message, index) => ({ message, index }))
        .filter(({ message }) => message.role === 'user')
        .reverse()
        .forEach(({ message, index }) => {
          const assistantMessage = findAssistantMessage(conversation, index);
          rows.push({
            id: `${conversation.id}-${message.id ?? index}`,
            conversation,
            conversationName: conversation.name,
            messageIndex: index + 1,
            messageText: getMessageText(message) || '(내용 없음)',
            timestampLabel: formatTimestamp(message.timestamp),
            assistantTraceId: assistantMessage?.observabilityTraceId,
            assistantTokenUsage: assistantMessage?.tokenUsage,
          });
        });
    });

  return rows;
}

export function MonitoringChatHistoryPanel({
  onEnterChat,
}: {
  onEnterChat?: () => void;
}) {
  const {
    state: { conversations, selectedConversation },
    dispatch: homeDispatch,
    handleSelectConversation,
  } = useContext(HomeContext);

  const rows = useMemo(() => buildChatHistoryRows(conversations), [conversations]);
  const [tokenUsageByTraceId, setTokenUsageByTraceId] = useState<Record<string, TokenUsageEntry>>({});
  const [tokenUsageLoading, setTokenUsageLoading] = useState(false);
  const [tokenUsageError, setTokenUsageError] = useState<string | null>(null);
  const [phoenixAvailable, setPhoenixAvailable] = useState(false);

  const traceIdsToFetch = useMemo(
    () =>
      Array.from(
        new Set(
          rows
            .filter((row) => row.assistantTraceId && !row.assistantTokenUsage)
            .map((row) => row.assistantTraceId)
            .filter((traceId): traceId is string => Boolean(traceId)),
        ),
      ),
    [rows],
  );
  const traceIdsKey = useMemo(() => traceIdsToFetch.join('|'), [traceIdsToFetch]);
  const hasTraceIds = rows.some((row) => Boolean(row.assistantTraceId));

  useEffect(() => {
    let isCancelled = false;

    const fetchTokenUsage = async () => {
      if (traceIdsToFetch.length === 0) {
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
          body: JSON.stringify({ traceIds: traceIdsToFetch }),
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
  }, [traceIdsKey, traceIdsToFetch]);

  useEffect(() => {
    if (Object.keys(tokenUsageByTraceId).length === 0) {
      return;
    }

    let hasChanges = false;

    const updatedConversations = conversations.map((conversation) => {
      let conversationChanged = false;

      const updatedMessages = conversation.messages.map((message) => {
        if (message.role !== 'assistant' || !message.observabilityTraceId) {
          return message;
        }

        const tokenUsage = tokenUsageByTraceId[message.observabilityTraceId];
        if (!tokenUsage) {
          return message;
        }

        const preferredUsage = pickPreferredTokenUsage(
          message.tokenUsage,
          tokenUsage,
        );
        if (!preferredUsage || areTokenUsagesEqual(message.tokenUsage, preferredUsage)) {
          return message;
        }

        hasChanges = true;
        conversationChanged = true;
        return {
          ...message,
          tokenUsage: preferredUsage,
        };
      });

      return conversationChanged
        ? { ...conversation, messages: updatedMessages }
        : conversation;
    });

    if (!hasChanges) {
      return;
    }

    homeDispatch({ field: 'conversations', value: updatedConversations });
    saveConversations(updatedConversations);

    if (selectedConversation) {
      const updatedSelectedConversation = updatedConversations.find(
        (conversation) => conversation.id === selectedConversation.id,
      );

      if (updatedSelectedConversation) {
        homeDispatch({
          field: 'selectedConversation',
          value: updatedSelectedConversation,
        });
        saveConversation(updatedSelectedConversation);
      }
    }
  }, [conversations, homeDispatch, selectedConversation, tokenUsageByTraceId]);

  const totalUserMessages = rows.length;
  const totalConversations = conversations.filter(
    (conversation) => conversation.messages.length > 0,
  ).length;
  const latestPrompt = rows[0]?.messageText ?? '-';

  const getTotalTokensLabel = (row: ChatHistoryRow) => {
    const tokenUsage = pickPreferredTokenUsage(
      row.assistantTokenUsage,
      row.assistantTraceId ? tokenUsageByTraceId[row.assistantTraceId] : undefined,
    );
    if (tokenUsage) {
      const formattedValue = tokenUsage.totalTokens.toLocaleString('ko-KR');
      return tokenUsage.isEstimated ? `~${formattedValue}` : formattedValue;
    }

    if (!row.assistantTraceId) {
      return 'Trace 없음';
    }

    if (tokenUsageLoading) {
      return '조회 중';
    }

    if (tokenUsageError) {
      return '조회 실패';
    }

    return phoenixAvailable ? '미집계' : 'Phoenix 미연결';
  };

  const phoenixStatusLabel = hasTraceIds
    ? phoenixAvailable
      ? 'Phoenix 연결됨'
      : tokenUsageLoading
        ? 'Phoenix 조회 중'
        : tokenUsageError
          ? 'Phoenix 조회 실패'
          : 'Phoenix 미연결'
    : rows.length > 0
      ? 'Trace 미수신'
      : '대기 중';

  return (
    <div className="flex flex-col gap-6">
      <section className="grid gap-4 md:grid-cols-3">
        <div className="rounded-3xl border border-white/10 bg-[#18191d] p-5 text-sm text-zinc-300">
          <div className="flex items-center gap-3 text-emerald-200">
            <IconMessages size={18} />
            <span className="text-xs uppercase tracking-[0.18em] text-zinc-500">
              Conversations
            </span>
          </div>
          <p className="mt-4 text-3xl font-semibold text-white">
            {totalConversations}
          </p>
          <p className="mt-2 leading-6 text-zinc-400">
            메시지가 있는 대화 수입니다.
          </p>
        </div>

        <div className="rounded-3xl border border-white/10 bg-[#18191d] p-5 text-sm text-zinc-300">
          <div className="flex items-center gap-3 text-emerald-200">
            <IconMessageCircle2 size={18} />
            <span className="text-xs uppercase tracking-[0.18em] text-zinc-500">
              User Prompts
            </span>
          </div>
          <p className="mt-4 text-3xl font-semibold text-white">
            {totalUserMessages}
          </p>
          <p className="mt-2 leading-6 text-zinc-400">
            저장된 사용자 발화 수입니다.
          </p>
        </div>

        <div className="rounded-3xl border border-white/10 bg-[#18191d] p-5 text-sm text-zinc-300">
          <div className="flex items-center gap-3 text-emerald-200">
            <IconSearch size={18} />
            <span className="text-xs uppercase tracking-[0.18em] text-zinc-500">
              Latest Prompt
            </span>
          </div>
          <p className="mt-4 line-clamp-2 text-lg font-semibold text-white">
            {latestPrompt}
          </p>
          <p className="mt-2 leading-6 text-zinc-400">
            가장 최근 사용자 발화입니다.
          </p>
        </div>
      </section>

      <section className="rounded-[28px] border border-white/10 bg-[#18191d] p-6 shadow-[0_20px_60px_rgba(0,0,0,0.2)]">
        <div className="mb-5 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-white">발화 이력</h2>
            <p className="mt-2 text-sm text-zinc-400">
              현재 브라우저 세션에 저장된 사용자 발화와 Phoenix trace 기준 token usage입니다. 실사용량이 없으면 Phoenix span payload 기준 추정치가 `~`로 표시됩니다.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="rounded-full border border-white/10 bg-black/20 px-3 py-2 text-xs text-zinc-400">
              총 {rows.length}건
            </div>
            <div className="rounded-full border border-white/10 bg-black/20 px-3 py-2 text-xs text-zinc-400">
              {phoenixStatusLabel}
            </div>
          </div>
        </div>

        {rows.length === 0 ? (
          <div className="flex min-h-[240px] flex-col items-center justify-center rounded-3xl border border-dashed border-white/10 bg-black/20 px-6 text-center">
            <IconHistory size={28} className="text-zinc-500" />
            <p className="mt-4 text-lg font-semibold text-white">
              아직 저장된 발화 이력이 없습니다.
            </p>
            <p className="mt-2 max-w-xl text-sm leading-6 text-zinc-400">
              채팅 화면에서 메시지를 보내면 이 메뉴에 사용자 발화가 표 형태로 쌓입니다.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full border-separate border-spacing-0 overflow-hidden rounded-2xl">
              <thead>
                <tr className="bg-black/30 text-left text-xs uppercase tracking-[0.18em] text-zinc-500">
                  <th className="rounded-tl-2xl px-4 py-4 font-medium">대화명</th>
                  <th className="px-4 py-4 font-medium">사용자 발화</th>
                  <th className="px-4 py-4 font-medium">Total Tokens</th>
                  <th className="px-4 py-4 font-medium">메시지 순번</th>
                  <th className="rounded-tr-2xl px-4 py-4 font-medium">시각</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    className="cursor-pointer border-b border-white/5 bg-white/[0.02] text-sm text-zinc-200 transition-colors hover:bg-emerald-500/10"
                    onClick={() => {
                      handleSelectConversation(row.conversation);
                      onEnterChat?.();
                    }}
                  >
                    <td className="px-4 py-4 align-top">
                      <div className="font-medium text-white">
                        {row.conversationName}
                      </div>
                    </td>
                    <td className="max-w-[520px] px-4 py-4 align-top text-zinc-300">
                      <div className="line-clamp-2">{row.messageText}</div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 align-top text-zinc-300">
                      {getTotalTokensLabel(row)}
                    </td>
                    <td className="px-4 py-4 align-top text-zinc-400">
                      {row.messageIndex}
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 align-top text-zinc-400">
                      {row.timestampLabel}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
