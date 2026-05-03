import { useMemo } from 'react';
import { Wifi, WifiOff, WifiIcon, Loader2 } from 'lucide-react';

import { UserAvatar } from './user-avatar';
import type { CollaborationUsersProps, ConnectionStatus } from '../types';

import { cn } from '@/utils';

const MAX_VISIBLE_USERS = 5;

const CONNECTION_STATUS_CONFIG: Record<ConnectionStatus, { icon: React.ReactNode; label: string; color: string; bgColor: string }> = {
  connected: {
    icon: <Wifi className="w-3 h-3" />,
    label: '已连接',
    color: 'text-green-600 dark:text-green-400',
    bgColor: 'bg-green-50/80 dark:bg-green-950/30 border-green-200/50 dark:border-green-800/50',
  },
  connecting: {
    icon: <Loader2 className="w-3 h-3 animate-spin" />,
    label: '连接中',
    color: 'text-blue-600 dark:text-blue-400',
    bgColor: 'bg-blue-50/80 dark:bg-blue-950/30 border-blue-200/50 dark:border-blue-800/50',
  },
  reconnecting: {
    icon: <WifiIcon className="w-3 h-3 animate-pulse" />,
    label: '重连中',
    color: 'text-amber-600 dark:text-amber-400',
    bgColor: 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200/50 dark:border-amber-800/50',
  },
  disconnected: {
    icon: <WifiOff className="w-3 h-3" />,
    label: '已断开',
    color: 'text-red-600 dark:text-red-400',
    bgColor: 'bg-red-50/80 dark:bg-red-950/30 border-red-200/50 dark:border-red-800/50',
  },
};

export function CollaborationUsers({
  users,
  usersWithPresence = [],
  currentUser,
  connectionStatus = 'connected',
}: CollaborationUsersProps) {
  const displayUsers = useMemo(() => {
    if (usersWithPresence.length > 0) {
      return usersWithPresence;
    }

    return users.map((user) => ({
      ...user,
      isTyping: false,
      lastActiveAt: 0,
      cursorPosition: null,
      editingBlockId: null,
      editingBlockType: null,
    }));
  }, [users, usersWithPresence]);

  const typingUsers = useMemo(
    () => displayUsers.filter((u) => u.isTyping),
    [displayUsers],
  );

  const connectionConfig = CONNECTION_STATUS_CONFIG[connectionStatus];

  if (displayUsers.length === 0 && connectionStatus === 'connected') {
    return (
      <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900/50">
        <div className={cn('flex items-center gap-1 text-xs', connectionConfig.color)}>
          {connectionConfig.icon}
          <span>{connectionConfig.label}</span>
        </div>
        <div className="h-4 w-px bg-gray-200 dark:bg-gray-700" />
        <span className="text-xs text-gray-400">暂无其他协作者</span>
      </div>
    );
  }

  const visibleUsers = displayUsers.slice(0, MAX_VISIBLE_USERS);
  const remainingCount = displayUsers.length - MAX_VISIBLE_USERS;

  return (
    <>
      <div
        className={cn(
          'flex items-center gap-3 px-3 py-1.5 rounded-lg border transition-all duration-300',
          connectionConfig.bgColor,
        )}
      >
        <div className="flex items-center gap-2">
          <div className="flex items-center -space-x-1">
            {visibleUsers.map((user, index) => (
              <UserAvatar
                key={user.id}
                user={user}
                currentUser={currentUser}
                index={index}
                total={displayUsers.length}
                isTyping={'isTyping' in user ? user.isTyping : false}
                editingBlockType={'editingBlockType' in user ? user.editingBlockType : null}
              />
            ))}

            {remainingCount > 0 && (
              <div className="w-8 h-8 bg-gradient-to-br from-gray-100 to-gray-200 dark:from-gray-700 dark:to-gray-800 border-2 border-white dark:border-gray-600 rounded-full flex items-center justify-center text-xs font-semibold text-gray-600 dark:text-gray-300 shadow-sm ml-1 hover:scale-105 transition-transform duration-200 cursor-default">
                +{remainingCount}
              </div>
            )}
          </div>

          <div className="flex flex-col items-start">
            <div className={cn('flex items-center gap-1.5 text-xs font-medium', connectionConfig.color)}>
              {connectionConfig.icon}
              <span>{connectionConfig.label}</span>
            </div>

            <div className="text-xs font-medium text-green-700 dark:text-green-300 tabular-nums">
              <span className="hidden sm:inline">
                {displayUsers.length}位用户在线
                {typingUsers.length > 0 && (
                  <span className="ml-2 text-green-500 dark:text-green-400">
                    {typingUsers.length > 1 ? `${typingUsers.length}人正在输入` : `${typingUsers[0].name}正在输入`}
                  </span>
                )}
              </span>
              <span className="sm:hidden">
                {displayUsers.length}人
                {typingUsers.length > 0 && (
                  <span className="ml-1 text-green-500 dark:text-green-400">
                    · {typingUsers.length}人输入中
                  </span>
                )}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="h-6 w-px bg-gray-200 dark:bg-gray-700" />
    </>
  );
}
