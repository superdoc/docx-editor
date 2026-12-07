import { describe, expect, it } from 'bun:test';
import { buildInternalContractSchemas } from './schemas.js';

describe('contentControls.refreshBindings result contract', () => {
  const operation = buildInternalContractSchemas().operations['contentControls.refreshBindings'];

  it('exposes the native success and failure branches to downstream contract consumers', () => {
    expect(operation.success).toBeDefined();
    expect(operation.failure).toBeDefined();
    expect(operation.output.oneOf).toEqual([operation.success, operation.failure]);
    expect(operation.success).toMatchObject({
      required: ['success', 'matchedCount', 'updatedCount', 'unchangedCount', 'affectedStories', 'appliedChangeMode'],
      properties: {
        success: { const: true },
        matchedCount: { type: 'integer', minimum: 0 },
        updatedCount: { type: 'integer', minimum: 0 },
        unchangedCount: { type: 'integer', minimum: 0 },
        affectedStories: { type: 'array' },
        appliedChangeMode: { enum: ['direct', 'tracked'] },
      },
    });
    expect(operation.failure).toMatchObject({
      required: ['success', 'failure'],
      properties: { success: { const: false }, failure: { $ref: '#/$defs/ReceiptFailure' } },
    });
  });
});
