import { isPlainObject } from './object-guards.js';
import { createV2MutationRejectionNotificationGate, type V2MutationRejectedEvent } from './v2-mutation-exception.js';

const NO_AUTHOR_SIGNAL = 'no-author-configured';

export const V2_AUTHOR_REQUIRED_CODE = 'author-required';

export const V2_AUTHOR_REQUIRED_MESSAGE =
  'This edit needs an author identity. Set `user.name` in your SuperDoc configuration and reopen the document to make tracked or revision-overlapping edits.';

function messageHasNoAuthorSignal(message: unknown): boolean {
  return typeof message === 'string' && message.includes(NO_AUTHOR_SIGNAL);
}

export function isV2AuthorRequiredRejection(event: unknown): event is V2MutationRejectedEvent {
  if (!isPlainObject(event) || event.type !== 'mutation:rejected') return false;
  if (event.failureSource === 'receipt') {
    const failure = event.failure;
    if (!isPlainObject(failure)) return false;
    return failure.code === 'PRECONDITION_FAILED' && messageHasNoAuthorSignal(failure.message);
  }
  if (event.failureSource === 'shell') {
    if (event.reason === V2_AUTHOR_REQUIRED_CODE) return true;
    return event.reason === 'PRECONDITION_FAILED' && messageHasNoAuthorSignal(event.message);
  }
  return false;
}

export function createV2AuthorRequiredNotificationGate() {
  return createV2MutationRejectionNotificationGate(isV2AuthorRequiredRejection);
}
