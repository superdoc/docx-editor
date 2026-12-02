#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isRecord } from './lib/object-guards.mts';
import { CANONICAL_PACKAGE_NAME, LEGACY_PACKAGE_NAME, publishFontsPackage } from './publish-fonts.mts';
import type { PublishFontsOptions } from './publish-fonts.mts';
import type { Logger } from './npm-registry.mts';

export interface ResumeEffects {
  runCapture: (command: string, args: string[]) => string;
  publish: (options: PublishFontsOptions) => unknown;
}

export interface ResumeFontsReleaseOptions {
  version?: string | undefined;
  distTag?: string;
  canonicalName?: string;
  mirrorName?: string;
  build?: boolean;
  effects?: ResumeEffects;
  logger?: Logger;
}

const rootDir = path.resolve(import.meta.dirname, '..');

const defaultRegistry = (): string => process.env.NPM_CONFIG_REGISTRY || 'https://registry.npmjs.org';

const defaultEffects: ResumeEffects = {
  runCapture: (command, args) => execFileSync(command, args, { cwd: rootDir, encoding: 'utf8' }).trim(),
  publish: publishFontsPackage,
};

export const viewField = (spec: string, field: string, effects: ResumeEffects): string | null => {
  try {
    return effects.runCapture('npm', ['view', spec, field, '--registry', defaultRegistry()]);
  } catch {
    return null;
  }
};

export const resumeFontsRelease = ({
  version,
  distTag = 'latest',
  canonicalName = CANONICAL_PACKAGE_NAME,
  mirrorName = LEGACY_PACKAGE_NAME,
  build = true,
  effects = defaultEffects,
  logger = console,
}: ResumeFontsReleaseOptions = {}): { resumed: boolean; reason: string } => {
  if (!version) throw new Error('version is required');

  const spec = `${mirrorName}@${version}`;
  const published = viewField(spec, 'version', effects);
  const deprecated = published === null ? null : viewField(spec, 'deprecated', effects);

  const canonicalSpec = `${canonicalName}@${version}`;
  const canonicalPublished = viewField(canonicalSpec, 'version', effects);

  if (canonicalPublished && published && deprecated) {
    logger.log(`${canonicalSpec} and ${spec} are published and the mirror is deprecated; the release is complete.`);
    return { resumed: false, reason: 'already-complete' };
  }

  logger.log(
    published === null || canonicalPublished === null
      ? `${canonicalSpec} or ${spec} could not be read; resuming the publish to be sure it is complete.`
      : `${version} is incomplete (canonical: ${Boolean(canonicalPublished)}, mirror: ${Boolean(published)}, deprecated: ${Boolean(deprecated)}); resuming the publish.`,
  );

  effects.publish({ distTag, version, build, logger });

  return {
    resumed: true,
    reason: published === null || canonicalPublished === null ? 'unreadable' : 'incomplete',
  };
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const flag = (name: string): string | undefined => {
    const index = process.argv.indexOf(name);
    return index === -1 ? undefined : process.argv[index + 1];
  };

  try {
    resumeFontsRelease({ version: flag('--version'), distTag: flag('--dist-tag') || 'latest' });
  } catch (error) {
    console.error((isRecord(error) && error.message) || error);
    process.exitCode = 1;
  }
}
