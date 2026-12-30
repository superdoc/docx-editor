import type * as TypeScript from 'typescript';

export function typeIdOf(type: TypeScript.Type): number | undefined {
  return 'id' in type && typeof type.id === 'number' ? type.id : undefined;
}

export function isIntrinsicAny(type: TypeScript.Type): boolean {
  return 'intrinsicName' in type && type.intrinsicName === 'any';
}

export function isTypeReference(ts: typeof TypeScript, type: TypeScript.Type): type is TypeScript.TypeReference {
  return (
    (type.flags & ts.TypeFlags.Object) !== 0 &&
    'objectFlags' in type &&
    typeof type.objectFlags === 'number' &&
    (type.objectFlags & ts.ObjectFlags.Reference) !== 0
  );
}

function isSymbol(value: unknown): value is TypeScript.Symbol {
  return (
    typeof value === 'object' &&
    value !== null &&
    'getName' in value &&
    typeof value.getName === 'function' &&
    'flags' in value &&
    typeof value.flags === 'number'
  );
}

export function moduleSymbolOf(source: TypeScript.SourceFile): TypeScript.Symbol | undefined {
  return 'symbol' in source && isSymbol(source.symbol) ? source.symbol : undefined;
}
