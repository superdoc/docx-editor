import type { Run, TrackedChangeMeta, TextRun, ParagraphBlock } from '@superdoc/contracts';

export const hasTrackedChange = (run: Run): run is TextRun & { trackedChange: TrackedChangeMeta } => {
  return 'trackedChange' in run && run.trackedChange !== undefined && run.trackedChange !== null;
};

export const resolveTrackedChangesEnabled = (
  attrs: ParagraphBlock['attrs'] | undefined,
  defaultEnabled = true,
): boolean => {
  if (!attrs || !('trackedChangesEnabled' in attrs)) {
    return defaultEnabled;
  }
  return attrs.trackedChangesEnabled !== false;
};
