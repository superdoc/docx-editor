import type { Doc as YDoc } from 'yjs';
import {
  classifyUpdate as validateUpdate,
  isComment as validateComment,
  isSuggestion as validateSuggestion,
  isEdit as validateEdit,
} from '@superdoc/docx-engine/document-runtime';

export interface CollaborationSuggestionHistoryEvidence {
  readonly subject: string;
  readonly clientId: number;
  readonly sessionId: string;
  readonly blockId: string;
  readonly targetId: string;
  readonly reviewId?: string;
  readonly action: 'create' | 'extend' | 'redo';
  readonly storyClock: number;
  readonly precedingActor?: { readonly clientId: number; readonly clock: number; readonly type: 'code' | 'human' };
  readonly stampClock: number;
}

export interface CollaborationUndoEvidence {
  readonly subject: string;
  readonly clientId: number;
  readonly reviewId: string;
  readonly author: { readonly name: string; readonly email: string | null; readonly createdAt: string };
  readonly start: number;
  readonly text: string;
  readonly remainingText: string;
  readonly textRuns: readonly { readonly clock: number; readonly length: number }[];
  readonly carrierClocks: readonly number[];
  readonly carrierCacheOffsets?: { readonly start: number; readonly end: number };
  readonly atomPositions: readonly (readonly number[])[];
  readonly actorType: 'code' | 'human';
  readonly priorDeclaredAt: string;
  readonly sharedMapClocks?: {
    readonly sourceTextCuts: number | null;
    readonly exportEdited: number | null;
    readonly storyActor: number | null;
  };
  readonly automaticClaimKey?: string;
}

export interface CollaborationReviewAdmission {
  /** Authenticated socket subject, never copied from update author metadata. */
  readonly subject: string;
  /** Client ID already bound to this socket's authenticated subject. */
  readonly clientId: number;
  /**
   * Read the authority's immutable creation owner in this same room and commit scope.
   * A paragraph id is unique only within its own story, so a host must key ownership by
   * (story, blockId, id). `story` is absent for the main story and names the header, footer or
   * note story that holds `blockId` otherwise.
   */
  readonly suggestionOwner: (target: {
    readonly story?: { readonly id: string; readonly partUri: string };
    readonly blockId: string;
    readonly id: string;
  }) => string | undefined;
  readonly commentOwner?: (target: { readonly id: string }) => string | undefined;
  readonly undoneSuggestion?: (target: {
    readonly blockId: string;
    readonly id: string;
  }) => CollaborationUndoEvidence | undefined;
  readonly suggestionHistory?: (target: {
    readonly blockId: string;
    readonly id: string;
  }) => CollaborationSuggestionHistoryEvidence | undefined;
  readonly canDecideSuggestions?: boolean;
  readonly allowClaimRotation?: boolean;
  /** Session bound to this authenticated socket by a host that permits unsigned continuation after history. */
  readonly unsignedContinuationSessionId?: string;
  /** Trusted authority capability for Editor thread status decisions. */
  readonly canResolveComments?: boolean;
  /**
   * Author name and email verified for `subject` from the host's own user record. A tracked revision, new
   * comment, or reply must match each nonempty verified field in both its stored author and the client's
   * attribution binding. Empty strings act as omitted fields. New root-comment verification also requires
   * `includeOperations: true`. Without verification, only client consistency is checked; a missing declared
   * name permits the editor's built-in session defaults, and email must match or be absent on both sides.
   */
  readonly author?: { readonly name?: string; readonly email?: string };
}

export interface CollaborationUpdateInput {
  readonly accepted: YDoc;
  readonly update: Uint8Array;
  readonly roomName: string;
  readonly encoding?: 'yjs-v1';
  readonly includeOperations?: boolean;
  readonly reviewAdmission?: CollaborationReviewAdmission;
}

interface CollaborationOperationActor {
  readonly clientId: number;
  readonly id: string | null;
  readonly sessionId: string | null;
  readonly declaredAt: string | null;
  /** Opaque declaration. Only the host can verify the claim against its connection. */
  readonly claim: string | null;
}

interface CommentResolver {
  readonly time: number;
  readonly id: string | null;
  readonly name: string | null;
  readonly email: string | null;
}

