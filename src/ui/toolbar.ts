import type { Editor } from '@tiptap/core';
import { h, icon } from './dom';

/** Fonts for selected text. Each has fallbacks so it looks right on Linux and Windows. */
export const TEXT_FONTS: { label: string; value: string }[] = [
  { label: 'Arial', value: 'Arial, "Liberation Sans", sans-serif' },
  { label: 'Georgia', value: 'Georgia, "DejaVu Serif", serif' },
  { label: 'Times New Roman', value: '"Times New Roman", "Liberation Serif", serif' },
  { label: 'Verdana', value: 'Verdana, "DejaVu Sans", sans-serif' },
  { label: 'Courier New', value: '"Courier New", "Liberation Mono", monospace' },
  { label: 'DejaVu Sans Mono', value: '"DejaVu Sans Mono", "DejaVu Mono", monospace' },
];

export const ZOOMS = [50, 75, 90, 100, 125, 150, 200];

/** Docs' palette, trimmed to colours that read well on the dark page. */
export const TEXT_COLORS = ['#e57373', '#ffb74d', '#fff176', '#81c784', '#4dd0e1', '#64b5f6', '#ba68c8', '#f06292', '#bdbdbd', '#ffffff'];
export const HIGHLIGHTS = ['#7a5c00', '#6b2f2f', '#2f5b33', '#1f4d66', '#4a3366', '#5c3a1e'];

const LINE_SPACINGS = [
  { label: 'Single', value: '1.2' },
  { label: '1.15', value: '1.4' },
  { label: '1.5', value: '1.8' },
  { label: 'Double', value: '2.4' },
];

interface Deps {
  editor: () => Editor;
  /** Base size of body text in px (Settings), shown when no size is set. */
  baseSize: () => number;
  zoom: () => number;
  setZoom: (z: number) => void;
  /** Runs a palette command by id (for the More menu). */
  run: (id: string) => void;
}

type Pop = { el: HTMLElement; anchor: HTMLElement };

/**
 * Slim Docs-style toolbar for the writing view. Buttons use mousedown +
 * preventDefault so the editor keeps its selection while you click.
 */
export class Toolbar {
  readonly el: HTMLElement;
  private refreshers: (() => void)[] = [];
  private pop: Pop | null = null;

