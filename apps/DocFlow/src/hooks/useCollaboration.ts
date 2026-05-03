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
  setLocalPresence: (presenceData: {
    cursorPosition?: { from: number; to: number } | null;
    editingBlockId?: string | null;
    editingBlockType?: string | null;
  }) => void;
  broadcastAIAction: (action: 'start' | 'sync' | 'end', suggestionId?: string) => void;
}

const TYPING_TIMEOUT = 2000;
const PRESENCE_REFRESH_INTERVAL = 500;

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
  const isTyping = timeSinceLastActive < TYPING_TIMEOUT && cursorPosition !== null;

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
  const presenceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const connectionStateRef = useRef<ConnectionStatus>('connecting');
  const lastSyncedRef = useRef(false);
  const aiSyncOriginRef = useRef<'local' | 'remote' | null>(null);
  const providerRef = useRef<HocuspocusProvider | null>(null);
  const localAISyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((type: 'success' | 'warning' | 'loading' | 'error', message: string, options?: { description?: string; id?: string; duration?: number }) => {
    const { description, id, duration = 5000 } = options || {};

    switch (type) {
      case 'success':
        toast.success(message, { description, duration, id });
        break;
      case 'warning':
        toast.warning(message, { description, duration, id });
        break;
      case 'error':
        toast.error(message, { description, duration, id });
        break;
      case 'loading':
        toast.loading(message, { id, duration: Infinity });
        break;
    }
  }, []);

  const updateConnectionStatus = useCallback(
    (newStatus: ConnectionStatus) => {
      const now = Date.now();

      if (connectionStateRef.current === newStatus) {
        return;
      }

      const prevStatus = connectionStateRef.current;
      connectionStateRef.current = newStatus;

      setConnectionStatus(newStatus);
      setLastConnectionChangeAt(now);

      switch (newStatus) {
        case 'connected':
          lastSyncedRef.current = true;
          if (prevStatus === 'disconnected' || prevStatus === 'reconnecting') {
            toast.dismiss('collaboration-reconnecting');
            showToast('success', '协作连接已恢复', {
              description: '所有更改将自动同步',
              duration: 3000,
            });
          } else if (!hasShownConnectedToast.current) {
            hasShownConnectedToast.current = true;
          }
          reconnectAttempts.current = 0;
          break;

        case 'disconnected':
          lastSyncedRef.current = false;
          if (prevStatus !== 'connecting') {
            toast.dismiss('collaboration-reconnecting');
            showToast('warning', '协作连接已断开', {
              description: '更改将暂存本地，网络恢复后自动同步',
              duration: 5000,
            });
          }
          break;

        case 'reconnecting':
          reconnectAttempts.current += 1;
          showToast('loading', `正在重连协作服务... (尝试 ${reconnectAttempts.current})`, {
            id: 'collaboration-reconnecting',
          });
          break;

        case 'connecting':
          break;
      }
    },
    [showToast],
  );

  const setLocalPresence = useCallback(
    (presenceData: {
      cursorPosition?: { from: number; to: number } | null;
      editingBlockId?: string | null;
      editingBlockType?: string | null;
    }) => {
      const p = providerRef.current;
      if (!p?.awareness) return;

      const now = Date.now();
      const currentState = p.awareness.getLocalState() || {};

      const newState = {
        ...currentState,
        lastActiveAt: now,
        ...presenceData,
      };

      p.awareness.setLocalState(newState);
    },
    [],
  );

  const broadcastAIAction = useCallback(
    (action: 'start' | 'sync' | 'end', suggestionId?: string) => {
      const p = providerRef.current;
      if (!p?.awareness) return;

      const currentState = p.awareness.getLocalState() || {};

      if (action === 'start') {
        aiSyncOriginRef.current = 'local';
        setIsAISyncing(true);
        setLastAISyncAt(Date.now());
        p.awareness.setLocalState({
          ...currentState,
          aiAction: {
            type: 'generating',
            suggestionId,
            timestamp: Date.now(),
          },
        });
      } else if (action === 'sync') {
        aiSyncOriginRef.current = 'local';
        setIsAISyncing(true);
        setLastAISyncAt(Date.now());
        p.awareness.setLocalState({
          ...currentState,
          aiAction: {
            type: 'syncing',
            suggestionId,
            timestamp: Date.now(),
          },
        });

        if (localAISyncTimerRef.current) {
          clearTimeout(localAISyncTimerRef.current);
        }
        localAISyncTimerRef.current = setTimeout(() => {
          aiSyncOriginRef.current = null;
          setIsAISyncing(false);
          const { aiAction, ...restState } = p.awareness.getLocalState() || {};
          p.awareness.setLocalState(restState);
        }, 2000);
      } else {
        aiSyncOriginRef.current = null;
        setIsAISyncing(false);
        const { aiAction, ...restState } = currentState;
        p.awareness.setLocalState(restState);

        if (localAISyncTimerRef.current) {
          clearTimeout(localAISyncTimerRef.current);
          localAISyncTimerRef.current = null;
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (!documentId || !doc || typeof window === 'undefined' || !permissionData) return;

    setIsIndexedDBReady(false);
    setIsServerSynced(false);
    lastSyncedRef.current = false;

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
      providerRef.current = null;
      setIsServerSynced(true);
      updateConnectionStatus('connected');
      return () => setIsServerSynced(false);
    }

    setIsServerSynced(false);
    setServerReadOnly(null);
    updateConnectionStatus('connecting');
    hasShownConnectedToast.current = false;
    reconnectAttempts.current = 0;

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
        showToast('error', '协作服务认证失败，已使用本地缓存打开；刷新或重新登录后再试同步');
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
        if (connectionStateRef.current === 'disconnected') {
          updateConnectionStatus('connecting');
        }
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
    providerRef.current = hocuspocusProvider;

    return () => {
      hocuspocusProvider.destroy();
      setProvider(null);
      providerRef.current = null;
      setIsServerSynced(false);
      setServerReadOnly(null);
      updateConnectionStatus('disconnected');
    };
  }, [documentId, doc, permissionData, isIndexedDBReady, updateConnectionStatus, showToast]);

  useEffect(() => {
    const p = providerRef.current;
    if (p?.awareness && currentUser) {
      p.awareness.setLocalStateField('user', currentUser);
      p.awareness.setLocalStateField('lastActiveAt', Date.now());
    }
  }, [provider, currentUser]);

  useEffect(() => {
    const p = providerRef.current;
    if (!p?.awareness) return;

    const sync = () => {
      const users: CollaborationUser[] = [];
      const usersWithPresence: CollaborationUserWithPresence[] = [];

      p.awareness!.getStates().forEach((state, clientId) => {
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

    sync();
    p.awareness.on('update', sync);

    presenceTimerRef.current = setInterval(() => {
      sync();
    }, PRESENCE_REFRESH_INTERVAL);

    return () => {
      p.awareness?.off('update', sync);
      if (presenceTimerRef.current) {
        clearInterval(presenceTimerRef.current);
        presenceTimerRef.current = null;
      }
    };
  }, [provider, currentUser]);

  useEffect(() => {
    const p = providerRef.current;
    if (!p?.awareness) return;

    const checkRemoteAIAction = () => {
      let hasRemoteAIAction = false;

      p.awareness!.getStates().forEach((state, clientId) => {
        if (!state?.user) return;

        const userId = state.user.id || clientId.toString();
        if (currentUser && userId === currentUser.id) return;

        if (state.aiAction) {
          hasRemoteAIAction = true;
        }
      });

      if (hasRemoteAIAction && aiSyncOriginRef.current !== 'local') {
        aiSyncOriginRef.current = 'remote';
        setIsAISyncing(true);
        setLastAISyncAt(Date.now());
      } else if (!hasRemoteAIAction && aiSyncOriginRef.current === 'remote') {
        aiSyncOriginRef.current = null;
        setIsAISyncing(false);
      }
    };

    checkRemoteAIAction();
    p.awareness.on('update', checkRemoteAIAction);

    return () => {
      p.awareness?.off('update', checkRemoteAIAction);
    };
  }, [provider, currentUser]);

  useEffect(() => {
    if (!doc) return;

    const checkAISync = (event: { origin?: unknown }) => {
      const yText = doc.share.get('content') as Y.Text | undefined;
      if (!yText) return;

      const hasAISuggestions = yText.toString().includes('agentSuggestion');

      if (hasAISuggestions) {
        const isLocalOrigin = event.origin === undefined;

        if (isLocalOrigin) {
          if (localAISyncTimerRef.current) {
            clearTimeout(localAISyncTimerRef.current);
          }

          aiSyncOriginRef.current = 'local';
          setIsAISyncing(true);
          setLastAISyncAt(Date.now());

          const p = providerRef.current;
          if (p?.awareness) {
            const currentState = p.awareness.getLocalState() || {};
            p.awareness.setLocalState({
              ...currentState,
              aiAction: {
                type: 'syncing',
                timestamp: Date.now(),
              },
            });
          }

          localAISyncTimerRef.current = setTimeout(() => {
            aiSyncOriginRef.current = null;
            setIsAISyncing(false);
            const p = providerRef.current;
            if (p?.awareness) {
              const { aiAction, ...restState } = p.awareness.getLocalState() || {};
              p.awareness.setLocalState(restState);
            }
          }, 2000);
        } else {
          if (aiSyncOriginRef.current !== 'local') {
            aiSyncOriginRef.current = 'remote';
            setIsAISyncing(true);
            setLastAISyncAt(Date.now());
          }

          if (localAISyncTimerRef.current) {
            clearTimeout(localAISyncTimerRef.current);
            localAISyncTimerRef.current = null;
          }
        }
      }
    };

    doc.on('update', checkAISync);

    return () => {
      doc.off('update', checkAISync);
      if (localAISyncTimerRef.current) {
        clearTimeout(localAISyncTimerRef.current);
      }
    };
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
    setLocalPresence,
    broadcastAIAction,
  };
}

export type { UseCollaborationResult };
