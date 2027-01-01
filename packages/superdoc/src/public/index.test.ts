import { describe, it, expect } from 'vite-plus/test';
import { SuperDoc } from './index.js';

describe('public facade (root)', () => {
  it('re-exports SuperDoc as a constructor', () => {
    expect(typeof SuperDoc).toBe('function');
    expect(SuperDoc.name).toBe('SuperDoc');
  });
});
