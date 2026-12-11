import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { buildExtensions } from '../src/editor/extensions';

/** Simulate typing so input rules fire (they only run on real text input). */
function type(e: Editor, text: string) {
  for (const ch of text) {
    const { from, to } = e.state.selection;
    const handled = e.view.someProp('handleTextInput', (f) => f(e.view, from, to, ch, () => e.state.tr.insertText(ch, from, to)));
    if (!handled) e.view.dispatch(e.state.tr.insertText(ch, from, to));
  }
}

const fresh = () => new Editor({ element: document.createElement('div'), extensions: buildExtensions() });

describe('smart typing', () => {
  const cases: [string, string][] = [
    ['- item', '- item'],
    ['* item', '- item'],
    ['1. item', '1. item'],
    ['[] task', '- [ ] task'],
    ['[ ] task', '- [ ] task'],
    ['# Title', '# Title'],
    ['### Small', '### Small'],
    ['> quoted', '> quoted'],
    ['a -- b', 'a — b'],
    ['wait...', 'wait…'],
    ['go -> there', 'go → there'],
  ];
  for (const [input, expected] of cases) {
    it(`${JSON.stringify(input)} → ${JSON.stringify(expected)}`, () => {
      const e = fresh();
      type(e, input);
      expect(e.getMarkdown().trim()).toBe(expected);
      e.destroy();
    });
  }
});
