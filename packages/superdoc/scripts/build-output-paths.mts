import fs from 'node:fs';
import path from 'node:path';

export const packageRoot = path.resolve(import.meta.dirname, '..');

function resolveOutputRoot(envName: string, fallback: string): string {
  const configured = process.env[envName]?.trim();
  return configured ? path.resolve(configured) : path.join(packageRoot, fallback);
}

export const npmDistRoot = resolveOutputRoot('SUPERDOC_PUBLIC_NPM_OUT_DIR', 'dist');
export const cdnDistRoot = resolveOutputRoot('SUPERDOC_PUBLIC_CDN_OUT_DIR', 'dist-cdn');

export function resolvePackageOutputPath(target: string): string {
  const normalized = String(target).replaceAll('\\', '/');
  if (normalized === './dist' || normalized === 'dist') return npmDistRoot;
  if (normalized.startsWith('./dist/')) return path.join(npmDistRoot, normalized.slice('./dist/'.length));
  if (normalized === './dist-cdn' || normalized === 'dist-cdn') return cdnDistRoot;
  if (normalized.startsWith('./dist-cdn/')) return path.join(cdnDistRoot, normalized.slice('./dist-cdn/'.length));
  return path.resolve(packageRoot, target);
}

export const sharedCommonDistRoot = path.join(npmDistRoot, 'shared/common');

export function isRelocatedSharedCommonSpecifier(specifier: string, declarationFile: string): boolean {
  if (!specifier.startsWith('.') || !specifier.endsWith('.js')) return false;
  const target = path.resolve(path.dirname(declarationFile), specifier).replace(/\.js$/, '.d.ts');
  const rel = path.relative(sharedCommonDistRoot, target);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel) && fs.existsSync(target);
}
