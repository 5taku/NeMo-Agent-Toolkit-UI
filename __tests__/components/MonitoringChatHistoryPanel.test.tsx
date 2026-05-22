import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { buildChatHistoryRows, MonitoringChatHistoryPanel } from '@/components/AppNavigation/MonitoringChatHistoryPanel';
import HomeContext from '@/pages/api/home/home.context';
import type { Conversation } from '@/types/chat';

const conversations: Conversation[] = [
  {
    id: 'conversation-1',
    name: '첫 번째 대화',
    folderId: null,
    messages: [
      {
        id: 'assistant-1',
        role: 'assistant',
        content: '안녕하세요',
        timestamp: 1710000000000,
      },
      {
        id: 'user-1',
        role: 'user',
        content: '첫 질문',
        timestamp: 1710000100000,
      },
      {
        id: 'user-2',
        role: 'user',
        content: '두 번째 질문',
        timestamp: 1710000200000,
      },
      {
        id: 'assistant-2',
        role: 'assistant',
        content: '두 번째 답변',
        timestamp: 1710000300000,
        observabilityTraceId: 'trace-xyz',
      },
    ],
  },
];

describe('MonitoringChatHistoryPanel', () => {
  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        phoenixAvailable: true,
        tokenUsageByTraceId: {
          'trace-xyz': {
            promptTokens: 11,
            completionTokens: 19,
            totalTokens: 30,
          },
        },
      }),
    }) as jest.Mock;
  });

  test('buildChatHistoryRows returns only user messages in reverse chronological order', () => {
    const rows = buildChatHistoryRows(conversations);

    expect(rows).toHaveLength(2);
    expect(rows[0].messageText).toBe('두 번째 질문');
    expect(rows[1].messageText).toBe('첫 질문');
    expect(rows[0].assistantTraceId).toBe('trace-xyz');
    expect(rows[1].assistantTraceId).toBeUndefined();
  });

  test('selects the conversation, shows total tokens, and returns to chat when a row is clicked', async () => {
    const handleSelectConversation = jest.fn();
    const handleEnterChat = jest.fn();

    render(
      <HomeContext.Provider
        value={{
          state: {
            conversations,
          } as any,
          dispatch: jest.fn(),
          handleNewConversation: jest.fn(),
          handleCreateFolder: jest.fn(),
          handleDeleteFolder: jest.fn(),
          handleUpdateFolder: jest.fn(),
          handleSelectConversation,
          handleUpdateConversation: jest.fn(),
        }}
      >
        <MonitoringChatHistoryPanel onEnterChat={handleEnterChat} />
      </HomeContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('30')).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByText('두 번째 질문')[1]);

    expect(handleSelectConversation).toHaveBeenCalledWith(conversations[0]);
    expect(handleEnterChat).toHaveBeenCalledTimes(1);
  });

  test('shows trace-missing state when no assistant trace id exists for a row', async () => {
    const traceLessConversation: Conversation[] = [
      {
        id: 'conversation-2',
        name: '추적 없는 대화',
        folderId: null,
        messages: [
          {
            id: 'user-1',
            role: 'user',
            content: 'trace 없어도 보여야 함',
            timestamp: 1710000400000,
          },
          {
            id: 'assistant-1',
            role: 'assistant',
            content: '하지만 trace id는 없음',
            timestamp: 1710000500000,
          },
        ],
      },
    ];

    render(
      <HomeContext.Provider
        value={{
          state: {
            conversations: traceLessConversation,
          } as any,
          dispatch: jest.fn(),
          handleNewConversation: jest.fn(),
          handleCreateFolder: jest.fn(),
          handleDeleteFolder: jest.fn(),
          handleUpdateFolder: jest.fn(),
          handleSelectConversation: jest.fn(),
          handleUpdateConversation: jest.fn(),
        }}
      >
        <MonitoringChatHistoryPanel />
      </HomeContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Trace 미수신')).toBeInTheDocument();
    });

    expect(screen.getByText('Trace 없음')).toBeInTheDocument();
  });
});
