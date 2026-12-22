/** One look: Graphite (dark). Austin picked it over the other themes. */
export type ThemeName = 'dark';

export interface Settings {
  theme: ThemeName;
  fontFamily: string;
  fontSize: number; // px
  lineWidth: 'narrow' | 'medium' | 'wide' | 'full';
  lineHeight: number;
  /** Page zoom in the writing view, percent (Docs' zoom box). */
  zoom: number;
  spellcheck: boolean;
  autocorrect: boolean;
  /** Personal dictionary: words added with right-click > Add to dictionary. */
  customWords: string[];
  smartTyping: boolean;
  /** How the files screen shows folders and notes. */
  homeLayout: 'grid' | 'list';
  /** Folder the files screen was last showing ('' = top). */
  lastFolder: string;
  notesDir: string; // empty = default (~/Documents/TypePad)
  /** Notes folder that last had notes in it: if it is later empty or gone, the folder was moved. */
  notesSeen: string;
  lastOpened: string;
  /** Notes pinned to the top of their folder, in pin order. */
  pinned: string[];
  /** Files screen order. A new key (was `sortBy`), so everyone starts on last edited. */
  homeSort: 'name' | 'modified';
  /** Minutes between automatic syncs; 0 = only on open, focus and quit. */
  syncInterval: number;
}

export const FONT_CHOICES: { label: string; value: string }[] = [
  // "DejaVu Mono" is the copy bundled with the app (Windows has no DejaVu).
  { label: 'DejaVu Sans Mono', value: '"DejaVu Sans Mono", "DejaVu Mono", monospace' },
  { label: 'DejaVu Sans', value: '"DejaVu Sans", sans-serif' },
  { label: 'DejaVu Serif', value: '"DejaVu Serif", serif' },
  { label: 'Ubuntu', value: 'Ubuntu, "DejaVu Sans", sans-serif' },
  { label: 'Noto Sans', value: '"Noto Sans", "DejaVu Sans", sans-serif' },
  { label: 'Noto Serif', value: '"Noto Serif", "DejaVu Serif", serif' },
  { label: 'Liberation Mono', value: '"Liberation Mono", monospace' },
  { label: 'System UI', value: 'system-ui, sans-serif' },
];

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  fontFamily: FONT_CHOICES[0].value,
  fontSize: 16,
  lineWidth: 'medium',
  lineHeight: 1.7,
  zoom: 100,
  spellcheck: true,
  autocorrect: true,
  customWords: [],
  smartTyping: true,
  homeLayout: 'grid',
  lastFolder: '',
  notesDir: '',
  notesSeen: '',
  lastOpened: '',
  pinned: [],
  homeSort: 'modified',
  syncInterval: 5,
};

const WIDTHS: Record<Settings['lineWidth'], string> = {
  narrow: '600px',
  medium: '760px',
  wide: '960px',
  full: '100%',
};

/** Merge stored values over defaults, ignoring anything of the wrong type. */
export function normalizeSettings(raw: Record<string, unknown>): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS, customWords: [], pinned: [] };
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    const v = raw[key];
    const def = DEFAULT_SETTINGS[key];
    if (v === undefined) continue;
    if (Array.isArray(def) ? Array.isArray(v) : typeof v === typeof def) {
      (out as unknown as Record<string, unknown>)[key] = v;
    }
  }
  // Settings saved before the bundled font existed.
  if (out.fontFamily === '"DejaVu Sans Mono", monospace') out.fontFamily = FONT_CHOICES[0].value;
  out.fontSize = Math.min(32, Math.max(10, Math.round(out.fontSize)));
  out.zoom = Math.min(200, Math.max(50, Math.round(out.zoom)));
  out.theme = 'dark'; // older versions had more themes
  if (out.homeLayout !== 'grid' && out.homeLayout !== 'list') out.homeLayout = 'grid';
  out.syncInterval = Math.min(240, Math.max(0, Math.round(out.syncInterval)));
  if (out.homeSort !== 'name' && out.homeSort !== 'modified') out.homeSort = 'modified';
  out.pinned = out.pinned.filter((p) => typeof p === 'string');
  if (!(out.lineWidth in WIDTHS)) out.lineWidth = 'medium';
  return out;
}

export function applySettings(s: Settings, root: HTMLElement = document.documentElement) {
  root.dataset.theme = s.theme;
  root.style.setProperty('--editor-font', s.fontFamily);
  root.style.setProperty('--editor-size', `${s.fontSize}px`);
  root.style.setProperty('--editor-width', WIDTHS[s.lineWidth]);
  root.style.setProperty('--editor-line', String(s.lineHeight));
  root.style.setProperty('--zoom', String(s.zoom / 100));
}
