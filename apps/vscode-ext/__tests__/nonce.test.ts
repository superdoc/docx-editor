import { describe, it, expect } from 'vite-plus/test';
import { getNonce } from '../src/nonce';

describe('getNonce', () => {
  it('encodes 128 random bits as a CSP base64-value', () => {
    const nonce = getNonce();
    expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(Buffer.from(nonce, 'base64')).toHaveLength(16);
  });

  it('returns a different value on each call', () => {
    const nonces = new Set(Array.from({ length: 100 }, () => getNonce()));
    expect(nonces.size).toBe(100);
  });
});
