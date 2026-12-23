import { describe, it, expect, afterEach, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import { buildExtensions } from '../src/editor/extensions';
import { cleanPastedHtml, clipboardPictures, mayHidePicture } from '../src/editor/images';
import { Pictures, pictureCandidates, relinkPictures } from '../src/images';
import { previewText } from '../src/ui/home';

const editors: Editor[] = [];
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

const source = { add: vi.fn(() => 'images/new.png'), load: async (s: string) => s, fromSystem: vi.fn(async (): Promise<Blob[] | null> => []), relink: (s: string) => `../${s}` };
function mk(md = '') {
  const e = new Editor({ element: document.createElement('div'), extensions: buildExtensions({ pictures: source }), content: md, contentType: 'markdown' } as any);
  editors.push(e);
  return e;
}
const roundTrip = (md: string) => mk(md).getMarkdown().trim();
const png = () => new File([new Uint8Array([1, 2, 3])], 'image.png', { type: 'image/png' });
const clip = (files: File[], html = '', other: Record<string, string> = {}) =>
  ({ files, getData: (t: string) => (t === 'text/html' ? html : (other[t] ?? '')) }) as unknown as DataTransfer;
const paste = (e: Editor, clipboardData: DataTransfer) => {
  const event = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData });
  e.view.dom.dispatchEvent(event);
  return event.defaultPrevented;
};

describe('pictures in Markdown', () => {
  it.each([
    '![](images/a.png)',
    'before ![a cat](images/a.png) after',
    '![](images/a.png)\n\n![](images/b.png)',
    '- one ![](images/a.png)\n- two',
    '- [ ] ![](images/a.png)',
    '> ![](images/a.png)',
    '![x](https://example.com/a.png "Title")',
    '![x](<my pics/a (1).png>)',
    '![](my%20pics/a.png)',
    '![a \\[b\\]](images/a.png)',
    'text <img src="images/a.png" width="300"> more',
    '<img src="images/a.png" alt="x" width="300" height="20">',
  ])('keeps %s', (md) => {
    expect(roundTrip(md)).toBe(md);
  });

  it('survives in a styled paragraph', () => {
    const e = mk('hi ![](images/a.png)');
    e.chain().setTextSelection(1).setTextAlign('center').run();
    const back = mk(e.getMarkdown());
    expect(back.getJSON().content![0].content![1]).toMatchObject({ type: 'image', attrs: { src: 'images/a.png' } });
    expect(back.getMarkdown()).toBe(e.getMarkdown());
  });
});

describe('pasting pictures', () => {
  it('puts the picture at the cursor, and undo takes it out', () => {
    const e = mk('one two');
    e.commands.setTextSelection(5);
    expect(paste(e, clip([png()]))).toBe(true);
    expect(e.getMarkdown().trim()).toBe('one ![](images/new.png)two');
    e.commands.undo();
    expect(e.getMarkdown().trim()).toBe('one two');
  });

  it('takes the picture from "Copy image", but the text from Word or Excel', () => {
    expect(clipboardPictures(clip([png()], '<meta charset="utf-8"><img src="https://x.y/a.png">'))).toHaveLength(1);
    expect(clipboardPictures(clip([png()], '<table><tr><td>42</td></tr></table>'))).toHaveLength(0);
    expect(clipboardPictures(clip([new File(['x'], 'a.pdf', { type: 'application/pdf' })]))).toHaveLength(0);
  });

  it('asks the system when the webview hides the picture (Linux)', async () => {
    const e = mk('');
    source.fromSystem.mockResolvedValueOnce([png()]);
    paste(e, clip([]));
    await vi.waitFor(() => expect(e.getMarkdown().trim()).toBe('![](images/new.png)'));
    // Not a picture after all: the ordinary paste still happens.
    const f = mk('');
    paste(f, clip([], '', { 'text/uri-list': 'file:///a.pdf', 'text/plain': '/a.pdf' }));
    await vi.waitFor(() => expect(f.getMarkdown().trim()).toBe('/a.pdf'));
    // The note was closed meanwhile: nothing lands in the next one.
    const g = mk('');
    source.fromSystem.mockResolvedValueOnce(null);
    paste(g, clip([]));
    await new Promise((r) => setTimeout(r));
    expect(g.isEmpty).toBe(true);
  });

  it('leaves ordinary text pastes alone', () => {
    expect(mayHidePicture(clip([], '', { 'text/plain': 'hello' }))).toBe(false);
    expect(mayHidePicture(clip([], '<p>hello <img src="https://x.y/a.png"></p>'))).toBe(false);
    expect(mayHidePicture(clip([], '<p data-pm-slice="0 0 []"><img src="images/a.png"></p>'))).toBe(false);
    expect(mayHidePicture(clip([], '<img src="https://x.y/a.png">'))).toBe(true);
  });

  it('saves embedded pictures, keeps web ones, drops unreachable ones', () => {
    source.add.mockClear();
    const out = cleanPastedHtml(
      '<p>a<img src="data:image/png;base64,AAAA"><img src="https://x.y/b.png"><img src="file:///tmp/c.png"><img src="blob:z"></p>',
      source,
    );
    expect(source.add).toHaveBeenCalledTimes(1);
    expect(out).toBe('<p>a<img src="images/new.png"><img src="https://x.y/b.png"></p>');
    expect(cleanPastedHtml('<p data-pm-slice="1 1 []"><img src="images/a.png"></p>', source)).toContain('src="../images/a.png"');
  });
});

