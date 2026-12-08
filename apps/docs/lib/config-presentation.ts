import type { ConfigField } from './config-explorer';

export function findPresentation<P>(presentation: Readonly<Record<string, P>>, name: string): P | undefined {
  return Object.hasOwn(presentation, name) ? presentation[name] : undefined;
}

export function requirePresentation<P>(
  presentation: Readonly<Record<string, P>>,
  field: Pick<ConfigField, 'name'>,
  reference: string,
): P {
  const entry = findPresentation(presentation, field.name);
  if (entry === undefined) throw new Error(`${field.name} is missing its ${reference} reference presentation.`);
  return entry;
}
