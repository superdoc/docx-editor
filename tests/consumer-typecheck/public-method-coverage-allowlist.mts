const allowlist: Readonly<Record<string, string>> = {
  broadcastReady: 'Internal lifecycle relay; called by editor/Vue glue, not by consumers.',
  broadcastEditorBeforeCreate: 'Internal lifecycle relay; called by editor/Vue glue, not by consumers.',
  broadcastEditorCreate: 'Internal lifecycle relay; called by editor/Vue glue, not by consumers.',
  broadcastEditorDestroy: 'Internal lifecycle relay; called by editor/Vue glue, not by consumers.',
  broadcastPdfDocumentReady: 'Internal lifecycle relay; called by editor/Vue glue, not by consumers.',
  broadcastSourceComplete: 'Internal lifecycle relay; called by editor/Vue glue, not by consumers.',
  broadcastSourceSignalsComplete: 'Internal lifecycle relay; called by editor/Vue glue, not by consumers.',
  broadcastSidebarToggle: 'Internal lifecycle relay; called by editor/Vue glue, not by consumers.',
  setActiveEditor: 'Internal setter; called by editor lifecycle, not by consumers.',
  pinia:
    'Deprecated SuperDoc Pinia root (removeIn=v3.0) that warns on use; a field before it became a getter, with no consumer contract to grow.',
  onContentError: 'Internal handler bound to editor `content-error`; consumers use Config.onContentError.',
  getV2FeatureMatrix:
    'V2-only metadata assertion moved to superdoc/tests/consumer-typecheck-private; no longer covered by the public consumer fixture lane.',
  v2: 'V2-only metadata assertion moved to superdoc/tests/consumer-typecheck-private; no longer covered by the public consumer fixture lane.',
};

export default allowlist;
