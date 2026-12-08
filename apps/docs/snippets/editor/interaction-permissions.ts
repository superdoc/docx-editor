import type { Config } from 'superdoc';

export const permissionOptions = {
  interaction: {
    comments: { level: 'resolve' },
    trackedChanges: { allowDecisions: true },
  },
  permissionResolver: ({ permission }) => {
    if (permission === 'COMMENTS_DELETE_OTHER' || permission === 'REJECT_OTHER') return false;
    return undefined;
  },
} satisfies Pick<Config, 'interaction' | 'permissionResolver'>;
