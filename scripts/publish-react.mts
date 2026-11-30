#!/usr/bin/env node
import { publishPackage } from './npm-publish-package.mts';
import type { ReleaseContext } from './npm-registry.mts';

export const publish = async (_pluginConfig: unknown, context: ReleaseContext): Promise<void> => {
  const { nextRelease, logger = console } = context;
  const distTag = (nextRelease && nextRelease.channel) || 'latest';

  publishPackage({
    packageDir: 'packages/react',
    tag: distTag,
    logger,
  });
};
