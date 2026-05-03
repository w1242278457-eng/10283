import type { Editor } from '@tiptap/react';
import type * as Y from 'yjs';
import type { ConnectionStatus } from '@/hooks/useDocumentPermission';

export interface CollaborationUser {
  id: string;
  name: string;
  color: string;
  avatar: string;
}

export interface CollaborationUserWithPresence extends CollaborationUser {
  isTyping: boolean;
  lastActiveAt: number;
  cursorPosition: { from: number; to: number } | null;
  editingBlockId: string | null;
  editingBlockType: string | null;
}

export type ExportAction = 'copy' | 'pdf' | 'docx' | 'blog';

export interface DocumentHeaderProps {
  provider?: unknown;
  connectedUsers?: CollaborationUser[];
  connectedUsersWithPresence?: CollaborationUserWithPresence[];
  currentUser?: CollaborationUser | null;
  documentId?: string;
  documentName?: string;
  documentTitle?: string;
  doc?: Y.Doc;
  connectionStatus?: ConnectionStatus;
  isAISyncing?: boolean;
}

export interface DocumentActionsProps {
  editor: Editor;
  documentId?: string;
  documentTitle: string;
  doc?: Y.Doc;
  connectedUsers?: CollaborationUser[];
  currentUser?: CollaborationUser | null;
}

export interface CollaborationUsersProps {
  users: CollaborationUser[];
  usersWithPresence?: CollaborationUserWithPresence[];
  currentUser?: CollaborationUser | null;
  connectionStatus?: ConnectionStatus;
}

export interface UserAvatarProps {
  user: CollaborationUser;
  currentUser?: CollaborationUser | null;
  index: number;
  total: number;
  isTyping?: boolean;
  editingBlockType?: string | null;
}
