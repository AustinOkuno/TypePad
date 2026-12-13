import type { Speller } from '../editor/spellcheck';
import { rankSuggestions } from './rank';

/**
 * English (US) Hunspell dictionary checked in JavaScript with nspell, so the
 * same spellchecker runs in the desktop app, the browser dev build and tests.
 * The 550 KB word list is a separate chunk, loaded after the editor is ready.
 */
export interface Dictionary extends Speller {
  /** Accept a word from now on (personal dictionary). */
  add(word: string): void;
}

/** Everyday words the 2020 en_US list lacks (checked against it). */
const EXTRA_WORDS = ['ok', 'todo', 'todos', 'lol', 'wifi', 'url', 'urls', 'signup', 'YouTube', 'GitHub', 'Ctrl', 'TypePad', 'Syncthing'];

let loading: Promise<Dictionary> | null = null;

export function loadDictionary(extraWords: string[] = []): Promise<Dictionary> {
  loading ??= (async () => {
    const [{ default: nspell }, aff, dic] = await Promise.all([
      import('nspell'),
      import('../../node_modules/dictionary-en/index.aff?raw').then((m) => m.default),
      import('../../node_modules/dictionary-en/index.dic?raw').then((m) => m.default),
    ]);
    const spell = nspell(aff, dic);
    for (const w of EXTRA_WORDS) spell.add(w);
    return {
      correct: (w) => spell.correct(w),
      suggest: (w) => rankSuggestions(w, spell.suggest(w)).slice(0, 5),
      add: (w) => void spell.add(w),
    };
  })();
  const d = loading;
  return d.then((dict) => {
    for (const w of extraWords) dict.add(w);
    return dict;
  });
}
