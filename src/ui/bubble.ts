import type { Editor } from '@tiptap/core';
import { h } from './dom';

interface Btn {
  label: string;
  title: string;
  style?: string;
  active: (e: Editor) => boolean;
  run: (e: Editor) => void;
}

/**
 * A small formatting bubble that appears only while text is selected,
 * so the page stays clean the rest of the time.
 */
export class Bubble {
  readonly el: HTMLElement;
  private buttons: { btn: Btn; el: HTMLButtonElement }[] = [];
  private mouseDown = false;

  constructor(private getEditor: () => Editor, onLink: () => void) {
    const defs: (Btn | 'sep')[] = [
      { label: 'B', title: 'Bold (Ctrl+B)', style: 'font-weight:700', active: (e) => e.isActive('bold'), run: (e) => e.chain().focus().toggleBold().run() },
      { label: 'I', title: 'Italic (Ctrl+I)', style: 'font-style:italic', active: (e) => e.isActive('italic'), run: (e) => e.chain().focus().toggleItalic().run() },
      { label: 'U', title: 'Underline (Ctrl+U)', style: 'text-decoration:underline', active: (e) => e.isActive('underline'), run: (e) => e.chain().focus().toggleUnderline().run() },
      { label: 'S', title: 'Strikethrough (Alt+Shift+5)', style: 'text-decoration:line-through', active: (e) => e.isActive('strike'), run: (e) => e.chain().focus().toggleStrike().run() },
      { label: '</>', title: 'Inline code', active: (e) => e.isActive('code'), run: (e) => e.chain().focus().toggleCode().run() },
      { label: '🔗', title: 'Link (Ctrl+K)', active: (e) => e.isActive('link'), run: () => onLink() },
      'sep',
      { label: 'H1', title: 'Heading 1 (Ctrl+Alt+1)', active: (e) => e.isActive('heading', { level: 1 }), run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run() },
      { label: 'H2', title: 'Heading 2 (Ctrl+Alt+2)', active: (e) => e.isActive('heading', { level: 2 }), run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run() },
      { label: '•', title: 'Bulleted list (Ctrl+Shift+8)', active: (e) => e.isActive('bulletList'), run: (e) => e.chain().focus().toggleBulletList().run() },
      { label: '1.', title: 'Numbered list (Ctrl+Shift+7)', active: (e) => e.isActive('orderedList'), run: (e) => e.chain().focus().toggleOrderedList().run() },
      { label: '☐', title: 'Checklist (Ctrl+Shift+9)', active: (e) => e.isActive('taskList'), run: (e) => e.chain().focus().toggleTaskList().run() },
    ];
    this.el = h('div', { class: 'bubble', hidden: true, role: 'toolbar', 'aria-label': 'Formatting' });
    for (const d of defs) {
      if (d === 'sep') {
        this.el.append(h('span', { class: 'sep' }));
        continue;
      }
      const el = h('button', { title: d.title, 'aria-label': d.title, style: d.style ?? '' }, d.label);
      // mousedown + preventDefault keeps the editor selection intact.
      el.addEventListener('mousedown', (ev) => (ev.preventDefault(), d.run(this.getEditor()), this.update()));
      this.buttons.push({ btn: d, el });
      this.el.append(el);
    }
    document.addEventListener('mousedown', () => (this.mouseDown = true));
    document.addEventListener('mouseup', () => {
      this.mouseDown = false;
      setTimeout(() => this.update());
    });
  }

  update() {
    const ed = this.getEditor();
    const { empty, from, to } = ed.state.selection;
    if (empty || !ed.isFocused || this.mouseDown || ed.isActive('codeBlock')) {
      this.el.hidden = true;
      return;
    }
    for (const { btn, el } of this.buttons) el.classList.toggle('on', btn.active(ed));
    this.el.hidden = false;
    const start = ed.view.coordsAtPos(from);
    const end = ed.view.coordsAtPos(to);
    const r = this.el.getBoundingClientRect();
    const mid = (Math.min(start.left, end.left) + Math.max(start.right, end.right)) / 2;
    let top = start.top - r.height - 8;
    if (top < 8) top = end.bottom + 8;
    this.el.style.top = `${top}px`;
    this.el.style.left = `${Math.max(8, Math.min(innerWidth - r.width - 8, mid - r.width / 2))}px`;
  }

  hide() {
    this.el.hidden = true;
  }
}
