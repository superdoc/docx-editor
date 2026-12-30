import type { FlowBlock, ParagraphAttrs } from '@superdoc/contracts';

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
  coverage: number;
}

export interface ValidationError {
  type: 'gap' | 'overlap' | 'out_of_order' | 'missing';
  blockIndex: number;
  expected: { start: number; end: number };
  actual: { start: number; end: number };
}

export class PmPositionValidator {
  validate(blocks: FlowBlock[]): ValidationResult {
    return this.validateRange(blocks, 0, blocks.length);
  }

  validateRange(blocks: FlowBlock[], startIndex: number, endIndex: number): ValidationResult {
    const errors: ValidationError[] = [];
    let coveredPositions = 0;
    let totalPositions = 0;

    for (let i = startIndex; i < endIndex; i++) {
      const block = blocks[i];
      const pmStart = this.getBlockPmStart(block);
      const pmEnd = this.getBlockPmEnd(block);

      if (pmStart === undefined || pmEnd === undefined) {
        errors.push({
          type: 'missing',
          blockIndex: i,
          expected: { start: 0, end: 0 },
          actual: { start: pmStart ?? -1, end: pmEnd ?? -1 },
        });
        continue;
      }

      if (pmStart >= pmEnd) {
        errors.push({
          type: 'out_of_order',
          blockIndex: i,
          expected: { start: pmStart, end: pmStart + 1 },
          actual: { start: pmStart, end: pmEnd },
        });
      }

      coveredPositions += Math.max(0, pmEnd - pmStart);
      totalPositions += pmEnd - pmStart + 1;

      if (i < endIndex - 1) {
        const nextBlock = blocks[i + 1];
        const nextPmStart = this.getBlockPmStart(nextBlock);

        if (nextPmStart !== undefined && nextPmStart > pmEnd + 1) {
          errors.push({
            type: 'gap',
            blockIndex: i,
            expected: { start: pmEnd, end: nextPmStart },
            actual: { start: pmEnd, end: pmEnd },
          });
        } else if (nextPmStart !== undefined && nextPmStart < pmEnd) {
          errors.push({
            type: 'overlap',
            blockIndex: i,
            expected: { start: pmEnd, end: nextPmStart },
            actual: { start: pmEnd, end: pmEnd },
          });
        }
      }
    }

    const coverage = totalPositions > 0 ? coveredPositions / totalPositions : 0;

    return {
      valid: errors.length === 0,
      errors,
      coverage: Math.min(1, Math.max(0, coverage)),
    };
  }

  repair(blocks: FlowBlock[], errors: ValidationError[]): FlowBlock[] {
    const repaired = [...blocks];

    for (const error of errors) {
      if (error.type === 'gap') {
        const block = repaired[error.blockIndex];
        if (block.kind === 'paragraph') {
          repaired[error.blockIndex] = {
            ...block,
            attrs: {
              ...block.attrs,
              pmEnd: error.expected.end,
            } as ParagraphAttrs,
          };
        }
      } else if (error.type === 'missing') {
        const block = repaired[error.blockIndex];
        const prevBlock = error.blockIndex > 0 ? repaired[error.blockIndex - 1] : null;
        const prevPmEnd = prevBlock ? (this.getBlockPmEnd(prevBlock) ?? 0) : 0;

        if (block.kind === 'paragraph') {
          repaired[error.blockIndex] = {
            ...block,
            attrs: {
              ...block.attrs,
              pmStart: prevPmEnd,
              pmEnd: prevPmEnd + 1,
            } as ParagraphAttrs,
          };
        }
      }
    }

    return repaired;
  }

  getFeatureCoverage(blocks: FlowBlock[]): {
    trackedChanges: { total: number; covered: number };
    tables: { total: number; covered: number };
    embeds: { total: number; covered: number };
    tokens: { total: number; covered: number };
  } {
    const stats = {
      trackedChanges: { total: 0, covered: 0 },
      tables: { total: 0, covered: 0 },
      embeds: { total: 0, covered: 0 },
      tokens: { total: 0, covered: 0 },
    };

    for (const block of blocks) {
      const pmStart = this.getBlockPmStart(block);
      const pmEnd = this.getBlockPmEnd(block);
      const hasPmPositions = pmStart !== undefined && pmEnd !== undefined;

      if ('attrs' in block && block.attrs && 'tracked_change' in block.attrs) {
        stats.trackedChanges.total++;
        if (hasPmPositions) stats.trackedChanges.covered++;
      }

      if (block.kind === 'table') {
        stats.tables.total++;
        if (hasPmPositions) stats.tables.covered++;
      }

      if (block.kind === 'drawing' || block.kind === 'image') {
        stats.embeds.total++;
        if (hasPmPositions) stats.embeds.covered++;
      }

      if ('attrs' in block && block.attrs && typeof block.attrs === 'object' && 'token' in block.attrs) {
        stats.tokens.total++;
        if (hasPmPositions) stats.tokens.covered++;
      }
    }

    return stats;
  }

  private getBlockPmStart(block: FlowBlock): number | undefined {
    if (block.kind === 'paragraph') {
      const attrs = block.attrs as Record<string, unknown> | undefined;
      return typeof attrs?.pmStart === 'number' ? attrs.pmStart : undefined;
    }
    return undefined;
  }

  private getBlockPmEnd(block: FlowBlock): number | undefined {
    if (block.kind === 'paragraph') {
      const attrs = block.attrs as Record<string, unknown> | undefined;
      return typeof attrs?.pmEnd === 'number' ? attrs.pmEnd : undefined;
    }
    return undefined;
  }
}
