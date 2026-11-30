import { mergeDefinedFields } from './merge-defined.js';
import { isPlainObject } from '../../helpers/object-guards.js';
import type { Config, SurfaceResolver, SurfacesConfig, SurfacesModuleConfig } from '../types/index.js';

type SurfacesSource = Pick<Config, 'surfaces' | 'modules'>;

type NormalizedSurfacesConfig = {
  resolver: SurfaceResolver | null;
  dialog: NonNullable<SurfacesConfig['dialog']>;
  floating: NonNullable<SurfacesConfig['floating']>;
};

/**
 * Resolve the generic surface infrastructure config.
 *
 * Reads top-level `surfaces` first, then the legacy `modules.surfaces` block,
 * so both spellings work while the migration lands. Built-in surface intents
 * are deliberately not read here; they belong to the UI profile.
 *
 * The resolved shape mirrors the public `SurfacesConfig`, with every member
 * present: the presets are merged objects rather than optional, and `resolver`
 * is a function or `null` once a non-function value has been rejected.
 */
export function normalizeSurfacesConfig(config: SurfacesSource = {}): NormalizedSurfacesConfig {
  const next: SurfacesConfig = isPlainObject(config.surfaces) ? config.surfaces : {};
  const legacy: SurfacesModuleConfig = isPlainObject(config.modules?.surfaces) ? config.modules.surfaces : {};

  const resolver = next.resolver === undefined ? legacy.resolver : next.resolver;

  return {
    resolver: typeof resolver === 'function' ? resolver : null,
    dialog: mergeDefinedFields(legacy.dialog, next.dialog),
    floating: mergeDefinedFields(legacy.floating, next.floating),
  };
}
