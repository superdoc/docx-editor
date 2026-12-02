import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';

const PKG_SRC = join(__dirname, '..', '..');

function read(rel: string): string {
  return readFileSync(join(PKG_SRC, rel), 'utf8');
}

describe('row 864 reopen cross-surface coherence (public superdoc)', () => {
  it('the SuperDoc capability registry declares shell.comments-sidebar.reopen supported, not omitted', () => {
    const source = read('core/SuperDoc.ts');
    const match = source.match(/feature:\s*'shell\.comments-sidebar\.reopen',\s*status:\s*'([^']+)'/);
    expect(match, 'shell.comments-sidebar.reopen registry entry must exist').toBeTruthy();
    expect(match?.[1]).toBe('supported');
    expect(source).not.toContain('comment-reopen-ui-omitted');
  });

  it('the v2 editor runtime maps comments.reopen to comments.patch({ status: "active" })', () => {
    const source = read('core/editor-runtime/v2/v2-editor-runtime-adapter.ts');
    expect(source).toContain("'comments.reopen'");
    expect(source).toMatch(/comments\.reopen[\s\S]{0,200}status:\s*'active'/);
    expect(source).not.toContain('comment-reopen-ui-omitted');
  });

  it('the public comments UI handle advertises reopen(commentId)', () => {
    const source = read('public/ui/types.ts');
    expect(source).toMatch(/reopen\(commentId:\s*string\)/);
  });
});
