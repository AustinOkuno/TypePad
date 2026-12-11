import { FONT_CHOICES, type Settings } from '../settings';
import { h } from './dom';
import { showOverlay, closeOverlay } from './overlays';

export interface SettingsPanelDeps {
  settings: Settings;
  notesDir: string;
  canPickFolder: boolean;
  update(patch: Partial<Settings>): void;
  pickFolder(): Promise<void>;
  /** Extra sections (e.g. Sync) shown after the folder setting. */
  extra?: HTMLElement[];
}

function select<T extends string | number>(value: T, options: { label: string; value: T }[], onChange: (v: T) => void) {
  const el = h('select', {});
  for (const o of options) el.append(h('option', { value: String(o.value), selected: o.value === value }, o.label));
  el.addEventListener('change', () => {
    const picked = options.find((o) => String(o.value) === el.value);
    if (picked) onChange(picked.value);
  });
  return el;
}

function field(label: string, control: HTMLElement) {
  return h('label', { class: 'field' }, h('span', {}, label), control);
}

export function openSettings(d: SettingsPanelDeps) {
  const s = d.settings;
  const fontOptions = FONT_CHOICES.some((f) => f.value === s.fontFamily)
    ? FONT_CHOICES
    : [...FONT_CHOICES, { label: s.fontFamily, value: s.fontFamily }];
  const check = (key: 'spellcheck' | 'autocorrect' | 'smartTyping') => {
    const el = h('input', { type: 'checkbox', checked: s[key] });
    el.addEventListener('change', () => d.update({ [key]: el.checked }));
    return el;
  };
  const panel = h(
    'div',
    { class: 'dialog settings', role: 'dialog', 'aria-label': 'Settings' },
    h('h2', {}, 'Settings'),
    field(
      'Theme',
      select(s.theme, [
        { label: 'Dark', value: 'dark' },
        { label: 'Mint (Mint-Y dark greys)', value: 'mint' },
        { label: 'Light', value: 'light' },
      ], (theme) => d.update({ theme })),
    ),
    field('Font', select(s.fontFamily, fontOptions, (fontFamily) => d.update({ fontFamily }))),
    field(
      'Text size',
      select(s.fontSize, [12, 13, 14, 15, 16, 17, 18, 20, 22, 24, 28].map((n) => ({ label: `${n}px`, value: n })), (fontSize) =>
        d.update({ fontSize }),
      ),
    ),
    field(
      'Line width',
      select(s.lineWidth, [
        { label: 'Narrow', value: 'narrow' },
        { label: 'Medium', value: 'medium' },
        { label: 'Wide', value: 'wide' },
        { label: 'Full window', value: 'full' },
      ], (lineWidth) => d.update({ lineWidth })),
    ),
    field(
      'Line spacing',
      select(s.lineHeight, [1.4, 1.55, 1.7, 1.85, 2].map((n) => ({ label: String(n), value: n })), (lineHeight) =>
        d.update({ lineHeight }),
      ),
    ),
    field('Spellcheck', check('spellcheck')),
    field('Autocorrect', check('autocorrect')),
    field('Smart punctuation', check('smartTyping')),
    field(
      'Notes folder',
      h(
        'div',
        { class: 'path' },
        h('code', { title: d.notesDir }, d.notesDir),
        d.canPickFolder ? h('button', { class: 'btn', onclick: () => d.pickFolder().then(closeOverlay) }, 'Change…') : null,
      ),
    ),
    h('div', { class: 'note' }, 'Notes are plain Markdown files, so any folder works, including one synced by Syncthing or git.'),
    ...(d.extra ?? []),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => closeOverlay() }, 'Done')),
  );
  showOverlay(panel);
  (panel.querySelector('select') as HTMLElement).focus();
}
