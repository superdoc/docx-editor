import type { FlowBlock, LayoutSourceIdentity } from '@superdoc/contracts';

export type WebFlowStableDomKey = string;

export interface WebFlowPaintItem {
  readonly stableDomKey: WebFlowStableDomKey;
  readonly renderFingerprint: string;
  readonly block: FlowBlock;
  readonly layoutEpoch?: number;
  readonly layoutIdentities?: readonly LayoutSourceIdentity[];
  readonly editable?: boolean;
  readonly showFormattingMarks?: boolean;
}

export type WebFlowPaintCommand =
  | {
      readonly kind: 'replace-all';
      readonly epoch: number;
      readonly items: readonly WebFlowPaintItem[];
    }
  | {
      readonly kind: 'splice';
      readonly expectedBaseEpoch: number;
      readonly epoch: number;
      readonly storyKey: string;
      readonly expectedRemovedKeys: readonly WebFlowStableDomKey[];
      readonly expectedLeftKey: WebFlowStableDomKey | null;
      readonly expectedRightKey: WebFlowStableDomKey | null;
      readonly items: readonly WebFlowPaintItem[];
      readonly retainedRebases?: readonly WebFlowPaintItem[];
    };

export interface WebFlowPaintWorkSummary {
  readonly kind: WebFlowPaintCommand['kind'];
  readonly retainedNodes: number;
  readonly createdNodes: number;
  readonly removedNodes: number;
  readonly rebasedNodes: number;
  readonly touchedItems: number;
}

export interface WebFlowDomBinding {
  readonly key: WebFlowStableDomKey;
  readonly renderFingerprint: string;
  readonly blockId: string;
  readonly node: HTMLElement;
}

export interface WebFlowPaintSnapshot {
  readonly epoch: number | null;
  readonly version: number;
  readonly bindings: readonly WebFlowDomBinding[];
}

export interface WebFlowAppliedPaint {
  readonly work: WebFlowPaintWorkSummary;
  readonly touchedBindings: readonly WebFlowDomBinding[];
  readonly changedBindings: readonly WebFlowDomBinding[];
}

export interface WebFlowPaintTransaction {
  readonly command: WebFlowPaintCommand;
  apply(): WebFlowAppliedPaint;
  finalize(): WebFlowAppliedPaint;
  rollback(): void;
}

export interface WebFlowPainterHandle {
  prepare(command: WebFlowPaintCommand): WebFlowPaintTransaction;
  snapshot(): WebFlowPaintSnapshot;
  restoreCommittedDomAfterUnownedMutation(): WebFlowPaintSnapshot;
  dispose(): void;
}

export interface WebFlowPainterOptions {
  readonly resolvePhysical?: (
    cssFontFamily: string,
    face: { weight: '400' | '700'; style: 'normal' | 'italic' },
  ) => string;
  readonly onUnownedMutation?: (kind: 'text' | 'dom') => void;
}
