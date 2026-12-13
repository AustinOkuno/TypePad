import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';

/** What the editor needs from a dictionary. `src/spell/dictionary.ts` provides the real one. */
export interface Speller {
  correct(word: string): boolean;
  suggest(word: string): string[];
}

export interface Misspelling {
  word: string;
  from: number;
  to: number;
}

export interface SpellcheckOptions {
  isEnabled: () => boolean;
  getSpeller: () => Speller | null;
  /** Words to skip for this session (Docs' "Ignore"). */
  isIgnored: (word: string) => boolean;
  /** Right-click on an underlined word. Return true when a menu was shown. */
  onContextMenu: (m: Misspelling, event: MouseEvent) => boolean;
  /** Left-click inside an underlined word (Docs' suggestion card). */
  onClickWord: (m: Misspelling) => void;
}

export const spellcheckKey = new PluginKey<DecorationSet>('spellcheck');

// A run of letters with inner apostrophes (don't, rock'n'roll).
const WORD = /\p{L}(?:[\p{L}\p{M}]|['’](?=\p{L}))*/gu;
// Chunks that look like code, paths, URLs, emails or contain digits are never checked.
const SKIP_CHUNK = /[\d_/\\@<>{}=#|~`]|\.\p{L}/u;

/** Words in a text string worth checking, with their offsets. Exported for tests. */
export function extractWords(text: string): { word: string; start: number }[] {
  const out: { word: string; start: number }[] = [];
  const chunk = /\S+/g;
  let c: RegExpExecArray | null;
  while ((c = chunk.exec(text))) {
    if (SKIP_CHUNK.test(c[0].replace(/[.!?,;:]+$/, ''))) continue;
    WORD.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = WORD.exec(c[0]))) {
      const w = m[0];
      if (w.length < 2) continue;
      // ACRONYMS and camelCase are deliberate; leave them alone.
      if (/\p{Lu}/u.test(w.slice(1))) continue;
      out.push({ word: w, start: c.index + m.index });
    }
  }
  return out;
}

export function normalizeWord(w: string) {
  return w.replace(/’/g, "'");
}

/**
 * Red-underline spellcheck as ProseMirror decorations. Only textblocks touched
 * by a change are rechecked, and the word under the caret is left alone until
 * you move on (like Google Docs).
 */
export const Spellcheck = Extension.create<SpellcheckOptions>({
  name: 'spellcheck',
  addOptions() {
    return {
      isEnabled: () => true,
      getSpeller: () => null,
      isIgnored: () => false,
      onContextMenu: () => false,
      onClickWord: () => undefined,
    };
  },
  addCommands() {
    return {
      refreshSpellcheck:
        () =>
        ({ tr, dispatch }) => {
          if (dispatch) tr.setMeta(spellcheckKey, 'refresh');
          return true;
        },
    };
  },
  addProseMirrorPlugins() {
    const opts = this.options;
    const cache = new Map<string, boolean>();
    let cachedSpeller: Speller | null = null;

    const isWrong = (word: string) => {
      const speller = opts.getSpeller();
      if (!speller) return false;
      if (speller !== cachedSpeller) (cache.clear(), (cachedSpeller = speller));
      const w = normalizeWord(word);
      if (opts.isIgnored(w)) return false;
      let ok = cache.get(w);
      if (ok === undefined) cache.set(w, (ok = speller.correct(w)));
      return !ok;
    };

    const checkBlock = (block: PMNode, pos: number, state: EditorState): Decoration[] => {
      if (block.type.spec.code) return [];
      const decos: Decoration[] = [];
      const caret = state.selection.empty ? state.selection.head : -1;
      block.forEach((child, offset) => {
        if (!child.isText || !child.text) return;
        if (child.marks.some((m) => m.type.spec.code || m.type.name === 'link')) return;
        const base = pos + 1 + offset;
        for (const { word, start } of extractWords(child.text)) {
          const from = base + start;
          const to = from + word.length;
          if (to === caret) continue;
          if (isWrong(word)) decos.push(Decoration.inline(from, to, { class: 'spell-error' }, { word }));
        }
      });
      return decos;
    };

    const full = (state: EditorState) => {
      if (!opts.isEnabled() || !opts.getSpeller()) return DecorationSet.empty;
      const decos: Decoration[] = [];
      state.doc.descendants((node, pos) => {
        if (!node.isTextblock) return true;
        decos.push(...checkBlock(node, pos, state));
        return false;
      });
      return DecorationSet.create(state.doc, decos);
    };

    const partial = (set: DecorationSet, tr: Transaction, oldState: EditorState, state: EditorState) => {
      set = set.map(tr.mapping, tr.doc);
      const ranges: [number, number][] = [];
      tr.mapping.maps.forEach((map, i) => {
        const rest = tr.mapping.slice(i + 1);
        map.forEach((_a, _b, from, to) => ranges.push([rest.map(from, -1), rest.map(to, 1)]));
      });
      if (tr.selectionSet || tr.docChanged) {
        const oldHead = tr.mapping.map(oldState.selection.head);
        ranges.push([oldHead, oldHead], [state.selection.head, state.selection.head]);
      }
      const doc = state.doc;
      const seen = new Set<number>();
      for (const [a, b] of ranges) {
        const from = Math.max(0, Math.min(a, doc.content.size));
        const to = Math.max(from, Math.min(b, doc.content.size));
        doc.nodesBetween(from, to, (node, pos) => {
          if (!node.isTextblock) return true;
          if (seen.has(pos)) return false;
          seen.add(pos);
          const end = pos + node.nodeSize;
          set = set.remove(set.find(pos, end)).add(doc, checkBlock(node, pos, state));
          return false;
        });
      }
      return set;
    };

    return [
      new Plugin<DecorationSet>({
        key: spellcheckKey,
        state: {
          init: (_, state) => full(state),
          apply(tr, set, oldState, state) {
            if (tr.getMeta(spellcheckKey) === 'refresh') {
              cache.clear(); // the dictionary may have learned words
              return full(state);
            }
            if (!opts.isEnabled() || !opts.getSpeller()) return DecorationSet.empty;
            if (!tr.docChanged && !tr.selectionSet) return set;
            if (!tr.docChanged && oldState.selection.head === state.selection.head) return set;
            return partial(set, tr, oldState, state);
          },
        },
        props: {
          decorations: (state) => spellcheckKey.getState(state),
          handleClick: (view, pos, event) => {
            if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey) return false;
            const hit = misspellingAt(view.state, pos);
            // Let the click place the cursor first, then show the card.
            if (hit) setTimeout(() => opts.onClickWord(hit));
            return false;
          },
          handleDOMEvents: {
            contextmenu: (view: EditorView, event: MouseEvent) => {
              const hit = misspellingAt(view.state, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
              if (!hit) return false;
              if (opts.onContextMenu(hit, event)) {
                event.preventDefault();
                return true;
              }
              return false;
            },
          },
        },
      }),
    ];
  },
});

/** The underlined word at a document position, if any. */
export function misspellingAt(state: EditorState, pos: number | undefined): Misspelling | null {
  if (pos == null) return null;
  const set = spellcheckKey.getState(state);
  if (!set) return null;
  const found = set.find(Math.max(0, pos - 1), pos + 1).find((d) => d.from <= pos && pos <= d.to);
  return found ? { word: (found.spec as { word: string }).word, from: found.from, to: found.to } : null;
}

/** All underlined words, in document order. Handy for tests. */
export function misspellings(state: EditorState): Misspelling[] {
  const set = spellcheckKey.getState(state);
  return (set?.find() ?? [])
    .map((d) => ({ word: (d.spec as { word: string }).word, from: d.from, to: d.to }))
    .sort((a, b) => a.from - b.from);
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    spellcheck: {
      /** Recheck the whole note (dictionary loaded, word added, setting toggled). */
      refreshSpellcheck: () => ReturnType;
    };
  }
}
