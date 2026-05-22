import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

jest.mock('@/components/Markdown/CustomComponents', () => ({
  getReactMarkDownCustomComponents: () => ({}),
}));

jest.mock('@/components/Markdown/MemoizedReactMarkdown', () => ({
  MemoizedReactMarkdown: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import {
  buildExecutionTraceRows,
  MonitoringExecutionTracePanel,
} from '@/components/AppNavigation/MonitoringExecutionTracePanel';
import HomeContext from '@/pages/api/home/home.context';
import type { Conversation } from '@/types/chat';

const conversations: Conversation[] = [
  {
    id: 'conversation-1',
    name: '첫 번째 대화',
    folderId: null,
    messages: [
      {
        id: 'user-1',
        role: 'user',
        content: '재고 현황 알려줘',
        timestamp: 1710000100000,
      },
      {
        id: 'assistant-1',
        role: 'assistant',
        content: '재고는 120개 남아 있습니다.',
        timestamp: 1710000160000,
        observabilityTraceId: 'trace-stock-1',
        intermediateSteps: [
          {
            id: 'step-1',
            content: {
              name: 'inventory_search_tool',
              payload: 'warehouse=seoul',
            },
          },
          {
            id: 'step-2',
            content: {
              name: 'summarize_result',
              payload: '재고 수량을 요약합니다.',
            },
          },
        ],
      },
      {
        id: 'user-2',
        role: 'user',
        content: '어제 실패한 주문 원인도 봐줘',
        timestamp: 1710000200000,
      },
      {
        id: 'assistant-2',
        role: 'assistant',
        content: '주문 시스템에서 결제 승인 타임아웃이 있었습니다.',
        timestamp: 1710000260000,
        observabilityTraceId: 'trace-order-2',
        errorMessages: [
          {
            content: {
              message: 'Payment Timeout',
              details: 'PG 승인 응답이 제한 시간을 초과했습니다.',
            },
          },
        ],
      },
    ],
  },
];

describe('MonitoringExecutionTracePanel', () => {
  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        phoenixAvailable: true,
        tokenUsageByTraceId: {
          'trace-stock-1': {
            promptTokens: 20,
            completionTokens: 40,
            totalTokens: 60,
          },
          'trace-order-2': {
            promptTokens: 10,
            completionTokens: 15,
            totalTokens: 25,
          },
        },
      }),
    }) as jest.Mock;
  });

  test('buildExecutionTraceRows returns reverse chronological execution rows with status and tools', () => {
    const rows = buildExecutionTraceRows(conversations);

    expect(rows).toHaveLength(2);
    expect(rows[0].requestPreview).toContain('어제 실패한 주문 원인도 봐줘');
    expect(rows[0].status).toBe('error');
    expect(rows[1].status).toBe('success');
    expect(rows[1].toolNames).toContain('inventory_search_tool');
    expect(rows[1].timeline.some((entry) => entry.kind === 'tool')).toBe(true);
  });

  test('renders trace list, shows token usage, and switches detail when selecting another trace', async () => {
    const handleSelectConversation = jest.fn();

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
        <MonitoringExecutionTracePanel />
      </HomeContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getAllByText('Phoenix 연결됨').length).toBeGreaterThan(0);
    });

    expect(screen.getByText('60')).toBeInTheDocument();
    expect(screen.getAllByText('어제 실패한 주문 원인도 봐줘').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /재고 현황 알려줘/i }));

    expect(screen.getByText('inventory_search_tool')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Chat으로 이동' }));

    expect(handleSelectConversation).toHaveBeenCalledWith(conversations[0]);
  });
});
