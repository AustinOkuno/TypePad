import Image from '@tiptap/extension-image';
import type { JSONContent } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Fragment, Slice } from '@tiptap/pm/model';

/** Where pasted pictures go and where shown ones come from (see `src/images.ts`). */
export interface PictureSource {
  /** Start saving a picture; returns the link to put in the note right away. */
  add(blob: Blob): string;
  /** A URL the webview can show for a link found in a note. Rejects if it's missing. */
  load(src: string): Promise<string>;
  /** Pictures the paste event left out (the Linux webview does). Null if the note was closed meanwhile. */
  fromSystem(): Promise<Blob[] | null>;
  /** Adjust a link copied from another TypePad note to the open one. */
  relink(src: string): string;
}

export const PICTURE_EXTS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
  'image/svg+xml': 'svg',
};

/** `![alt](src "title")`, or an `<img>` tag when it has a size (Markdown can't say that). */
export function pictureMarkdown(attrs: Record<string, unknown>): string {
  const [src, alt, title] = [attrs.src, attrs.alt, attrs.title].map((v) => String(v ?? ''));
  if (attrs.width || attrs.height) {
    const esc = (v: unknown) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/\n/g, ' ');
    const parts = ['src', 'alt', 'title', 'width', 'height'].filter((k) => attrs[k]).map((k) => `${k}="${esc(attrs[k])}"`);
    return `<img ${parts.join(' ')}>`;
  }
  const url = /[\s()<>]/.test(src) ? `<${src.replace(/[<>\n]/g, encodeURIComponent)}>` : src;
  const label = alt.replace(/\s*\n\s*/g, ' ').replace(/[[\]\\]/g, '\\$&');
  return `![${label}](${url}${title ? ` "${title.replace(/["\\]/g, '\\$&')}"` : ''})`;
}

export function dataUrlToBlob(url: string): Blob | null {
  const m = /^data:([^;,]+);base64,(.*)$/is.exec(url);
  if (!m || !PICTURE_EXTS[m[1].toLowerCase()]) return null;
  try {
    const bytes = Uint8Array.from(atob(m[2].replace(/\s/g, '')), (c) => c.charCodeAt(0));
    return new Blob([bytes], { type: m[1].toLowerCase() });
  } catch {
    return null;
  }
}

/** Web links stay links, embedded pictures become files, unreachable ones are dropped. */
export function cleanPastedHtml(html: string, source: PictureSource): string {
  if (!/<img\b/i.test(html)) return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const ours = !!doc.querySelector('[data-pm-slice]');
  for (const img of doc.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? '';
    if (/^https?:/i.test(src)) continue;
    const blob = /^data:/i.test(src) ? dataUrlToBlob(src) : null;
    if (blob) img.setAttribute('src', source.add(blob));
    else if (ours && !/^(data|blob|file):/i.test(src)) img.setAttribute('src', source.relink(src));
    else img.remove(); // file:///tmp/… from an office app, blob: from a web page
  }
  return doc.body.innerHTML;
}

/** The pictures on the clipboard, unless they only accompany real text (Word and Excel add a snapshot). */
export function clipboardPictures(data: DataTransfer): File[] {
  const files = Array.from(data.files ?? []).filter((f) => PICTURE_EXTS[f.type]);
  if (!files.length) return [];
  const html = data.getData('text/html');
  const text = html && new DOMParser().parseFromString(html, 'text/html').body.textContent;
  return text && text.trim() ? [] : files;
}

/** Could the system clipboard hold a picture this paste event doesn't show? */
export function mayHidePicture(data: DataTransfer): boolean {
  const html = data.getData('text/html');
  if (html) {
    // "Copy image" in a browser: just an <img>. Our own copies already link to a file.
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return !!doc.querySelector('img') && !doc.querySelector('[data-pm-slice]') && !doc.body.textContent!.trim();
  }
  return /^file:/im.test(data.getData('text/uri-list')) || !data.getData('text/plain');
}

const noSource: PictureSource = {
  add: () => '',
  load: async (src) => src,
  fromSystem: async () => [],
  relink: (src) => src,
};

/** Pictures in the text, as in Docs' "In line" mode. Paste one with Ctrl+V. */
export const Pictures = Image.extend<{ source: PictureSource } & Record<string, any>>({
  // Before Markdown paste and link paste, which look at the clipboard's text.
  priority: 200,

  addOptions() {
    return { ...this.parent?.(), inline: true, allowBase64: true, source: noSource };
  },

  renderMarkdown: (node: JSONContent) => pictureMarkdown(node.attrs ?? {}),

  addNodeView() {
    const { source } = this.options;
    return ({ node }) => {
      const dom = document.createElement('span');
      dom.className = 'picture';
      const img = document.createElement('img');
      img.alt = node.attrs.alt ?? '';
      if (node.attrs.title) img.title = node.attrs.title;
      for (const k of ['width', 'height']) if (node.attrs[k]) img.setAttribute(k, node.attrs[k]);
      dom.append(img);
      const src = String(node.attrs.src ?? '');
      const missing = () => {
        dom.classList.add('missing');
        dom.textContent = `Picture not found: ${node.attrs.alt || src.split('/').pop()}`;
        dom.title = src.slice(0, 300);
      };
      img.addEventListener('error', missing);
      source.load(src).then((url) => (img.src = url), missing);
      return { dom };
    };
  },

  addProseMirrorPlugins() {
    const { source } = this.options;
    return [
      ...(this.parent?.() ?? []),
      new Plugin({
        key: new PluginKey('picturePaste'),
        props: {
          transformPastedHTML: (html) => cleanPastedHtml(html, source),
          handleDOMEvents: {
            // Ahead of ProseMirror's own paste, which would first read the HTML that comes along.
            paste: (view, event) => {
              const data = event.clipboardData;
              if (!data || !view.editable || view.state.selection.$from.parent.type.spec.code) return false;
              const insert = (blobs: Blob[]) => {
                const nodes = blobs.map((b) => this.type.create({ src: source.add(b) }));
                view.dispatch(view.state.tr.replaceSelection(new Slice(Fragment.from(nodes), 0, 0)).scrollIntoView());
              };
              const files = clipboardPictures(data);
              if (!files.length && !mayHidePicture(data)) return false;
              event.preventDefault();
              if (files.length) {
                insert(files);
                return true;
              }
              // The event's data is gone once this handler returns, so read it now.
              const html = data.getData('text/html');
              const text = data.getData('text/plain') || data.getData('text/uri-list');
              void source.fromSystem().then((blobs) => {
                if (!blobs || view.isDestroyed) return;
                if (blobs.length) insert(blobs);
                else if (html) view.pasteHTML(html);
                else if (text) view.pasteText(text);
              });
              return true;
            },
          },
        },
      }),
    ];
  },
});