  constructor(private d: Deps) {
    this.el = h('div', { class: 'toolbar', role: 'toolbar', 'aria-label': 'Formatting' });
    const ed = () => this.d.editor();
    const chain = () => ed().chain().focus();

    // Zoom
    this.el.append(
      this.select(
        'Zoom',
        ZOOMS.map((z) => ({ label: `${z}%`, value: String(z) })),
        () => String(this.d.zoom()),
        (v) => this.d.setZoom(Number(v)),
        'tb-zoom',
      ),
      this.sep(),
    );

    // Normal text / headings
    const styles = [
      { label: 'Normal text', value: 'p' },
      { label: 'Heading 1', value: '1' },
      { label: 'Heading 2', value: '2' },
      { label: 'Heading 3', value: '3' },
    ];
    this.el.append(
      this.select(
        'Styles',
        styles,
        () => {
          for (const l of [1, 2, 3]) if (ed().isActive('heading', { level: l })) return String(l);
          return 'p';
        },
        (v) => (v === 'p' ? chain().setParagraph().run() : chain().setHeading({ level: Number(v) as 1 | 2 | 3 }).run()),
        'tb-style',
      ),
      this.sep(),
    );

    // Font
    this.el.append(
      this.select(
        'Font',
        [{ label: 'Default font', value: '' }, ...TEXT_FONTS],
        () => (ed().getAttributes('textStyle').fontFamily as string) || '',
        (v) => (v ? chain().setFontFamily(v).run() : chain().unsetFontFamily().run()),
        'tb-font',
      ),
      this.sep(),
    );

    // Size: − [n] +
    const sizeInput = h('input', { class: 'tb-size', type: 'text', inputmode: 'numeric', 'aria-label': 'Font size', title: 'Font size' });
    const currentSize = () => parseInt((ed().getAttributes('textStyle').fontSize as string) || '', 10) || this.d.baseSize();
    const setSize = (n: number) => {
      n = Math.max(6, Math.min(96, Math.round(n)));
      if (n === this.d.baseSize()) chain().unsetFontSize().run();
      else chain().setFontSize(`${n}px`).run();
      this.refresh();
    };
    sizeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const n = parseInt(sizeInput.value, 10);
        if (n) setSize(n);
        else ed().view.focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        ed().view.focus();
      }
    });
    sizeInput.addEventListener('blur', () => (sizeInput.value = String(currentSize())));
    this.refreshers.push(() => {
      if (document.activeElement !== sizeInput) sizeInput.value = String(currentSize());
    });
    this.el.append(
      this.button('Decrease font size (Ctrl+Shift+,)', icon('minus', 16), () => setSize(currentSize() - 1)),
      sizeInput,
      this.button('Increase font size (Ctrl+Shift+.)', icon('plus', 16), () => setSize(currentSize() + 1)),
      this.sep(),
    );

    // B I U, text colour, highlight
    const colorBar = h('span', { class: 'tb-colorbar' });
    const markBar = h('span', { class: 'tb-colorbar' });
    this.refreshers.push(() => {
      colorBar.style.background = (ed().getAttributes('textStyle').color as string) || 'var(--text)';
      markBar.style.background = (ed().getAttributes('highlight').color as string) || 'transparent';
    });
    this.el.append(
      this.toggle('Bold (Ctrl+B)', h('b', {}, 'B'), () => ed().isActive('bold'), () => chain().toggleBold().run()),
      this.toggle('Italic (Ctrl+I)', h('i', {}, 'I'), () => ed().isActive('italic'), () => chain().toggleItalic().run()),
      this.toggle('Underline (Ctrl+U)', h('u', {}, 'U'), () => ed().isActive('underline'), () => chain().toggleUnderline().run()),
      this.popButton('Text color', h('span', { class: 'tb-a' }, 'A', colorBar), (close) =>
        this.swatches(TEXT_COLORS, 'Default', (c) => (close(), c ? chain().setColor(c).run() : chain().unsetColor().run())),
      ),
      this.popButton('Highlight color', h('span', { class: 'tb-a' }, icon('highlighter', 16), markBar), (close) =>
        this.swatches(HIGHLIGHTS, 'None', (c) => (close(), c ? chain().setHighlight({ color: c }).run() : chain().unsetHighlight().run())),
      ),
      this.sep(),
    );

    // Align, line spacing
    const aligns = [
      { v: 'left', label: 'Left align (Ctrl+Shift+L)' },
      { v: 'center', label: 'Center align (Ctrl+Shift+E)' },
      { v: 'right', label: 'Right align (Ctrl+Shift+R)' },
      { v: 'justify', label: 'Justify (Ctrl+Shift+J)' },
    ];
    const alignIcon = h('span', { class: 'tb-icon' }, icon('alignLeft', 18));
    this.refreshers.push(() => {
      const cur = aligns.find((a) => a.v !== 'left' && ed().isActive({ textAlign: a.v }))?.v ?? 'left';
      alignIcon.replaceChildren(icon(alignName(cur), 18));
    });
    this.el.append(
      this.popButton('Align', h('span', { class: 'tb-dd' }, alignIcon, icon('arrowDown', 12)), (close) => {
        const row = h('div', { class: 'tb-row' });
        for (const a of aligns)
          row.append(this.button(a.label, icon(alignName(a.v), 18), () => (close(), chain().setTextAlign(a.v).run()), ed().isActive({ textAlign: a.v }) || (a.v === 'left' && !aligns.some((x) => x.v !== 'left' && ed().isActive({ textAlign: x.v })))));
        return row;
      }),
      this.popButton('Line spacing', icon('lineSpacing', 18), (close) => {
        const list = h('div', { class: 'tb-list' });
        const cur = (ed().getAttributes('paragraph').lineHeight ?? ed().getAttributes('heading').lineHeight) as string | null;
        list.append(
          this.listItem('Default', !cur, () => (close(), chain().setBlockLineHeight(null).run())),
          ...LINE_SPACINGS.map((s) => this.listItem(s.label, cur === s.value, () => (close(), chain().setBlockLineHeight(s.value).run()))),
        );
        return list;
      }),
      this.sep(),
    );

    // Lists
    this.el.append(
      this.toggle('Checklist (Ctrl+Shift+9)', icon('checklist', 18), () => ed().isActive('taskList'), () => chain().toggleTaskList().run()),
      this.toggle('Bulleted list (Ctrl+Shift+8)', icon('bullets', 18), () => ed().isActive('bulletList'), () => chain().toggleBulletList().run()),
      this.toggle('Numbered list (Ctrl+Shift+7)', icon('numbers', 18), () => ed().isActive('orderedList'), () => chain().toggleOrderedList().run()),
      this.sep(),
    );

    // More
    const more: { label: string; run: () => void }[] = [
      { label: 'Strikethrough   Alt+Shift+5', run: () => chain().toggleStrike().run() },
      { label: 'Inline code', run: () => chain().toggleCode().run() },
      { label: 'Quote', run: () => chain().toggleBlockquote().run() },
      { label: 'Code block', run: () => chain().toggleCodeBlock().run() },
      { label: 'Horizontal line', run: () => chain().setHorizontalRule().run() },
      { label: 'Link   Ctrl+K', run: () => this.d.run('link') },
      { label: 'Clear formatting   Ctrl+\\', run: () => chain().unsetAllMarks().clearNodes().setTextAlign('left').setBlockLineHeight(null).run() },
    ];
    this.el.append(
      this.popButton('More', icon('more', 18), (close) => {
        const list = h('div', { class: 'tb-list' });
        list.append(...more.map((m) => this.listItem(m.label, false, () => (close(), m.run()))));
        return list;
      }),
    );

    document.addEventListener('mousedown', (e) => {
      if (this.pop && !this.pop.el.contains(e.target as Node) && !this.pop.anchor.contains(e.target as Node)) this.closePop();
    });
    document.addEventListener('keydown', (e) => {
      if (this.pop && e.key === 'Escape') {
        e.stopPropagation();
        this.closePop();
        this.d.editor().view.focus();
      }
    }, true);
  }

  /** Re-read the selection's formatting (call on selection and doc changes). */
  refresh() {
    for (const r of this.refreshers) r();
  }

  private sep() {
    return h('span', { class: 'tb-sep' });
  }

  private button(title: string, body: Node | string, run: () => void, on = false) {
    const b = h('button', { class: `tb-btn${on ? ' on' : ''}`, title, 'aria-label': title, type: 'button' }, body);
    b.addEventListener('mousedown', (e) => {
      e.preventDefault();
      run();
      this.refresh();
    });
    return b;
  }

  private toggle(title: string, body: Node | string, active: () => boolean, run: () => void) {
    const b = this.button(title, body, run);
    b.setAttribute('aria-pressed', 'false');
    this.refreshers.push(() => {
      const on = active();
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    return b;
  }

  /** A Docs-style dropdown (our own menu, so it looks the same on Linux and Windows). */
  private select(label: string, options: { label: string; value: string }[], current: () => string, onPick: (v: string) => void, cls: string) {
    const text = h('span', { class: 'tb-select-text' });
    const btn = this.popButton(label, h('span', { class: 'tb-dd' }, text, icon('arrowDown', 12)), (close) => {
      const cur = current();
      const list = h('div', { class: 'tb-list' });
      for (const o of options) {
        const item = this.listItem(o.label, o.value === cur, () => {
          close();
          onPick(o.value);
          this.d.editor().view.focus();
        });
        item.dataset.value = o.value;
        if (cls === 'tb-font' && o.value) item.style.fontFamily = o.value;
        list.append(item);
      }
      return list;
    });
    btn.classList.add('tb-select', cls);
    this.refreshers.push(() => {
      const v = current();
      btn.dataset.value = v;
      text.textContent = options.find((o) => o.value === v)?.label ?? v.split(',')[0].replace(/"/g, '');
    });
    return btn;
  }

  private popButton(title: string, body: Node, build: (close: () => void) => HTMLElement) {
    const b = h('button', { class: 'tb-btn', title, 'aria-label': title, 'aria-haspopup': 'true', type: 'button' }, body);
    b.addEventListener('mousedown', (e) => {
      e.preventDefault();
      if (this.pop?.anchor === b) return this.closePop();
      this.closePop();
      const el = h('div', { class: 'tb-pop', role: 'menu', 'aria-label': title }, build(() => this.closePop()));
      document.body.append(el);
      const r = b.getBoundingClientRect();
      const w = el.getBoundingClientRect().width;
      el.style.top = `${r.bottom + 6}px`;
      el.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left))}px`;
      this.pop = { el, anchor: b };
      b.classList.add('open');
    });
    return b;
  }

  private closePop() {
    this.pop?.el.remove();
    this.pop?.anchor.classList.remove('open');
    this.pop = null;
  }

  private swatches(colors: string[], noneLabel: string, pick: (c: string | null) => void) {
    const wrap = h('div', { class: 'tb-swatches' });
    wrap.append(this.listItem(noneLabel, false, () => pick(null)));
    const grid = h('div', { class: 'tb-grid' });
    for (const c of colors) {
      const s = h('button', { class: 'tb-swatch', title: c, 'aria-label': c, type: 'button', style: `background:${c}` });
      s.addEventListener('mousedown', (e) => (e.preventDefault(), pick(c), this.refresh()));
      grid.append(s);
    }
    wrap.append(grid);
    return wrap;
  }

  private listItem(label: string, on: boolean, run: () => void) {
    const b = h('button', { class: `tb-item${on ? ' on' : ''}`, type: 'button', role: 'menuitem' }, label);
    b.addEventListener('mousedown', (e) => (e.preventDefault(), run(), this.refresh()));
    return b;
  }
}

function alignName(v: string) {
  return v === 'center' ? 'alignCenter' : v === 'right' ? 'alignRight' : v === 'justify' ? 'alignJustify' : 'alignLeft';
}
