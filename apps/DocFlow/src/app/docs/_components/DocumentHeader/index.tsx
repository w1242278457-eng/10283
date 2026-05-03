'use client';

import { FileText, MessageSquare, RefreshCw } from 'lucide-react';

import { CollaborationUsers } from './components/collaboration-users';
import { DocumentActions } from './components/document-actions';
import { GithubLink } from './components/github-link';
import type { DocumentHeaderProps } from './types';

import { useEditorStore } from '@/stores/editorStore';
import { useChatStore } from '@/stores/chatStore';
import { cn } from '@/utils';

export default function DocumentHeader({
  provider,
  connectedUsers = [],
  connectedUsersWithPresence = [],
  currentUser,
  documentId,
  documentName = '未命名文档',
  documentTitle,
  doc,
  connectionStatus = 'connected',
  isAISyncing = false,
}: DocumentHeaderProps) {
  const isCollaborationMode = Boolean(provider) && Array.isArray(connectedUsers);
  const { editor } = useEditorStore();
  const { isOpen: isChatOpen, togglePanel } = useChatStore();

  const allUsers = [
    ...connectedUsers,
    ...(currentUser && !connectedUsers.find((u) => u.id === currentUser.id) ? [currentUser] : []),
  ];

  const displayTitle = documentTitle || documentName || '未命名文档';

  return (
    <div className="flex items-center justify-between px-6 py-3 bg-white border-b border-gray-200 dark:bg-gray-900 dark:border-gray-700 min-h-[60px] relative z-10">
      <div className="flex items-center space-x-3 min-w-0 flex-1">
        <div className="flex items-center space-x-2 min-w-0">
          <FileText className="w-5 h-5 text-blue-600 dark:text-blue-400 flex-shrink-0" />
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-lg font-semibold text-gray-900 dark:text-gray-100 truncate">
              {displayTitle || (isCollaborationMode ? '协作文档' : '文档编辑器')}
            </h1>
            {isAISyncing && (
              <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 animate-pulse">
                <RefreshCw className="w-3 h-3 text-green-600 dark:text-green-400 animate-spin" />
                <span className="text-xs text-green-700 dark:text-green-300 font-medium">
                  AI 内容同步中
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center space-x-3 flex-shrink-0">
        {isCollaborationMode && allUsers.length > 0 && (
          <CollaborationUsers
            users={allUsers}
            usersWithPresence={connectedUsersWithPresence}
            currentUser={currentUser}
            connectionStatus={connectionStatus}
          />
        )}

        {editor && (
          <DocumentActions
            editor={editor}
            documentId={documentId}
            documentTitle={displayTitle}
            doc={doc}
            connectedUsers={connectedUsers}
            currentUser={currentUser}
          />
        )}

        <button
          onClick={togglePanel}
          className={cn(
            'flex items-center justify-center p-2 rounded-lg transition-all duration-200 border cursor-pointer',
            isChatOpen
              ? 'bg-blue-50 text-blue-600 border-blue-200 hover:bg-blue-100 dark:bg-blue-900/20 dark:text-blue-400 dark:border-blue-800 dark:hover:bg-blue-900/30'
              : 'text-gray-700 border-gray-200 hover:bg-gray-100 dark:text-gray-300 dark:border-gray-700 dark:hover:bg-gray-800',
          )}
          aria-label={isChatOpen ? '关闭聊天面板' : '打开聊天面板'}
          title={isChatOpen ? '关闭聊天面板' : '打开聊天面板'}
        >
          <MessageSquare className="w-4 h-4" />
        </button>

        <GithubLink />
      </div>
    </div>
  );
}
