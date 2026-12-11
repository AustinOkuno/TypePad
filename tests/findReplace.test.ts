import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { buildExtensions } from '../src/editor/extensions';
import { getSearchState } from '../src/editor/findReplace';

const editors: Editor[] = [];
const mk = (md: string) => {
  const e = new Editor({ element: document.createElement('div'), extensions: buildExtensions(), content: md, contentType: 'markdown' } as any);
  editors.push(e);
  return e;
};
// TipTap schedules work in a setTimeout on create; destroy so it can't run after happy-dom is gone.
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

describe('find & replace', () => {
  it('finds matches across marks, case-insensitively', () => {
    const e = mk('Cat **ca**t\n\ncAt');
    e.commands.setSearch('cat');
    expect(getSearchState(e.state).matches).toHaveLength(3);
    e.commands.setSearch('cat', true);
    expect(getSearchState(e.state).matches).toHaveLength(1); // the **ca**t one
  });

  it('cycles next/prev and replaces', () => {
    const e = mk('one two one two one');
    e.commands.setSearch('one');
    expect(getSearchState(e.state).current).toBe(0);
    e.commands.findNext();
    e.commands.findNext();
    e.commands.findNext();
    expect(getSearchState(e.state).current).toBe(0);
    e.commands.findPrev();
    expect(getSearchState(e.state).current).toBe(2);
    e.commands.replaceCurrent('1');
    expect(e.getMarkdown()).toBe('one two one two 1');
    e.commands.replaceAll('uno');
    expect(e.getMarkdown()).toBe('uno two uno two 1');
    expect(getSearchState(e.state).matches).toHaveLength(0);
  });
});
