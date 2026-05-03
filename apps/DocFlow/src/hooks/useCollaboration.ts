import { useState, useEffect, useRef, useCallback } from 'react';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { IndexeddbPersistence } from 'y-indexeddb';
import { toast } from 'sonner';

import type {
  CollaborationUser,
  ConnectionStatus,
  CollaborationUserWithPresence,
} from './useDocumentPermission';

import { DocumentPermissionData } from '@/services/document/type';
import { getAuthToken, getCursorColorByUserId } from '@/utils';

export interface UseCollaborationResult {
  provider: HocuspocusProvider | null;
  connectedUsers: CollaborationUser[];
  connectedUsersWithPresence: CollaborationUserWithPresence[];
  isCollaborationBootstrapReady: boolean;
  isIndexedDBReady: boolean;
  isServerSynced: boolean;
  serverReadOnly: boolean | null;
  connectionStatus: ConnectionStatus;
  lastConnectionChangeAt: number;
  isAISyncing: boolean;
  lastAISyncAt: number;
}

const PRESENCE_TIMEOUT = 10000;

function getUserPresenceFromAwarenessState(
  state: Record<string, unknown>,
  baseUser: CollaborationUser,
): CollaborationUserWithPresence {
  const now = Date.now();
  const lastActiveAt = (state.lastActiveAt as number) || now;
  const cursorPosition = (state.cursorPosition as { from: number; to: number } | null) || null;
  const editingBlockId = (state.editingBlockId as string | null) || null;
  const editingBlockType = (state.editingBlockType as string | null) || null;

  const timeSinceLastActive = now - lastActiveAt;
  const isTyping = timeSinceLastActive < 2000 && cursorPosition !== null;

  return {
    ...baseUser,
    isTyping,
    lastActiveAt,
    cursorPosition,
    editingBlockId,
    editingBlockType,
  };
}

