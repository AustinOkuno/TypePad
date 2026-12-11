import { afterEach, describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { buildExtensions } from '../src/editor/extensions';
import { correctionFor } from '../src/editor/autocorrect';

function type(e: Editor, text: string) {
  for (const ch of text) {
    const { from, to } = e.state.selection;
    const handled = e.view.someProp('handleTextInput', (f) => f(e.view, from, to, ch, () => e.state.tr.insertText(ch, from, to)));
    if (!handled) e.view.dispatch(e.state.tr.insertText(ch, from, to));
  }
}

let editors: Editor[] = [];
const fresh = (enabled = true) => {
  const e = new Editor({ element: document.createElement('div'), extensions: buildExtensions({ autocorrect: () => enabled }) });
  editors.push(e);
  return e;
};
afterEach(() => {
  editors.forEach((e) => e.destroy());
  editors = [];
});
const text = (e: Editor) => e.state.doc.textContent;

describe('correctionFor', () => {
  it('fixes known typos and keeps a leading capital', () => {
    expect(correctionFor('teh')).toBe('the');
    expect(correctionFor('Teh')).toBe('The');
    expect(correctionFor('dont')).toBe("don't");
    expect(correctionFor('i')).toBe('I');
    expect(correctionFor('i’m')).toBe("I'm");
    expect(correctionFor('alot')).toBe('a lot');
  });
  it('leaves real words, correct words and SHOUTING alone', () => {
    for (const w of ['the', 'I', 'its', 'were', 'well', 'wont', 'TEH', 'tEh', 'hello']) expect(correctionFor(w)).toBeNull();
  });
});

describe('autocorrect while typing', () => {
  const cases: [string, string][] = [
    ['teh cat', 'the cat'],
    ['i think', 'I think'],
    ['dont go', "don't go"],
    ["i'm here", "I'm here"],
    ['Teh end.', 'The end.'],
    ['it is teh.', 'it is the.'],
    ['so (teh) thing', 'so (the) thing'],
    ['alot more', 'a lot more'],
    ['tehx ', 'tehx '],
    ['hi ', 'hi '],
  ];
  for (const [input, expected] of cases) {
    it(`${JSON.stringify(input)} → ${JSON.stringify(expected)}`, () => {
      const e = fresh();
      type(e, input);
      expect(text(e)).toBe(expected);
    });
  }

  it('does nothing until the word is finished', () => {
    const e = fresh();
    type(e, 'teh');
    expect(text(e)).toBe('teh');
  });

  it('Backspace right after a correction restores what you typed', () => {
    const e = fresh();
    type(e, 'teh ');
    expect(text(e)).toBe('the ');
    e.commands.undoInputRule();
    expect(text(e)).toBe('teh ');
    // And it stays as typed when you keep going.
    type(e, 'x');
    expect(text(e)).toBe('teh x');
  });

  it('Ctrl+Z also reverts a correction', () => {
    const e = fresh();
    type(e, 'teh ');
    e.commands.undo();
    expect(text(e)).toBe('teh ');
  });

  it('can be turned off', () => {
    const e = fresh(false);
    type(e, 'teh dont ');
    expect(text(e)).toBe('teh dont ');
  });

  it('skips code', () => {
    const e = fresh();
    e.commands.setCodeBlock();
    type(e, 'teh ');
    expect(text(e)).toBe('teh ');
  });
});
