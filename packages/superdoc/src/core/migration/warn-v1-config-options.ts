import { isObjectRecord } from '../../helpers/object-guards.js';
import { V1_CONFIG_OPTIONS, type V1ConfigOption } from './v1-config-options.generated.js';

const warnedOptions = new Set<string>();

function readOption(config: object, path: readonly string[]): unknown {
  let value: unknown = config;
  for (const key of path) {
    if (!isObjectRecord(value)) return undefined;
    value = value[key];
  }
  return value;
}

function isConfigured(value: unknown): boolean {
  if (!value) return false;
  return !Array.isArray(value) || value.length > 0;
}

export function warnAboutV1ConfigOptions(
  config: object,
  {
    options = V1_CONFIG_OPTIONS,
    warned = warnedOptions,
  }: { options?: readonly V1ConfigOption[]; warned?: Set<string> } = {},
): void {
  for (const { option, path, message } of options) {
    if (warned.has(option) || !isConfigured(readOption(config, path))) continue;
    warned.add(option);
    console.warn(message);
  }
}
