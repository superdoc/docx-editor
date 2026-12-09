import {
  COLLABORATION_UPGRADE_ENGINE_PROTOCOL_VERSION,
  buildV2CollaborationUpgradeArtifactFromBundle,
  getCollaborationUpgradeEngineInfo,
  repairCollaborationRoom,
  validateV2CollaborationUpgradeTarget,
  type BuildV2CollaborationUpgradeArtifactFromBundleInput,
  type CollaborationRoomRepairReport,
  type CompleteV2CollaborationUpgradeArtifact,
  type ValidateV2CollaborationUpgradeTargetInput,
  type V2CollaborationUpgradeTargetValidation,
} from 'superdoc/collaboration-upgrade-engine';
import { Doc } from 'yjs';

const info = getCollaborationUpgradeEngineInfo();
const protocol: 1 = COLLABORATION_UPGRADE_ENGINE_PROTOCOL_VERSION;
const schemaMajor: number = info.roomSchemaVersion.major;

declare const buildInput: BuildV2CollaborationUpgradeArtifactFromBundleInput;
declare const validateInput: ValidateV2CollaborationUpgradeTargetInput;

const artifact: Promise<CompleteV2CollaborationUpgradeArtifact> =
  buildV2CollaborationUpgradeArtifactFromBundle(buildInput);
const validation: Promise<V2CollaborationUpgradeTargetValidation> = validateV2CollaborationUpgradeTarget(validateInput);

const repair: Promise<CollaborationRoomRepairReport> = repairCollaborationRoom(new Doc(), {
  mode: 'apply',
  onBeforeRepair: async (snapshot: Uint8Array) => {
    void snapshot;
  },
  onRepair: async (state: Uint8Array) => {
    void state;
  },
});
const repaired = repair.then((report) => (report.status === 'repaired' ? report.update : undefined));

void protocol;
void repaired;
void schemaMajor;
void artifact;
void validation;