export function useCollaboration(
  documentId: string,
  doc: Y.Doc | null,
  permissionData: DocumentPermissionData | null,
  currentUser: CollaborationUser | null,
): UseCollaborationResult {
  const [provider, setProvider] = useState<HocuspocusProvider | null>(null);
  const [connectedUsers, setConnectedUsers] = useState<CollaborationUser[]>([]);
  const [connectedUsersWithPresence, setConnectedUsersWithPresence] = useState<
    CollaborationUserWithPresence[]
  >([]);
  const [isIndexedDBReady, setIsIndexedDBReady] = useState(false);
  const [isServerSynced, setIsServerSynced] = useState(false);
  const [serverReadOnly, setServerReadOnly] = useState<boolean | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [lastConnectionChangeAt, setLastConnectionChangeAt] = useState<number>(Date.now());
  const [isAISyncing, setIsAISyncing] = useState(false);
  const [lastAISyncAt, setLastAISyncAt] = useState<number>(0);

  const hasShownConnectedToast = useRef(false);
  const reconnectAttempts = useRef(0);

  const updateConnectionStatus = useCallback(
    (newStatus: ConnectionStatus) => {
      const now = Date.now();
      setConnectionStatus((prevStatus) => {
        if (prevStatus === newStatus) return prevStatus;

        setLastConnectionChangeAt(now);

        switch (newStatus) {
          case 'connected':
            if (prevStatus === 'disconnected' || prevStatus === 'reconnecting') {
              toast.success('协作连接已恢复', {
                description: '所有更改将自动同步',
                duration: 3000,
              });
            } else if (!hasShownConnectedToast.current) {
              hasShownConnectedToast.current = true;
            }
            reconnectAttempts.current = 0;
            break;
          case 'disconnected':
            toast.warning('协作连接已断开', {
              description: '更改将暂存本地，网络恢复后自动同步',
              duration: 5000,
            });
            break;
          case 'reconnecting':
            reconnectAttempts.current += 1;
            toast.loading(`正在重连协作服务... (尝试 ${reconnectAttempts.current})`, {
              id: 'collaboration-reconnecting',
              duration: Infinity,
            });
            break;
          case 'connecting':
            break;
        }

        if (newStatus !== 'reconnecting') {
          toast.dismiss('collaboration-reconnecting');
        }

        return newStatus;
      });
    },
    [],
  );

  const setLocalPresence = useCallback(
    (presenceData: {
      cursorPosition?: { from: number; to: number } | null;
      editingBlockId?: string | null;
      editingBlockType?: string | null;
    }) => {
      if (!provider?.awareness) return;

      const now = Date.now();
      const currentState = provider.awareness.getLocalState() || {};

      const newState = {
        ...currentState,
        lastActiveAt: now,
        ...presenceData,
      };

      provider.awareness.setLocalState(newState);
    },
    [provider],
  );

  useEffect(() => {
    if (!documentId || !doc || typeof window === 'undefined' || !permissionData) return;

    setIsIndexedDBReady(false);
    setIsServerSynced(false);

    const persistence = new IndexeddbPersistence(`tiptap-collaborative-${documentId}`, doc);

    persistence.on('synced', () => setIsIndexedDBReady(true));

    return () => {
      persistence.destroy();
    };
  }, [documentId, doc, permissionData]);

  useEffect(() => {
    if (!documentId || !doc || !permissionData || !isIndexedDBReady) return;

    const websocketUrl = process.env.NEXT_PUBLIC_WEBSOCKET_URL;

    if (!websocketUrl) {
      setProvider(null);
      setIsServerSynced(true);
      updateConnectionStatus('connected');

      return () => setIsServerSynced(false);
    }

    setIsServerSynced(false);
    setServerReadOnly(null);
    updateConnectionStatus('connecting');
    hasShownConnectedToast.current = false;

    const hocuspocusProvider = new HocuspocusProvider({
      url: websocketUrl,
      name: documentId,
      document: doc,
      token: getAuthToken(),
      onSynced: ({ state }) => {
        if (state) {
          setIsServerSynced(true);
          updateConnectionStatus('connected');
        }
      },
      onAuthenticationFailed: () => {
        setIsServerSynced(true);
        updateConnectionStatus('disconnected');
        toast.error('协作服务认证失败，已使用本地缓存打开；刷新或重新登录后再试同步');
      },
      onStateless: ({ payload }: { payload: string }) => {
        try {
          const msg = JSON.parse(payload) as { type: string; readOnly: boolean };

          if (msg.type === 'server:permission') {
            setServerReadOnly(!!msg.readOnly);
          }
        } catch {
          // ignore unrecognised stateless messages
        }
      },
      onConnect: () => {
        updateConnectionStatus('connecting');
      },
      onDisconnect: ({ event }: { event: CloseEvent }) => {
        const wasClean = event?.code === 1000;
        if (wasClean) {
          updateConnectionStatus('disconnected');
        } else {
          updateConnectionStatus('reconnecting');
        }
      },
      onClose: () => {
        updateConnectionStatus('disconnected');
      },
    });

    setProvider(hocuspocusProvider);

    return () => {
      hocuspocusProvider.destroy();
      setProvider(null);
      setIsServerSynced(false);
      setServerReadOnly(null);
      updateConnectionStatus('disconnected');
    };
  }, [documentId, doc, permissionData, isIndexedDBReady, updateConnectionStatus]);

  useEffect(() => {
    if (provider?.awareness && currentUser) {
      provider.awareness.setLocalStateField('user', currentUser);
      provider.awareness.setLocalStateField('lastActiveAt', Date.now());
    }
  }, [provider, currentUser]);

  useEffect(() => {
    if (!provider?.awareness) return;

    const sync = () => {
      const users: CollaborationUser[] = [];
      const usersWithPresence: CollaborationUserWithPresence[] = [];

      provider.awareness!.getStates().forEach((state, clientId) => {
        if (!state?.user) return;

        const userId = state.user.id || clientId.toString();

        if (currentUser && userId !== currentUser.id) {
          const baseUser: CollaborationUser = {
            id: userId,
            name: state.user.name,
            color: getCursorColorByUserId(userId),
            avatar: state.user.avatar,
          };

          users.push(baseUser);
          usersWithPresence.push(getUserPresenceFromAwarenessState(state, baseUser));
        }
      });

      setConnectedUsers(users);
      setConnectedUsersWithPresence(usersWithPresence);
    };

    provider.awareness.on('update', sync);

    return () => provider.awareness?.off('update', sync);
  }, [provider, currentUser]);

  useEffect(() => {
    if (!doc) return;

    const checkAISync = () => {
      const hasAISuggestions = doc.share.has('content') && doc.getText('content').toString().includes('agentSuggestion');

      if (hasAISuggestions) {
        setIsAISyncing(true);
        setLastAISyncAt(Date.now());

        setTimeout(() => {
          setIsAISyncing(false);
        }, 500);
      }
    };

    doc.on('update', checkAISync);

    return () => doc.off('update', checkAISync);
  }, [doc]);

  return {
    provider,
    connectedUsers,
    connectedUsersWithPresence,
    isCollaborationBootstrapReady: isIndexedDBReady && isServerSynced,
    isIndexedDBReady,
    isServerSynced,
    serverReadOnly,
    connectionStatus,
    lastConnectionChangeAt,
    isAISyncing,
    lastAISyncAt,
  };
}

export { setLocalPresence };
