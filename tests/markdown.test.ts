import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { buildExtensions } from '../src/editor/extensions';

function mk(md: string) {
  const el = document.createElement('div');
  return new Editor({ element: el, extensions: buildExtensions(), content: md, contentType: 'markdown' } as any);
}

describe('markdown round trip', () => {
  const cases = [
    '# Title\n\nSome **bold** and *italic* text.',
    '- one\n- two\n  - nested',
    '1. first\n2. second',
    '- [ ] todo\n- [x] done',
    '> a quote',
    'a [link](https://example.com) here',
    '~~struck~~ and `code`',
    '```\ncode block\n```',
  ];
  for (const c of cases) {
    it(JSON.stringify(c), () => {
      const e = mk(c);
      const out = e.getMarkdown();
      const again = mk(out).getMarkdown();
      expect(again).toBe(out);
      console.log(JSON.stringify(c), '=>', JSON.stringify(out));
      e.destroy();
    });
  }
});
