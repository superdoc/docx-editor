#!/usr/bin/env node

import { isObjectRecord, isPlainObject } from '../src/helpers/object-guards.ts';

const ENGINE_PACKAGE_NAME = '@superdoc/docx-engine';
const PUBLISH_DEPENDENCY_FIELDS = Object.freeze(['dependencies', 'optionalDependencies', 'peerDependencies']);
const LOCAL_DEPENDENCY_PROTOCOL = /^(?:catalog|file|link|portal|workspace):/u;

export type PackManifest = Record<string, unknown>;

export interface SanitizedPackManifestOptions {
  hasInternalWorkspace?: boolean;
  files?: readonly string[];
  catalog?: Record<string, unknown>;
}

export function stripSourceConditions(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripSourceConditions);
  if (!isObjectRecord(value)) return value;

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== 'source')
      .map(([key, child]) => [key, stripSourceConditions(child)]),
  );
}

export function resolveEngineVersion(sourceVersion: unknown, hasInternalWorkspace: boolean | undefined): string {
  const pattern = hasInternalWorkspace ? /^workspace:(0\.\d+\.\d+(?:-next\.\d+)?)$/ : /^(0\.\d+\.\d+(?:-next\.\d+)?)$/;
  const match = typeof sourceVersion === 'string' ? sourceVersion.match(pattern) : null;
  if (!match) {
    const requiredSpec = hasInternalWorkspace ? 'workspace:0.x in Orbit' : 'exact 0.x in an exported checkout';
    throw new Error(`${ENGINE_PACKAGE_NAME} must use ${requiredSpec} before packing`);
  }
  return match[1];
}

export function resolvePublishDependencyProtocols(
  manifest: PackManifest,
  catalog: Record<string, unknown> | undefined,
): void {
  for (const field of PUBLISH_DEPENDENCY_FIELDS) {
    const dependencies = manifest[field];
    if (dependencies === undefined) continue;
    if (!isPlainObject(dependencies)) {
      throw new Error(`source package manifest ${field} must be an object`);
    }

    for (const [name, sourceSpec] of Object.entries(dependencies)) {
      let resolvedSpec = sourceSpec;
      if (sourceSpec === 'catalog:') {
        resolvedSpec = catalog?.[name];
        if (typeof resolvedSpec !== 'string' || resolvedSpec.length === 0) {
          throw new Error(`${field}.${name} uses catalog: but the default catalog has no string entry for ${name}`);
        }
        dependencies[name] = resolvedSpec;
      }
      if (typeof resolvedSpec === 'string' && LOCAL_DEPENDENCY_PROTOCOL.test(resolvedSpec)) {
        throw new Error(`${field}.${name} must not use local dependency protocol ${resolvedSpec} in a packed manifest`);
      }
    }
  }
}

export function buildSanitizedPackManifest(
  sourceManifest: unknown,
  { hasInternalWorkspace, files, catalog }: SanitizedPackManifestOptions = {},
): PackManifest {
  if (!isPlainObject(sourceManifest)) {
    throw new Error('source package manifest must be an object');
  }
  const packed: unknown = JSON.parse(JSON.stringify(sourceManifest));
  if (!isPlainObject(packed)) {
    throw new Error('source package manifest must be an object');
  }
  const dependencies = packed.dependencies;
  const sourceEngineVersion = isObjectRecord(dependencies) ? dependencies[ENGINE_PACKAGE_NAME] : undefined;
  if (!isObjectRecord(dependencies)) {
    throw new Error(`source package manifest has no dependencies.${ENGINE_PACKAGE_NAME}`);
  }

  packed.exports = stripSourceConditions(packed.exports);
  dependencies[ENGINE_PACKAGE_NAME] = resolveEngineVersion(sourceEngineVersion, hasInternalWorkspace);
  delete packed.devDependencies;
  resolvePublishDependencyProtocols(packed, catalog);
  delete packed.unpkg;
  delete packed.jsdelivr;

  const scripts = packed.scripts;
  if (isObjectRecord(scripts)) {
    delete scripts.prepack;
    delete scripts.prepare;
    delete scripts.postpack;
  }
  if (files) packed.files = [...files];
  return packed;
}

if (import.meta.main) {
  console.error(
    '[sanitize-pack-manifest] This module is a pure manifest builder. Run `pnpm run pack:sealed`; source package.json is never rewritten.',
  );
  process.exit(1);
}
