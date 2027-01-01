import { mergeDefined } from './merge-defined.js';

export function mergeCommentsConfig(
  config: Record<string, unknown>,
  presentation: Record<string, unknown>,
): Record<string, unknown> {
  const merged = mergeDefined(config, presentation);
  const responsive = mergeDefined(config?.responsive, presentation?.responsive);

  if (Object.keys(responsive).length > 0) merged.responsive = responsive;
  else delete merged.responsive;

  return merged;
}
