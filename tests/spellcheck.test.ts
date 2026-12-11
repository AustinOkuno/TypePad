import { afterEach, describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { buildExtensions } from '../src/editor/extensions';
import { extractWords, misspellingAt, misspellings, type Speller } from '../src/editor/spellcheck';
import { loadDictionary } from '../src/spell/dictionary';

const KNOWN = new Set(['the', 'cat', 'sat', 'on', 'mat', 'a', 'dog', "don't", 'and', 'hello', 'world', 'is', 'bold']);
const fake: Speller = { correct: (w) => KNOWN.has(w.toLowerCase()), suggest: () => ['the'] };

let editors: Editor[] = [];
function make(content: string, opts: { speller?: Speller | null; enabled?: boolean; ignored?: Set<string> } = {}) {
  const state = { enabled: opts.enabled ?? true };
  const e = new Editor({
    element: document.createElement('div'),
    contentType: 'markdown',
    content,
    extensions: buildExtensions({
      spellcheck: {
        isEnabled: () => state.enabled,
        getSpeller: () => (opts.speller === undefined ? fake : opts.speller),
        isIgnored: (w) => opts.ignored?.has(w) ?? false,
      },
    }),
  });
  editors.push(e);
  // Park the caret at the start so it never sits at the end of a word under test.
  e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, 1)));
  return { e, state };
}
afterEach(() => {
  editors.forEach((e) => e.destroy());
  editors = [];
});
const words = (e: Editor) => misspellings(e.state).map((m) => m.word);

describe('extractWords', () => {
  it('finds words with apostrophes and skips URLs, code-ish text, numbers and acronyms', () => {
    const got = extractWords("Don't visit https://exmple.com or foo_bar, 3rd NASA iPhone teh. a").map((w) => w.word);
    expect(got).toEqual(["Don't", 'visit', 'or', 'teh']);
  });
  it('reports offsets', () => {
    expect(extractWords('  hi there')).toEqual([
      { word: 'hi', start: 2 },
      { word: 'there', start: 5 },
    ]);
  });
});

describe('spellcheck decorations', () => {
  it('underlines unknown words', () => {
    const { e } = make('teh cat sat on teh mat\n\nhello wrld');
    expect(words(e)).toEqual(['teh', 'teh', 'wrld']);
  });

  it('skips inline code, code blocks and links', () => {
    const { e } = make('the `wrld` [wrld](https://x.io)\n\n```\nwrld\n```');
    expect(words(e)).toEqual([]);
  });

  it('checks inside bold text and lists', () => {
    const { e } = make('- **wrld** dog\n- [ ] catt');
    expect(words(e)).toEqual(['wrld', 'catt']);
  });

  it('leaves the word being typed alone until the caret moves on', () => {
    const { e } = make('the cat');
    e.commands.setTextSelection(e.state.doc.content.size - 1);
    e.commands.insertContent(' wrld');
    expect(words(e)).toEqual([]);
    e.commands.insertContent(' ');
    expect(words(e)).toEqual(['wrld']);
  });

  it('rechecks a word when it is fixed', () => {
    const { e } = make('a dgo and a cat');
    const [m] = misspellings(e.state);
    expect(m.word).toBe('dgo');
    e.view.dispatch(e.state.tr.insertText('dog', m.from, m.to));
    expect(words(e)).toEqual([]);
  });

  it('can be turned off and back on', () => {
    const { e, state } = make('teh cat');
    state.enabled = false;
    e.commands.refreshSpellcheck();
    expect(words(e)).toEqual([]);
    state.enabled = true;
    e.commands.refreshSpellcheck();
    expect(words(e)).toEqual(['teh']);
  });

  it('honours ignored words', () => {
    const ignored = new Set<string>();
    const { e } = make('teh cat', { ignored });
    ignored.add('teh');
    e.commands.refreshSpellcheck();
    expect(words(e)).toEqual([]);
  });

  it('draws nothing until the dictionary arrives', () => {
    const { e } = make('teh cat', { speller: null });
    expect(words(e)).toEqual([]);
  });

  it('finds the word under a position', () => {
    const { e } = make('a teh cat');
    const [m] = misspellings(e.state);
    expect(misspellingAt(e.state, m.from + 1)).toEqual(m);
    expect(misspellingAt(e.state, 1)).toBeNull();
  });

  it('renders a .spell-error span', () => {
    const { e } = make('teh cat');
    expect(e.view.dom.querySelector('.spell-error')?.textContent).toBe('teh');
  });
});

describe('English dictionary', () => {
  it('loads, checks and suggests', async () => {
    const d = await loadDictionary(['TypePad']);
    expect(d.correct('hello')).toBe(true);
    expect(d.correct("don't")).toBe(true);
    expect(d.correct('Hello')).toBe(true);
    expect(d.correct('teh')).toBe(false);
    expect(d.correct('TypePad')).toBe(true);
    expect(d.correct('ok')).toBe(true);
    expect(d.suggest('wrld')).toContain('world');
    d.add('Okuno');
    expect(d.correct('Okuno')).toBe(true);
  }, 20000);
});
