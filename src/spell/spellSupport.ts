import type { Editor } from '@tiptap/core';
import type { Misspelling, SpellcheckOptions } from '../editor/spellcheck';
import { misspellingAt, normalizeWord } from '../editor/spellcheck';
import { h, icon } from '../ui/dom';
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
      onContextMenu: (m, e) => (this.hideCard(), this.showMenu(m, e)),
      onClickWord: (m) => this.showCard(m),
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

  private replace(m: Misspelling, s: string) {
    const { state, view } = this.deps.editor();
    // Keep the word's marks (bold, italic) by replacing text in place.
    view.dispatch(state.tr.insertText(s, m.from, m.to));
    view.focus();
  }

  // ---------- Docs-style suggestion card (left-click a red word) ----------
  private card: HTMLElement | null = null;
  private cardWord: Misspelling | null = null;

  showCard(m: Misspelling) {
    if (!this.dict) return;
    const editor = this.deps.editor();
    // Only while the cursor is still in that word (a drag-select shouldn't pop it).
    const { empty, head } = editor.state.selection;
    if (!empty || head < m.from || head > m.to) return;
    this.hideCard();
    const word = normalizeWord(m.word);
    const [best] = this.dict.suggest(word);
    const hold = (fn: () => void) => (e: MouseEvent) => (e.preventDefault(), fn());
    const btn = (cls: string, title: string, body: Node | string, run: () => void) => {
      const b = h('button', { class: cls, title, 'aria-label': title }, body);
      b.addEventListener('mousedown', hold(run));
      return b;
    };
    const card = h(
      'div',
      { class: 'spell-card', role: 'dialog', 'aria-label': `Spelling: ${m.word}` },
      best
        ? btn('spell-fix', `Change to “${best}”`, best, () => (this.hideCard(), this.replace(m, best)))
        : h('span', { class: 'spell-none' }, 'No suggestions'),
      btn('spell-icon', 'Ignore', icon('circleX', 18), () => (this.hideCard(), this.ignore(word))),
      btn('spell-icon', 'More options', icon('more', 18), () => {
        const r = card.getBoundingClientRect();
        this.hideCard();
        this.showMenu(m, new MouseEvent('contextmenu', { clientX: r.left, clientY: r.bottom + 4 }));
      }),
    );
    document.body.append(card);
    const at = editor.view.coordsAtPos(m.from);
    const r = card.getBoundingClientRect();
    let top = at.top - r.height - 6; // above the word, like Docs
    if (top < 8) top = at.bottom + 6;
    card.style.top = `${top}px`;
    card.style.left = `${Math.max(8, Math.min(innerWidth - r.width - 8, at.left - 8))}px`;
    this.card = card;
    this.cardWord = m;
    document.addEventListener('keydown', this.onCardKey, true);
    document.addEventListener('mousedown', this.onCardDown, true);
  }

  /** Called on every selection change and edit: keep the card only while the cursor is in its word. */
  syncCard() {
    if (!this.card || !this.cardWord) return;
    const { state } = this.deps.editor();
    const hit = misspellingAt(state, state.selection.head);
    if (!state.selection.empty || !hit || hit.from !== this.cardWord.from || hit.to !== this.cardWord.to) this.hideCard();
  }

  hideCard() {
    this.card?.remove();
    this.card = null;
    this.cardWord = null;
    document.removeEventListener('keydown', this.onCardKey, true);
    document.removeEventListener('mousedown', this.onCardDown, true);
  }

  private onCardKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.hideCard();
    }
  };
  private onCardDown = (e: MouseEvent) => {
    if (this.card && !this.card.contains(e.target as Node)) this.hideCard();
  };

  private ignore(word: string) {
    this.ignored.add(word);
    this.refresh();
  }

  showMenu(m: Misspelling, e: MouseEvent): boolean {
    if (!this.dict) return false;
    const word = normalizeWord(m.word);
    const editor = this.deps.editor();
    const replace = (s: string) => this.replace(m, s);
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
        run: () => this.ignore(word),
      },
    );
    openMenu(e.clientX, e.clientY, items);
    return true;
  }
}
