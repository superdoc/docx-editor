import type * as Y from 'yjs';
import type { CommentEvent } from '@superdoc/common';
import type { Modules, User } from '../types/index.js';

import { addYComment, updateYComment, deleteYComment, type CollaborationCommentEvent } from './collaboration-comments';

type CommentsSyncHost = {
  isCollaborative?: boolean;
  ydoc?: Y.Doc;
  config?: { modules?: Modules; user?: User };
};

type CommentsSyncEvent = CollaborationCommentEvent & { type: CommentEvent };

export const syncCommentsToClients = (superdoc: CommentsSyncHost, event: CommentsSyncEvent): void => {
  if (!superdoc.isCollaborative) return;
  const config = superdoc.config;
  if (!config) throw new TypeError('syncCommentsToClients requires superdoc.config');
  if (!config.modules) throw new TypeError('syncCommentsToClients requires superdoc.config.modules');
  if (!config.modules.comments) return;

  const ydoc = superdoc.ydoc;
  if (!ydoc) throw new TypeError('syncCommentsToClients requires superdoc.ydoc');
  const yArray = ydoc.getArray<unknown>('comments');
  const user = config.user;

  switch (event.type) {
    case 'add':
      addYComment(yArray, ydoc, event, user);
      break;
    case 'update':
      updateYComment(yArray, ydoc, event, user);
      break;
    case 'resolved':
      updateYComment(yArray, ydoc, event, user);
      break;
    case 'deleted':
      deleteYComment(yArray, ydoc, event, user);
      break;
  }
};
