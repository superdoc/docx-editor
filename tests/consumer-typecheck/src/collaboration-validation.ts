import type { Doc } from 'yjs';
import {
  classifyUpdate,
  isComment,
  isEdit,
  isSuggestion,
  type CollaborationUpdateDecision,
  type CollaborationUpdateInput,
} from 'superdoc/collaboration-validation';

declare const accepted: Doc;
declare const update: Uint8Array;

const input = { accepted, update, roomName: 'sd2/v2.1/example', encoding: 'yjs-v1' } satisfies CollaborationUpdateInput;
const result: CollaborationUpdateDecision = classifyUpdate(input);

input satisfies Parameters<typeof classifyUpdate>[0];
isComment(input) satisfies boolean;
isSuggestion(input) satisfies boolean;
isEdit(input) satisfies boolean;

if (result.kind === 'comment') result.reason satisfies 'anchored-comment-created';
if (result.kind === 'suggestion')
  result.reason satisfies
    | 'tracked-text-inserted'
    | 'tracked-text-deleted'
    | 'tracked-text-replaced'
    | 'tracked-paragraph-split'
    | 'tracked-paragraph-joined'
    | 'tracked-paragraphs-inserted'
    | 'tracked-run-format-changed'
    | 'tracked-paragraph-format-changed'
    | 'tracked-image-deleted'
    | 'tracked-field-inserted'
    | 'tracked-section-format-changed'
    | 'tracked-table-row-inserted'
    | 'tracked-image-inserted'
    | 'tracked-footnote-inserted'
    | 'tracked-page-break-inserted'
    | 'tracked-list-converted'
    | 'tracked-hyperlink-inserted';
if (result.kind === 'edit') result.reason satisfies 'mixed-operations' | 'direct-text-inserted';
if (result.kind === 'attribution') result.reason satisfies 'story-attribution-refreshed' | 'revision-claims-retired';
if (result.kind === 'noop') result.reason satisfies 'no-new-effects';
