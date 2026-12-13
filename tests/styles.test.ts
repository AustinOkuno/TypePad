import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { buildExtensions } from '../src/editor/extensions';

let editors: Editor[] = [];
afterEach(() => {
  editors.forEach((e) => e.destroy());
  editors = [];
});
function mk(md = '') {
  const e = new Editor({ element: document.createElement('div'), extensions: buildExtensions(), content: md, contentType: 'markdown' } as any);
  editors.push(e);
  return e;
}
const roundTrip = (md: string) => mk(md).getMarkdown();

describe('Docs formatting saved in Markdown', () => {
  it('plain notes stay plain Markdown', () => {
    expect(roundTrip('# Hi\n\nSome **bold** text.\n\n- a\n- b').trim()).toBe('# Hi\n\nSome **bold** text.\n\n- a\n- b');
  });

  it('colour, size and font round-trip as an HTML paragraph', () => {
    const e = mk('hello world');
    e.chain().setTextSelection({ from: 7, to: 12 }).setColor('#e57373').setFontSize('20px').setFontFamily('Georgia').run();
    const md = e.getMarkdown().trim();
    expect(md.startsWith('<p>hello <span style=')).toBe(true);
    const back = mk(md);
    expect(back.getMarkdown().trim()).toBe(md);
    const mark = back.getJSON().content![0].content![1].marks![0];
    expect(mark.attrs).toMatchObject({ color: '#e57373', fontSize: '20px', fontFamily: 'Georgia' });
  });

  it('bold inside a coloured paragraph survives', () => {
    const e = mk('a **b** c');
    e.chain().setTextSelection({ from: 1, to: 2 }).setColor('#ff0000').run();
    const back = mk(e.getMarkdown());
    expect(back.getHTML()).toContain('<strong>b</strong>');
    expect(back.getHTML()).toContain('color: #ff0000');
  });

  it('alignment and line spacing on paragraphs and headings', () => {
    const e = mk('# Title\n\nbody');
    e.chain().setTextSelection(2).setTextAlign('center').setTextSelection(9).setBlockLineHeight('2').setTextAlign('right').run();
    const md = e.getMarkdown();
    const back = mk(md);
    const [h, p] = back.getJSON().content!;
    expect(h.attrs).toMatchObject({ level: 1, textAlign: 'center' });
    expect(p.attrs).toMatchObject({ textAlign: 'right', lineHeight: '2' });
    expect(back.getMarkdown()).toBe(md);
  });

  it('highlight colour round-trips; plain highlight stays ==text==', () => {
    const e = mk('mark me');
    e.chain().setTextSelection({ from: 1, to: 5 }).setHighlight({ color: '#fff59d' }).run();
    const back = mk(e.getMarkdown());
    expect(back.getJSON().content![0].content![0].marks![0]).toMatchObject({ type: 'highlight', attrs: { color: '#fff59d' } });
    expect(roundTrip('==plain==').trim()).toBe('==plain==');
  });

  it('styled text inside a list item round-trips', () => {
    const e = mk('- one\n- two');
    e.chain().setTextSelection({ from: 3, to: 6 }).setColor('#64b5f6').run();
    const md = e.getMarkdown();
    const back = mk(md);
    expect(back.getJSON().content![0].type).toBe('bulletList');
    expect(back.getHTML()).toContain('color: #64b5f6');
    expect(back.getMarkdown()).toBe(md);
  });
});
