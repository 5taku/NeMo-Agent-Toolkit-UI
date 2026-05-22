import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

import ChatbarContext from '@/components/Chatbar/Chatbar.context';
import { ConversationComponent } from '@/components/Chatbar/components/Conversation';
import HomeContext from '@/pages/api/home/home.context';
import type { Conversation } from '@/types/chat';

describe('Conversation navigation', () => {
  test('returns to the chat screen when a conversation is selected', () => {
    const handleEnterChat = jest.fn();
    const handleSelectConversation = jest.fn();

    const conversation: Conversation = {
      id: 'conversation-1',
      name: '하이하이',
      messages: [],
      folderId: null,
    };

    render(
      <HomeContext.Provider
        value={{
          state: {
            selectedConversation: null,
            messageIsStreaming: false,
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
        <ChatbarContext.Provider
          value={{
            state: {
              searchTerm: '',
              filteredConversations: [],
            },
            dispatch: jest.fn(),
            handleEnterChat,
            handleDeleteConversation: jest.fn(),
            handleClearConversations: jest.fn(),
            handleExportData: jest.fn(),
            handleImportConversations: jest.fn(),
          }}
        >
          <ConversationComponent conversation={conversation} />
        </ChatbarContext.Provider>
      </HomeContext.Provider>,
    );

    fireEvent.click(screen.getByRole('button', { name: '하이하이' }));

    expect(handleEnterChat).toHaveBeenCalledTimes(1);
    expect(handleSelectConversation).toHaveBeenCalledWith(conversation);
  });
});
