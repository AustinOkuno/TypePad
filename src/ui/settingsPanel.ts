import { FONT_CHOICES, THEMES, type Settings, type ThemeName } from '../settings';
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

/** Clickable swatches: background with an accent dot, so you see each theme before picking. */
function themePicker(current: ThemeName, onPick: (t: ThemeName) => void) {
  const wrap = h('div', { class: 'theme-picker', role: 'radiogroup', 'aria-label': 'Theme' });
  for (const t of THEMES) {
    const b = h(
      'button',
      {
        type: 'button',
        class: `theme-swatch${t.id === current ? ' on' : ''}`,
        role: 'radio',
        'aria-checked': String(t.id === current),
        title: t.label,
        style: `--sw-bg:${t.swatch[0]};--sw-accent:${t.swatch[1]}`,
      },
      h('span', { class: 'sw' }),
      h('span', { class: 'sw-label' }, t.label),
    );
    b.addEventListener('click', () => {
      wrap.querySelectorAll('.theme-swatch').forEach((x) => (x.classList.remove('on'), x.setAttribute('aria-checked', 'false')));
      b.classList.add('on');
      b.setAttribute('aria-checked', 'true');
      onPick(t.id);
    });
    wrap.append(b);
  }
  return wrap;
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
    field('Theme', themePicker(s.theme, (theme) => d.update({ theme }))),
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
  (panel.querySelector('.theme-swatch.on') as HTMLElement).focus();
}
