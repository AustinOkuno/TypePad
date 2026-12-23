import type { Backend } from './backend';
import { basename, dirname, join } from './backend/paths';
import { PICTURE_EXTS, dataUrlToBlob, type PictureSource } from './editor/images';

/** Pasted pictures live here, in the notes folder, so they sync with the notes. */
export const IMAGES_DIR = 'images';

/** How a note at `notePath` links to the images folder: `images/` or `../images/`. */
export function imagesPrefix(notePath: string): string {
  return '../'.repeat(notePath.split('/').length - 1) + `${IMAGES_DIR}/`;
}

/** Fix a note's picture links after it moved to a folder at another depth. */
export function relinkPictures(md: string, from: string, to: string): string {
  const [a, b] = [imagesPrefix(from), imagesPrefix(to)];
  if (a === b) return md;
  for (const before of ['](', '](<', 'src="']) md = md.split(before + a).join(before + b);
  return md;
}

/** Notes-folder paths a link may mean, best first. Null for web and embedded pictures. */
export function pictureCandidates(src: string, notePath: string): string[] | null {
  if (/^(https?|data|blob):/i.test(src)) return null;
  let rel = src;
  try {
    rel = decodeURIComponent(src);
  } catch {
    // A stray % in a file name: use it as written.
  }
  const parts: string[] = dirname(notePath).split('/').filter(Boolean);
  let inside = !/^([a-z][a-z0-9+.-]*:|\/)/i.test(rel);
  for (const p of rel.replace(/\\/g, '/').split('/')) {
    if (p === '..') inside = parts.pop() !== undefined && inside;
    else if (p && p !== '.') parts.push(p);
  }
  // Moved in a file manager, the note's link is off but the picture is still in images/.
  return [...new Set([...(inside ? [parts.join('/')] : []), join(IMAGES_DIR, basename(rel))])];
}

function pictureName(type: string, now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const day = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
  const time = p(now.getHours()) + p(now.getMinutes()) + p(now.getSeconds());
  // The random end keeps two pictures pasted at once, or on two computers, apart.
  const id = Array.from(crypto.getRandomValues(new Uint8Array(3)), (b) => b.toString(16).padStart(2, '0')).join('');
  return `image-${day}-${time}-${id}.${PICTURE_EXTS[type] ?? 'png'}`;
}

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Saves pasted pictures and loads the ones a note links to. */
export class Pictures implements PictureSource {
  /** Pictures still being written, by path, so they show at once. */
  private pending = new Map<string, Promise<string>>();

  constructor(
    private backend: Pick<Backend, 'readImage' | 'writeImage' | 'clipboardPictures'>,
    private notePath: () => string,
    private onError: (src: string, err: unknown) => void,
  ) {}

  add(blob: Blob): string {
    const name = pictureName(blob.type);
    const path = join(IMAGES_DIR, name);
    const src = imagesPrefix(this.notePath()) + name;
    const saving = toDataUrl(blob).then(async (url) => {
      await this.backend.writeImage(path, url.slice(url.indexOf(',') + 1));
      return url;
    });
    this.pending.set(path, saving);
    saving.catch((err) => this.onError(src, err)).finally(() => this.pending.delete(path));
    return src;
  }

  async load(src: string): Promise<string> {
    const paths = pictureCandidates(src, this.notePath());
    if (!paths) return src;
    let error: unknown;
    for (const path of paths) {
      try {
        return await (this.pending.get(path) ?? this.backend.readImage(path));
      } catch (err) {
        error = err;
      }
    }
    throw error;
  }

  async fromSystem(): Promise<Blob[] | null> {
    const note = this.notePath();
    const urls = await this.backend.clipboardPictures().catch((err) => (console.error('clipboard', err), []));
    if (this.notePath() !== note) return null;
    return urls.map(dataUrlToBlob).filter((b) => b !== null);
  }

  relink(src: string): string {
    const m = /^(?:\.\.\/)*images\/([^/]+)$/.exec(src);
    return m ? imagesPrefix(this.notePath()) + m[1] : src;
  }

  /** Resolves once every pasted picture is on disk (or has failed). */
  async settled(): Promise<void> {
    await Promise.allSettled(this.pending.values());
  }
}
