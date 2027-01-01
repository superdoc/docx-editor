import { createSuperDocUI, BUILT_IN_COMMAND_IDS } from 'superdoc/ui';
import type { CommandState, SuperDocUIReason } from 'superdoc/ui';

type IsAny<T> = 0 extends 1 & T ? true : false;
type AssertNotAny<T> = IsAny<T> extends true ? never : true;

const _real_SuperDocUIReason: AssertNotAny<SuperDocUIReason> = true;
void _real_SuperDocUIReason;

const _reason: SuperDocUIReason | (string & {}) | undefined = undefined as CommandState['reason'];
void _reason;

const _unsupported: SuperDocUIReason = 'command-unsupported';
const _readonly: SuperDocUIReason = 'document-readonly';
const _trackedChangeDecisionsDisabled: SuperDocUIReason = 'tracked-change-decisions-disabled';
const _notReady: SuperDocUIReason = 'not-ready';
const _permissionDenied: SuperDocUIReason = 'permission-denied';
void _unsupported;
void _readonly;
void _trackedChangeDecisionsDisabled;
void _notReady;
void _permissionDenied;
const _deletedTextFormatting: SuperDocUIReason = 'deleted-text-formatting-unsupported';
void _deletedTextFormatting;

void createSuperDocUI;
void BUILT_IN_COMMAND_IDS;