describe('where pictures live', () => {
  it('resolves links from the note, falling back to images/', () => {
    expect(pictureCandidates('images/a.png', 'Note.md')).toEqual(['images/a.png']);
    expect(pictureCandidates('../images/a.png', 'Work/Note.md')).toEqual(['images/a.png']);
    expect(pictureCandidates('images/a.png', 'Work/Note.md')).toEqual(['Work/images/a.png', 'images/a.png']);
    expect(pictureCandidates('my%20pics/a.png', 'Note.md')).toEqual(['my pics/a.png', 'images/a.png']);
    expect(pictureCandidates('../../etc/a.png', 'Note.md')).toEqual(['images/a.png']);
    expect(pictureCandidates('https://x.y/a.png', 'Note.md')).toBeNull();
  });

  it('fixes links when a note moves', () => {
    expect(relinkPictures('![](images/a.png) [x](images.md)', 'N.md', 'Work/N.md')).toBe('![](../images/a.png) [x](images.md)');
    expect(relinkPictures('<img src="../images/a.png">', 'Work/N.md', 'N.md')).toBe('<img src="images/a.png">');
    expect(relinkPictures('![](images/a.png)', 'A/N.md', 'B/N.md')).toBe('![](images/a.png)');
  });

  it('shows a picture while it is still saving, and reports a failed save', async () => {
    let finish!: () => void;
    const onError = vi.fn();
    const backend = { writeImage: vi.fn(() => new Promise<void>((r) => (finish = r))), readImage: vi.fn(async () => 'data:disk'), clipboardPictures: async () => [] };
    const p = new Pictures(backend, () => 'Work/N.md', onError);
    const src = p.add(png());
    expect(src).toMatch(/^\.\.\/images\/image-\d{4}-\d\d-\d\d-\d{6}-[0-9a-f]{6}\.png$/);
    const shown = p.load(src);
    await vi.waitFor(() => expect(backend.writeImage).toHaveBeenCalledWith(src.slice(3), 'AQID'));
    finish();
    expect(await shown).toBe('data:image/png;base64,AQID');
    await p.settled();
    expect(onError).not.toHaveBeenCalled();

    backend.writeImage.mockRejectedValueOnce(new Error('disk full'));
    const bad = p.add(png());
    await p.settled();
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(bad, expect.any(Error)));
  });

  it('tiles never show link syntax', () => {
    expect(previewText('a ![](images/x_y.png)\n![cat](images/b.png)\n![](images/cut')).toBe('a Picture\ncat\nPicture');
  });
});
