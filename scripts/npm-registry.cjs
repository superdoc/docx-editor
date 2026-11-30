#!/usr/bin/env node

const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const defaultRegistry = () => process.env.NPM_CONFIG_REGISTRY || 'https://registry.npmjs.org';

const defaultEffects = {
  run: (command, args, cwd = rootDir) => execFileSync(command, args, { stdio: 'inherit', cwd }),
  runCapture: (command, args, cwd = rootDir) =>
    execFileSync(command, args, { cwd, encoding: 'utf8' }).trim(),
};

const isVersionLookupNotFoundError = (error) => {
  const details = [error?.stderr, error?.stdout, error?.message].filter(Boolean).join('\n');

  if (/\bE40[13]\b|\bEAI_AGAIN\b|\bENOTFOUND\b|\bETIMEDOUT\b|\bECONNRESET\b/i.test(details)) {
    return false;
  }

  return /\bE404\b|Not found|not found|No match found/i.test(details);
};

const viewField = (effects, packageName, version, field) => {
  try {
    const value = effects.runCapture(
      'npm',
      ['view', `${packageName}@${version}`, field, '--registry', defaultRegistry()],
      rootDir,
    );
    const trimmed = value ? value.trim() : '';
    if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return null;
    return trimmed;
  } catch (error) {
    if (isVersionLookupNotFoundError(error)) return null;
    throw error;
  }
};

const makeRegistryLookup =
  (effects = defaultEffects) =>
  (packageName, version) =>
    viewField(effects, packageName, version, 'version') !== null;

const makeChecksumLookup =
  (effects = defaultEffects) =>
  (packageName, version) => ({
    integrity: viewField(effects, packageName, version, 'dist.integrity'),
    shasum: viewField(effects, packageName, version, 'dist.shasum'),
  });

const tarballIntegrity = (tarballPath) =>
  `sha512-${createHash('sha512').update(readFileSync(tarballPath)).digest('base64')}`;

const tarballShasum = (tarballPath) =>
  createHash('sha1').update(readFileSync(tarballPath)).digest('hex');

module.exports = {
  defaultEffects,
  defaultRegistry,
  isVersionLookupNotFoundError,
  makeChecksumLookup,
  makeRegistryLookup,
  rootDir,
  tarballIntegrity,
  tarballShasum,
};
