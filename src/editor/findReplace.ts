import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';

export interface Match {
  from: number;
  to: number;
}

interface SearchState {
  query: string;
  caseSensitive: boolean;
  matches: Match[];
  current: number; // index into matches, -1 when none
}

export const findKey = new PluginKey<SearchState>('findReplace');

/** Find every occurrence of `query` in the document, including across marks. */
export function findMatches(doc: PMNode, query: string, caseSensitive = false): Match[] {
  if (!query) return [];
  const needle = caseSensitive ? query : query.toLowerCase();
  const out: Match[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let text = '';
    node.forEach((child) => {
      text += child.isText ? child.text! : '￼'.repeat(child.nodeSize);
    });
    const hay = caseSensitive ? text : text.toLowerCase();
    let i = hay.indexOf(needle);
    while (i !== -1) {
      out.push({ from: pos + 1 + i, to: pos + 1 + i + needle.length });
      i = hay.indexOf(needle, i + Math.max(needle.length, 1));
    }
    return false;
  });
  return out;
}

function nearestIndex(matches: Match[], pos: number) {
  if (!matches.length) return -1;
  const i = matches.findIndex((m) => m.from >= pos);
  return i === -1 ? 0 : i;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    findReplace: {
      setSearch: (query: string, caseSensitive?: boolean) => ReturnType;
      findNext: () => ReturnType;
      findPrev: () => ReturnType;
      replaceCurrent: (replacement: string) => ReturnType;
      replaceAll: (replacement: string) => ReturnType;
      clearSearch: () => ReturnType;
    };
  }
}

export function getSearchState(state: EditorState): SearchState {
  return findKey.getState(state) ?? { query: '', caseSensitive: false, matches: [], current: -1 };
}

function select(tr: Transaction, m: Match | undefined) {
  if (m) tr.setSelection(TextSelection.create(tr.doc, m.from, m.to)).scrollIntoView();
  return tr;
}

export const FindReplace = Extension.create({
  name: 'findReplace',

  addCommands() {
    return {
      setSearch:
        (query, caseSensitive = false) =>
        ({ tr, state, dispatch }) => {
          const matches = findMatches(state.doc, query, caseSensitive);
          const current = nearestIndex(matches, state.selection.from);
          if (dispatch) {
            tr.setMeta(findKey, { query, caseSensitive, matches, current });
            select(tr, matches[current]);
          }
          return true;
        },
      findNext:
        () =>
        ({ tr, state, dispatch }) => {
          const s = getSearchState(state);
          if (!s.matches.length) return false;
          const current = (s.current + 1) % s.matches.length;
          if (dispatch) select(tr.setMeta(findKey, { ...s, current }), s.matches[current]);
          return true;
        },
      findPrev:
        () =>
        ({ tr, state, dispatch }) => {
          const s = getSearchState(state);
          if (!s.matches.length) return false;
          const current = (s.current - 1 + s.matches.length) % s.matches.length;
          if (dispatch) select(tr.setMeta(findKey, { ...s, current }), s.matches[current]);
          return true;
        },
      replaceCurrent:
        (replacement) =>
        ({ tr, state, dispatch }) => {
          const s = getSearchState(state);
          const m = s.matches[s.current];
          if (!m) return false;
          if (dispatch) {
            if (replacement) tr.insertText(replacement, m.from, m.to);
            else tr.delete(m.from, m.to);
            const matches = findMatches(tr.doc, s.query, s.caseSensitive);
            const current = nearestIndex(matches, m.from + replacement.length);
            tr.setMeta(findKey, { ...s, matches, current });
            select(tr, matches[current]);
          }
          return true;
        },
      replaceAll:
        (replacement) =>
        ({ tr, state, dispatch }) => {
          const s = getSearchState(state);
          if (!s.matches.length) return false;
          if (dispatch) {
            // Replace back-to-front so earlier positions stay valid.
            for (const m of [...s.matches].reverse()) {
              if (replacement) tr.insertText(replacement, m.from, m.to);
              else tr.delete(m.from, m.to);
            }
            tr.setMeta(findKey, { ...s, matches: findMatches(tr.doc, s.query, s.caseSensitive), current: -1 });
          }
          return true;
        },
      clearSearch:
        () =>
        ({ tr, dispatch }) => {
          if (dispatch) tr.setMeta(findKey, { query: '', caseSensitive: false, matches: [], current: -1 });
          return true;
        },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<SearchState>({
        key: findKey,
        state: {
          init: () => ({ query: '', caseSensitive: false, matches: [], current: -1 }),
          apply(tr, prev) {
            const meta = tr.getMeta(findKey) as SearchState | undefined;
            if (meta) return meta;
            if (tr.docChanged && prev.query) {
              const matches = findMatches(tr.doc, prev.query, prev.caseSensitive);
              return { ...prev, matches, current: Math.min(prev.current, matches.length - 1) };
            }
            return prev;
          },
        },
        props: {
          decorations(state) {
            const s = findKey.getState(state);
            if (!s || !s.matches.length) return DecorationSet.empty;
            return DecorationSet.create(
              state.doc,
              s.matches.map((m, i) =>
                Decoration.inline(m.from, m.to, { class: i === s.current ? 'find-match current' : 'find-match' }),
              ),
            );
          },
        },
      }),
    ];
  },
});
