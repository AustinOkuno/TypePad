import type { Editor } from '@tiptap/core';
import { getSearchState } from '../editor/findReplace';
import { h, icon } from './dom';

/** Docs-style find (Ctrl+F) and find & replace (Ctrl+H) bar. */
export class FindBar {
  readonly el: HTMLElement;
  private find: HTMLInputElement;
  private replace: HTMLInputElement;
  private replaceRow: HTMLElement;
  private count: HTMLElement;
  private caseBtn: HTMLButtonElement;
  private caseSensitive = false;

  constructor(private editor: () => Editor) {
    this.find = h('input', { type: 'text', placeholder: 'Find', spellcheck: 'false', 'aria-label': 'Find' });
    this.replace = h('input', { type: 'text', placeholder: 'Replace with', spellcheck: 'false', 'aria-label': 'Replace with' });
    this.count = h('span', { class: 'count' });
    this.caseBtn = h('button', { class: 'text-btn', title: 'Match case', onclick: () => this.toggleCase() }, 'Aa');
    this.replaceRow = h(
      'div',
      { class: 'row' },
      this.replace,
      h('button', { class: 'text-btn', onclick: () => this.replaceOne() }, 'Replace'),
      h('button', { class: 'text-btn', onclick: () => this.replaceAll() }, 'All'),
    );
    this.el = h(
      'div',
      { class: 'findbar', hidden: true, role: 'search' },
      h(
        'div',
        { class: 'row' },
        this.find,
        this.count,
        this.caseBtn,
        h('button', { class: 'icon-btn', title: 'Previous (Shift+Enter)', onclick: () => this.step(-1) }, icon('arrowUp')),
        h('button', { class: 'icon-btn', title: 'Next (Enter)', onclick: () => this.step(1) }, icon('arrowDown')),
        h('button', { class: 'icon-btn', title: 'Close (Esc)', onclick: () => this.close() }, icon('close')),
      ),
      this.replaceRow,
    );
    this.find.addEventListener('input', () => this.search());
    this.find.addEventListener('keydown', (e) => this.onKey(e));
    this.replace.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') (e.preventDefault(), e.shiftKey || e.ctrlKey ? this.replaceAll() : this.replaceOne());
      else this.onKey(e);
    });
  }

  get isOpen() {
    return !this.el.hidden;
  }

  open(withReplace: boolean) {
    this.el.hidden = false;
    this.replaceRow.hidden = !withReplace;
    const ed = this.editor();
    const { from, to } = ed.state.selection;
    const selected = ed.state.doc.textBetween(from, to, ' ');
    if (selected && !selected.includes('\n') && selected.length < 200) this.find.value = selected;
    this.find.focus();
    this.find.select();
    this.search();
  }

  close() {
    this.el.hidden = true;
    this.editor().commands.clearSearch();
    this.editor().commands.focus();
  }

  /** Re-run the search, e.g. after switching notes. */
  refresh() {
    if (this.isOpen) this.search();
  }

  private onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') (e.preventDefault(), this.close());
    else if (e.key === 'Enter' && e.target === this.find) (e.preventDefault(), this.step(e.shiftKey ? -1 : 1));
  }

  private toggleCase() {
    this.caseSensitive = !this.caseSensitive;
    this.caseBtn.classList.toggle('on', this.caseSensitive);
    this.search();
  }

  private search() {
    this.editor().commands.setSearch(this.find.value, this.caseSensitive);
    this.updateCount();
  }

  private step(dir: 1 | -1) {
    if (dir === 1) this.editor().commands.findNext();
    else this.editor().commands.findPrev();
    this.updateCount();
  }

  private replaceOne() {
    this.editor().commands.replaceCurrent(this.replace.value);
    this.updateCount();
  }

  private replaceAll() {
    const n = getSearchState(this.editor().state).matches.length;
    this.editor().commands.replaceAll(this.replace.value);
    this.count.textContent = n ? `${n} replaced` : 'No results';
  }

  private updateCount() {
    const s = getSearchState(this.editor().state);
    this.count.textContent = !this.find.value ? '' : s.matches.length ? `${s.current + 1} of ${s.matches.length}` : 'No results';
  }
}
