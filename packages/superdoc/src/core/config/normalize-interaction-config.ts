import { isPlainObject } from '../../helpers/object-guards.js';
import type {
  CommentInteractionConfig,
  CommentInteractionLevel,
  Config,
  InteractionConfig,
  Modules,
  TouchInteractionConfig,
  TrackChangesInteractionConfig,
  WritingAssistanceConfig,
} from '../types/index.js';

type InteractionSource = Pick<Config, 'interaction' | 'modules'>;

type LegacyCommentsConfig = Exclude<Modules['comments'], false | undefined>;

type NormalizedInteractionConfig = {
  contentControls: { atomicLockedBlocks: boolean };
  comments: {
    level: CommentInteractionLevel;
    readOnly: boolean;
    allowResolve: boolean;
  };
  trackedChanges: { allowDecisions: boolean };
  touch: { gestures: boolean };
  writingAssistance: {
    enabled: boolean;
    autocorrect: boolean;
    autocapitalize: NonNullable<WritingAssistanceConfig['autocapitalize']>;
    spellcheck: boolean;
  };
};

const isAutocapitalize = (value: unknown): value is NonNullable<WritingAssistanceConfig['autocapitalize']> =>
  value === 'off' || value === 'sentences' || value === 'words' || value === 'characters';

const isCommentInteractionLevel = (value: unknown): value is CommentInteractionLevel =>
  value === 'read' || value === 'write' || value === 'resolve';

/**
 * Resolve the effective interaction policy.
 *
 * Canonical comment and tracked-change fields resolve independently.
 * Deprecated `readOnly` keeps its historical effect on both comment writes
 * and tracked-change decisions. Deprecated `allowResolve` affects only
 * resolve and reopen actions.
 */
export function normalizeInteractionConfig(config: InteractionSource = {}): NormalizedInteractionConfig {
  const interaction: InteractionConfig = isPlainObject(config.interaction) ? config.interaction : {};
  const interactionComments: CommentInteractionConfig = isPlainObject(interaction.comments) ? interaction.comments : {};
  const interactionTrackedChanges: TrackChangesInteractionConfig = isPlainObject(interaction.trackedChanges)
    ? interaction.trackedChanges
    : {};

  const legacyComments: LegacyCommentsConfig = isPlainObject(config.modules?.comments) ? config.modules.comments : {};

  const legacyReadOnly = (interactionComments.readOnly ?? legacyComments.readOnly ?? false) === true;
  const legacyAllowResolve = (interactionComments.allowResolve ?? legacyComments.allowResolve ?? true) !== false;
  const canonicalLevel = interactionComments.level;
  const hasCanonicalLevel = isCommentInteractionLevel(canonicalLevel);
  const level = hasCanonicalLevel ? canonicalLevel : legacyReadOnly ? 'read' : legacyAllowResolve ? 'resolve' : 'write';

  const interactionWritingAssistance: WritingAssistanceConfig = isPlainObject(interaction.writingAssistance)
    ? interaction.writingAssistance
    : {};
  const autocorrect = interactionWritingAssistance.autocorrect === true;
  const autocapitalize = isAutocapitalize(interactionWritingAssistance.autocapitalize)
    ? interactionWritingAssistance.autocapitalize
    : 'off';
  const spellcheck = interactionWritingAssistance.spellcheck === true;

  const canonicalAllowDecisions = interactionTrackedChanges.allowDecisions;
  const interactionTouch: TouchInteractionConfig = isPlainObject(interaction.touch) ? interaction.touch : {};
  const interactionContentControls = isPlainObject(interaction.contentControls) ? interaction.contentControls : {};

  return {
    contentControls: { atomicLockedBlocks: interactionContentControls.atomicLockedBlocks === true },
    comments: {
      level,
      readOnly: hasCanonicalLevel ? level === 'read' : legacyReadOnly,
      allowResolve: hasCanonicalLevel ? level === 'resolve' : legacyAllowResolve,
    },
    trackedChanges: {
      allowDecisions: typeof canonicalAllowDecisions === 'boolean' ? canonicalAllowDecisions : !legacyReadOnly,
    },
    touch: {
      gestures: interactionTouch.gestures === true,
    },
    writingAssistance: {
      enabled: autocorrect || autocapitalize !== 'off' || spellcheck,
      autocorrect,
      autocapitalize,
      spellcheck,
    },
  };
}
