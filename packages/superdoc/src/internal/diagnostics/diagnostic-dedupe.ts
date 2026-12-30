export function getV2DiagnosticGeneration(payload?: { generation?: unknown } | null): number {
  return typeof payload?.generation === 'number' ? payload.generation : 0;
}

export interface V2DiagnosticDedupe {
  markRenderRecovered(documentId: string | null | undefined, generation: number): void;
  shouldEmit(
    documentId: string | null | undefined,
    generation: number,
    internalCode: string | null | undefined,
    presentationCurrent?: boolean,
  ): boolean;
}

export function createV2DiagnosticDedupe(): V2DiagnosticDedupe {
  const seenByScope = new Map<string, Set<string>>();
  const generationByScope = new Map<string, number>();

  return {
    markRenderRecovered(documentId, generation) {
      const scopeKey = documentId ?? '';
      if (generationByScope.get(scopeKey) !== generation) return;
      const seen = seenByScope.get(scopeKey);
      seen?.delete('render.typed.failed');
      seen?.delete('worker-dom.failed');
    },
    shouldEmit(documentId, generation, internalCode, presentationCurrent = false) {
      if (presentationCurrent && (internalCode === 'worker-dom.failed' || internalCode === 'render.typed.failed'))
        return false;
      const scopeKey = documentId ?? '';
      let seen = seenByScope.get(scopeKey);
      if (!seen || generationByScope.get(scopeKey) !== generation) {
        seen = new Set();
        seenByScope.set(scopeKey, seen);
        generationByScope.set(scopeKey, generation);
      }
      const key = internalCode ?? '';
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    },
  };
}

export function isBootDiagnosticRedundant(
  bootDiagnostic: { internalCode?: string } | null,
  reason: string,
  translatedRecords: readonly unknown[],
): boolean {
  return bootDiagnostic != null && bootDiagnostic.internalCode === reason && translatedRecords.length > 0;
}
