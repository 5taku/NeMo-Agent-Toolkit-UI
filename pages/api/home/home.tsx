'use client';

import { useEffect, useRef, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { GetServerSideProps } from 'next';
import Head from 'next/head';
import { env } from 'next-runtime-env';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';

import { AppSectionPage } from '@/components/AppNavigation/AppSectionPage';
import type { MenuKey } from '@/components/AppNavigation/appMenu';
import { SimpleLoginGate } from '@/components/Auth/SimpleLoginGate';
import { Chat } from '@/components/Chat/Chat';
import { ChatHeader } from '@/components/Chat/ChatHeader';
import { Chatbar } from '@/components/Chatbar/Chatbar';
import { useCreateReducer } from '@/hooks/useCreateReducer';
import { DataStreamManager } from '@/components/DataStreamDisplay/DataStreamManager';
import { Navbar } from '@/components/Mobile/Navbar';
import { useTheme } from '@/contexts/ThemeContext';
import {
  cleanConversationHistory,
  cleanSelectedConversation,
} from '@/utils/app/clean';
import {
  clearSimpleAuthSession,
  getStoredSimpleAuthSession,
  persistSimpleAuthSession,
  type SimpleAuthSession,
} from '@/utils/auth/simpleAuth';
import {
  saveConversation,
  saveConversations,
  updateConversation,
} from '@/utils/app/conversation';
import { saveFolders } from '@/utils/app/folders';
import { getWorkflowName } from '@/utils/app/helper';
import { getSettings } from '@/utils/app/settings';
import { Conversation } from '@/types/chat';
import { KeyValuePair } from '@/types/data';
import { FolderInterface, FolderType } from '@/types/folder';

import HomeContext from './home.context';
import { HomeInitialState, initialState } from './home.state';

const webSocketMode = initialState.webSocketMode ?? false;

function shouldRestoreAuthSession() {
  const autoLoginRestore =
    env('NEXT_PUBLIC_AUTO_LOGIN_RESTORE') ||
    process?.env?.NEXT_PUBLIC_AUTO_LOGIN_RESTORE ||
    process?.env?.AUTO_LOGIN_RESTORE;

  return autoLoginRestore !== 'false';
}

const Home = (_props: any) => {
  const { t } = useTranslation('chat');

  const contextValue = useCreateReducer<HomeInitialState>({
    initialState,
  });

  const workflow = getWorkflowName();

  const {
    state: { folders, conversations, selectedConversation, enableStreamingRagVizOptions },
    dispatch,
  } = contextValue;

  const { lightMode, setLightMode } = useTheme();
  const [authReady, setAuthReady] = useState(false);
  const [authSession, setAuthSession] = useState<SimpleAuthSession | null>(
    null,
  );
  const [activeAppMenu, setActiveAppMenu] = useState<MenuKey | null>(null);

  const webSocketModeRef = useRef<boolean>(
    typeof window !== 'undefined'
      ? (() => {
          const stored = sessionStorage.getItem('webSocketMode');
          return stored !== null ? stored === 'true' : webSocketMode;
        })()
      : webSocketMode
  );

  const handleSelectConversation = (conversation: Conversation) => {
    // Clear any streaming states before switching conversations
    dispatch({ field: 'messageIsStreaming', value: false });
    dispatch({ field: 'loading', value: false });

    dispatch({
      field: 'selectedConversation',
      value: conversation,
    });

    saveConversation(conversation);
  };

  // FOLDER OPERATIONS  --------------------------------------------

  const handleCreateFolder = (name: string, type: FolderType) => {
    const newFolder: FolderInterface = {
      id: uuidv4(),
      name,
      type,
    };

    const updatedFolders = [...folders, newFolder];

    dispatch({ field: 'folders', value: updatedFolders });
    saveFolders(updatedFolders);
  };

  const handleDeleteFolder = (folderId: string) => {
    const updatedFolders = folders.filter((f) => f.id !== folderId);
    dispatch({ field: 'folders', value: updatedFolders });
    saveFolders(updatedFolders);

    const updatedConversations: Conversation[] = conversations.map((c) => {
      if (c.folderId === folderId) {
        return {
          ...c,
          folderId: null,
        };
      }

      return c;
    });

    dispatch({ field: 'conversations', value: updatedConversations });
    saveConversations(updatedConversations);
  };

  const handleUpdateFolder = (folderId: string, name: string) => {
    const updatedFolders = folders.map((f) => {
      if (f.id === folderId) {
        return {
          ...f,
          name,
        };
      }

      return f;
    });

    dispatch({ field: 'folders', value: updatedFolders });

    saveFolders(updatedFolders);
  };

  // CONVERSATION OPERATIONS  --------------------------------------------

  const handleNewConversation = () => {
    // Check if current conversation is a homepage conversation with no messages
    if (selectedConversation?.isHomepageConversation && selectedConversation.messages.length === 0) {
      // Just remove the homepage flag to make it visible in sidebar, don't create a new conversation
      const updatedConversation = {
        ...selectedConversation,
        isHomepageConversation: undefined,
      };

      const updatedConversations = conversations.map(c =>
        c.id === selectedConversation.id ? updatedConversation : c
      );

      dispatch({ field: 'selectedConversation', value: updatedConversation });
      dispatch({ field: 'conversations', value: updatedConversations });

      saveConversation(updatedConversation);
      saveConversations(updatedConversations);

      return;
    }

    const newConversation: Conversation = {
      id: uuidv4(),
      name: t('New Conversation'),
      messages: [],
      folderId: null,
    };

    const updatedConversations = [...conversations, newConversation];

    dispatch({ field: 'selectedConversation', value: newConversation });
    dispatch({ field: 'conversations', value: updatedConversations });

    saveConversation(newConversation);
    saveConversations(updatedConversations);

    dispatch({ field: 'loading', value: false });
  };

  const handleUpdateConversation = (
    conversation: Conversation,
    data: KeyValuePair,
  ) => {
    const updatedConversation = {
      ...conversation,
      [data.key]: data.value,
    };

    const { single, all } = updateConversation(
      updatedConversation,
      conversations,
    );

    dispatch({ field: 'selectedConversation', value: single });
    dispatch({ field: 'conversations', value: all });
  };

  const handleLogin = (session: SimpleAuthSession) => {
    persistSimpleAuthSession(session);
    setAuthSession(session);
    setActiveAppMenu(null);
  };

  const handleLogout = () => {
    clearSimpleAuthSession();
    setAuthSession(null);
    setActiveAppMenu(null);
  };

  // EFFECTS  --------------------------------------------

  useEffect(() => {
    if (shouldRestoreAuthSession()) {
      const storedSession = getStoredSimpleAuthSession();
      setAuthSession(storedSession);
    } else {
      clearSimpleAuthSession();
      setAuthSession(null);
    }

    setActiveAppMenu(null);
    setAuthReady(true);
  }, []);

  useEffect(() => {
    if (window.innerWidth < 640) {
      dispatch({ field: 'showChatbar', value: false });
    }
  }, [selectedConversation, dispatch]);

  useEffect(() => {
    const settings = getSettings();
    if (settings.theme) {
      setLightMode(settings.theme);
    }

    const showChatbar = sessionStorage.getItem('showChatbar');
    if (showChatbar) {
      dispatch({ field: 'showChatbar', value: showChatbar === 'true' });
    }

    const enableIntermediateSteps = sessionStorage.getItem('enableIntermediateSteps');
    if (enableIntermediateSteps !== null) {
      dispatch({ field: 'enableIntermediateSteps', value: enableIntermediateSteps === 'true' });
    }

    const expandIntermediateSteps = sessionStorage.getItem('expandIntermediateSteps');
    if (expandIntermediateSteps !== null) {
      dispatch({ field: 'expandIntermediateSteps', value: expandIntermediateSteps === 'true' });
    }

    const intermediateStepOverride = sessionStorage.getItem('intermediateStepOverride');
    if (intermediateStepOverride !== null) {
      dispatch({ field: 'intermediateStepOverride', value: intermediateStepOverride === 'true' });
    }

    const folders = sessionStorage.getItem('folders');
    if (folders) {
      dispatch({ field: 'folders', value: JSON.parse(folders) });
    }

    const conversationHistory = sessionStorage.getItem('conversationHistory');
    if (conversationHistory) {
      const parsedConversationHistory: Conversation[] =
        JSON.parse(conversationHistory);
      const cleanedConversationHistory = cleanConversationHistory(
        parsedConversationHistory,
      );

      dispatch({ field: 'conversations', value: cleanedConversationHistory });
    }

    const selectedConversation = sessionStorage.getItem('selectedConversation');
    if (selectedConversation) {
      const parsedSelectedConversation: Conversation =
        JSON.parse(selectedConversation);
      const cleanedSelectedConversation = cleanSelectedConversation(
        parsedSelectedConversation,
      );

      dispatch({
        field: 'selectedConversation',
        value: cleanedSelectedConversation,
      });
    } else {
      // Create homepage conversation like sidebar does, but mark it as homepage conversation
      const homepageConversation: Conversation = {
        id: uuidv4(),
        name: t('New Conversation'),
        messages: [],
        folderId: null,
        isHomepageConversation: true, // Flag to track it's a homepage conversation
      };

      const updatedConversations = [...conversations, homepageConversation];

      dispatch({ field: 'selectedConversation', value: homepageConversation });
      dispatch({ field: 'conversations', value: updatedConversations });

      saveConversation(homepageConversation);
      saveConversations(updatedConversations);
    }
  }, [dispatch, t, setLightMode]);

  if (!authReady) {
    return null;
  }

  if (!authSession) {
    return <SimpleLoginGate onLogin={handleLogin} />;
  }

  return (
    <HomeContext.Provider
      value={{
        ...contextValue,
        handleNewConversation,
        handleCreateFolder,
        handleDeleteFolder,
        handleUpdateFolder,
        handleSelectConversation,
        handleUpdateConversation,
      }}
    >
      <Head>
        <title>{workflow}</title>
        <meta name="description" content={workflow} />
        <meta
          name="viewport"
          content="height=device-height ,width=device-width, initial-scale=1, user-scalable=no"
        />
        <link rel="icon" href="/bot-avatar.svg" />
      </Head>
      {selectedConversation && (
        <div
          className={`flex h-screen w-screen flex-col text-sm text-white dark:text-white ${lightMode}`}
        >
          <div className="fixed top-0 w-full sm:hidden">
            <Navbar
              selectedConversation={selectedConversation}
              onNewConversation={handleNewConversation}
            />
          </div>

          <div className="flex h-full w-full sm:pt-0">
            <Chatbar
              role={authSession.role}
              activeMenuKey={activeAppMenu}
              onAppMenuSelect={(key) => setActiveAppMenu(key)}
              onEnterChat={() => setActiveAppMenu(null)}
            />

            <main className="relative flex h-full w-full min-w-0 max-w-full flex-col overflow-hidden border-l pt-0 transition-width md:pt-0 dark:border-white/20">
              <div className="flex h-full min-h-0 flex-1 flex-col min-w-0 max-w-full overflow-hidden bg-[#111215] dark:bg-black">
                {activeAppMenu ? (
                  <>
                    <div className="shrink-0 border-b border-white/5 bg-[#111215] px-4 pt-4 dark:bg-black">
                      <div className="flex justify-end pb-4">
                        <div className="flex items-center gap-2 rounded-full border border-white/10 bg-black/50 px-3 py-2 text-xs text-zinc-200 backdrop-blur">
                          <span
                            className={`rounded-full px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] ${
                              authSession.role === 'admin'
                                ? 'bg-amber-300/20 text-amber-100'
                                : 'bg-emerald-400/20 text-emerald-100'
                            }`}
                          >
                            {authSession.role}
                          </span>
                          <span className="font-medium">{authSession.userId}</span>
                          <button
                            className="rounded-full border border-white/10 px-2 py-1 transition hover:border-emerald-400 hover:text-emerald-300"
                            onClick={handleLogout}
                            type="button"
                          >
                            Logout
                          </button>
                        </div>
                      </div>
                    </div>
                    <AppSectionPage
                      menuKey={activeAppMenu}
                      role={authSession.role}
                      userId={authSession.userId}
                      onEnterChat={() => setActiveAppMenu(null)}
                    />
                  </>
                ) : (
                  <>
                    <ChatHeader
                      authSession={authSession}
                      onLogout={handleLogout}
                      webSocketModeRef={webSocketModeRef}
                    />
                    {enableStreamingRagVizOptions && (
                      <DataStreamManager
                        selectedConversation={selectedConversation}
                        dispatch={dispatch}
                      />
                    )}
                    <Chat />
                  </>
                )}
              </div>
            </main>
          </div>
        </div>
      )}
    </HomeContext.Provider>
  );
};
export default Home;

export const getServerSideProps: GetServerSideProps = async ({ locale }) => {
  const defaultModelId = process.env.NAT_DEFAULT_MODEL || '';

  return {
    props: {
      defaultModelId,
      ...(await serverSideTranslations(locale ?? 'en', [
        'common',
        'chat',
        'sidebar',
        'markdown',
        'promptbar',
        'settings',
      ])),
    },
  };
};