export type CollaborationOperation = {
  readonly historyEvidence?: CollaborationSuggestionHistoryEvidence;
  /** The header, footer or note story that holds `blockId`. Absent means the main story. Key ownership by (story, blockId, id). */
  readonly story?: { readonly id: string; readonly partUri: string };
  readonly blockId: string;
  readonly actor: CollaborationOperationActor;
} & (
  | { readonly kind: 'edit'; readonly action: 'insert-text'; readonly target: null }
  | {
      readonly kind: 'comment' | 'suggestion';
      readonly action: 'create';
      readonly target: { readonly id: string; readonly reviewId?: string; readonly previousOwner: null };
      readonly author: {
        readonly name: string;
        readonly email: string | null;
        readonly createdAt: string;
      };
    }
  | {
      readonly kind: 'suggestion';
      readonly action: 'extend';
      readonly target: {
        readonly id: string;
        readonly reviewId?: string;
        readonly previousOwner: CollaborationOperationActor;
      };
      readonly author: { readonly name: string; readonly email: string | null; readonly createdAt: string };
    }
  | {
      readonly kind: 'suggestion';
      readonly action: 'withdraw';
      readonly target: { readonly id: string; readonly reviewId: string; readonly ownerId: string };
      readonly author: { readonly name: string; readonly email: string | null; readonly createdAt: string };
    }
  | {
      readonly kind: 'suggestion';
      readonly action: 'redo';
      readonly target: { readonly id: string; readonly reviewId: string; readonly ownerId: string };
      readonly author: { readonly name: string; readonly email: string | null; readonly createdAt: string };
    }
  | {
      readonly kind: 'suggestion';
      readonly action: 'undo';
      readonly target: { readonly id: string; readonly reviewId: string; readonly ownerId: string };
      readonly author: { readonly name: string; readonly email: string | null; readonly createdAt: string };
      readonly inverse?: CollaborationUndoEvidence;
    }
  | {
      readonly kind: 'comment';
      readonly action: 'edit' | 'reply' | 'resolve' | 'reopen';
      readonly statusChange?: {
        readonly previous: 'open' | 'resolved';
        readonly proposed: 'open' | 'resolved';
        readonly previousResolver: CommentResolver | null;
        readonly proposedResolver: CommentResolver | null;
      };
      readonly target: { readonly id: string; readonly threadId: string; readonly ownerId: string };
      readonly author: { readonly name: string; readonly email: string | null; readonly createdAt: string };
      readonly identity: {
        readonly previous: { readonly name: string; readonly email: string | null; readonly createdAt: string };
        readonly proposed: { readonly name: string; readonly email: string | null; readonly createdAt: string };
      };
    }
  | {
      readonly kind: 'comment';
      readonly action: 'delete';
      readonly target: { readonly id: string; readonly threadId: string; readonly ownerId: string };
      readonly author: { readonly name: string; readonly email: string | null; readonly createdAt: string };
      readonly identity: {
        readonly previous: { readonly name: string; readonly email: string | null; readonly createdAt: string };
        readonly proposed: null;
      };
    }
  | {
      readonly kind: 'suggestion';
      readonly action: 'accept' | 'reject';
      /**
       * `ownerId` is the host's recorded creation owner. It is `null` for a revision the imported
       * document brought in (`baseline: true`), which has no owner: admit it only when your owner
       * record for the target is also absent.
       */
      readonly target: { readonly id: string; readonly reviewId: string; readonly ownerId: string | null };
      readonly baseline?: true;
      readonly author: { readonly name: string; readonly email: string | null; readonly createdAt: string };
      readonly identity: {
        readonly previous: { readonly name: string; readonly email: string | null; readonly createdAt: string };
        readonly proposed: null;
      };
      readonly decidedAt: string;
    }
);

export type CollaborationUpdateDecision = (
  | { kind: 'comment'; reason: 'anchored-comment-created' }
  | {
      kind: 'suggestion';
      reason:
        | 'tracked-text-inserted'
        | 'tracked-text-deleted'
        | 'tracked-text-replaced'
        | 'tracked-paragraph-split'
        | 'tracked-paragraph-joined'
        | 'tracked-run-format-changed'
        | 'tracked-paragraph-format-changed'
        | 'tracked-image-deleted'
        | 'tracked-field-inserted'
        | 'tracked-section-format-changed'
        | 'tracked-table-row-inserted'
        | 'tracked-image-inserted'
        | 'tracked-footnote-inserted'
        | 'tracked-paragraphs-inserted'
        | 'tracked-page-break-inserted'
        | 'tracked-list-converted'
        | 'tracked-hyperlink-inserted';
    }
  | {
      kind: 'review';
      reason:
        | 'own-suggestion-withdrawn'
        | 'own-suggestion-undone'
        | 'own-suggestion-redone'
        | 'own-comment-edited'
        | 'own-comment-deleted'
        | 'comment-replied'
        | 'comment-resolved'
        | 'comment-reopened'
        | 'suggestion-accepted'
        | 'suggestion-rejected';
    }
  | {
      kind: 'identity';
      reason: 'client-claim-rotated';
      binding: {
        readonly actor: CollaborationOperationActor;
        readonly previousDeclaredAt: string;
        readonly hadPreviousClaim: boolean;
      };
    }
  | { kind: 'edit'; reason: 'direct-text-inserted' | 'mixed-operations' }
  | { kind: 'attribution'; reason: 'story-attribution-refreshed' | 'revision-claims-retired' }
  | { kind: 'noop'; reason: 'no-new-effects' }
  | { kind: 'invalid'; reason: 'malformed-update' | 'malformed-structure' }
  | {
      kind: 'unverifiable';
      reason:
        | 'baseline-has-pending'
        | 'pending-structs'
        | 'pending-deletions'
        | 'overlapping-structs'
        | 'unsupported-baseline'
        | 'room-mismatch';
    }
  | {
      kind: 'unsupported';
      reason: 'unknown-schema' | 'unsupported-encoding' | 'unknown-root' | 'room-initialization' | 'unexpected-effect';
    }
) & {
  /** Present for recognized mutations when includeOperations is requested. */
  readonly operations?: readonly CollaborationOperation[];
};

export const classifyUpdate: (input: CollaborationUpdateInput) => CollaborationUpdateDecision = validateUpdate;
export const isComment: (input: CollaborationUpdateInput) => boolean = validateComment;
export const isSuggestion: (input: CollaborationUpdateInput) => boolean = validateSuggestion;
export const isEdit: (input: CollaborationUpdateInput) => boolean = validateEdit;
