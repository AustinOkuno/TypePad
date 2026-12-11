import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { buildExtensions } from '../src/editor/extensions';
import { looksLikeMarkdown } from '../src/editor/markdownPaste';

const editors: Editor[] = [];
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

function paste(e: Editor, text: string) {
  const data = { types: ['text/plain'], getData: (t: string) => (t === 'text/plain' ? text : '') };
  const event = { clipboardData: data, preventDefault() {} } as unknown as ClipboardEvent;
  return e.view.someProp('handlePaste', (f) => f(e.view, event, e.state.doc.slice(0, 0)));
}

describe('markdown paste', () => {
  it('detects markdown', () => {
    expect(looksLikeMarkdown('- a\n- b')).toBe(true);
    expect(looksLikeMarkdown('see [x](https://a.b)')).toBe(true);
    expect(looksLikeMarkdown('just a sentence. 3 * 4 = 12')).toBe(false);
  });

  it('turns pasted markdown into formatted content', () => {
    const e = new Editor({ element: document.createElement('div'), extensions: buildExtensions() });
    editors.push(e);
    expect(paste(e, '## Plan\n\n- **one**\n- [ ] two')).toBe(true);
    expect(e.getMarkdown().trim()).toBe('## Plan\n\n- **one**\n\n- [ ] two');
  });
});
