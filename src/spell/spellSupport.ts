import type { Editor } from '@tiptap/core';
import type { Misspelling, SpellcheckOptions } from '../editor/spellcheck';
import { normalizeWord } from '../editor/spellcheck';
import type { Settings } from '../settings';
import { openMenu, type MenuItem } from '../ui/overlays';
import { loadDictionary, type Dictionary } from './dictionary';

interface Deps {
  settings: () => Settings;
  update: (patch: Partial<Settings>) => void;
  editor: () => Editor;
}

/** Glue between the spellcheck plugin, the dictionary, settings and the right-click menu. */
export class SpellSupport {
  private dict: Dictionary | null = null;
  private ignored = new Set<string>();

  constructor(private deps: Deps) {}

  options(): Partial<SpellcheckOptions> {
    return {
      isEnabled: () => this.deps.settings().spellcheck,
      getSpeller: () => this.dict,
      isIgnored: (w) => this.ignored.has(w),
      onContextMenu: (m, e) => this.showMenu(m, e),
    };
  }

  /** Load the dictionary in the background, then underline the open note. */
  async load() {
    this.dict = await loadDictionary(this.deps.settings().customWords);
    this.refresh();
  }

  refresh() {
    const editor = this.deps.editor();
    if (!editor.isDestroyed) editor.commands.refreshSpellcheck();
  }

  showMenu(m: Misspelling, e: MouseEvent): boolean {
    if (!this.dict) return false;
    const word = normalizeWord(m.word);
    const editor = this.deps.editor();
    const replace = (s: string) => {
      const { state, view } = editor;
      // Keep the word's marks (bold, italic) by replacing text in place.
      view.dispatch(state.tr.insertText(s, m.from, m.to));
      view.focus();
    };
    const suggestions = this.dict.suggest(word);
    const items: (MenuItem | 'sep')[] = suggestions.length
      ? suggestions.map((s) => ({ label: s, run: () => replace(s) }))
      : [{ label: 'No suggestions', run: () => editor.view.focus() }];
    items.push(
      'sep',
      {
        label: 'Add to dictionary',
        run: () => {
          this.dict?.add(word);
          const words = this.deps.settings().customWords;
          if (!words.includes(word)) this.deps.update({ customWords: [...words, word].sort() });
          this.refresh();
        },
      },
      {
        label: 'Ignore',
        run: () => {
          this.ignored.add(word);
          this.refresh();
        },
      },
    );
    openMenu(e.clientX, e.clientY, items);
    return true;
  }
}
