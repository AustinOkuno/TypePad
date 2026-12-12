export type ThemeName = 'dark' | 'mint' | 'light';

export interface Settings {
  theme: ThemeName;
  fontFamily: string;
  fontSize: number; // px
  lineWidth: 'narrow' | 'medium' | 'wide' | 'full';
  lineHeight: number;
  spellcheck: boolean;
  autocorrect: boolean;
  /** Personal dictionary: words added with right-click > Add to dictionary. */
  customWords: string[];
  smartTyping: boolean;
  sidebarOpen: boolean;
  sidebarWidth: number;
  notesDir: string; // empty = default (~/Documents/TypePad)
  lastOpened: string;
  expandedFolders: string[];
  /** Notes pinned to the top of the sidebar, in pin order. */
  pinned: string[];
  sortBy: 'name' | 'modified';
  /** Show the few most recently edited notes above the folder tree. */
  showRecent: boolean;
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
  spellcheck: true,
  autocorrect: true,
  customWords: [],
  smartTyping: true,
  sidebarOpen: true,
  sidebarWidth: 260,
  notesDir: '',
  lastOpened: '',
  expandedFolders: [],
  pinned: [],
  sortBy: 'name',
  showRecent: true,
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
  const out: Settings = { ...DEFAULT_SETTINGS, expandedFolders: [], customWords: [], pinned: [] };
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
  if (!['dark', 'mint', 'light'].includes(out.theme)) out.theme = 'dark';
  out.syncInterval = Math.min(240, Math.max(0, Math.round(out.syncInterval)));
  if (out.sortBy !== 'name' && out.sortBy !== 'modified') out.sortBy = 'name';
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
  root.style.setProperty('--sidebar-width', `${s.sidebarWidth}px`);
  root.classList.toggle('sidebar-hidden', !s.sidebarOpen);
}
