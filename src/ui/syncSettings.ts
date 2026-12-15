import type { SyncController } from '../sync';
import { statusDetail, statusLabel } from '../sync';
import { h } from './dom';

const IS_WINDOWS = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);

export interface SyncSectionDeps {
  sync: SyncController;
  interval: number;
  setInterval(minutes: number): void;
  syncNow(): Promise<void>;
  showHelp(): void;
}

const INTERVALS = [
  { label: 'Every minute', value: 1 },
  { label: 'Every 5 minutes', value: 5 },
  { label: 'Every 15 minutes', value: 15 },
  { label: 'Every 30 minutes', value: 30 },
  { label: 'Only on open, focus and close', value: 0 },
];

/** The "Sync" block of the Settings dialog: remote URL, interval, Sync now. */
export function syncSection(d: SyncSectionDeps): HTMLElement {
  const info = d.sync.info;
  const status = h('span', { class: 'sync-line', 'aria-live': 'polite' });
  const remote = h('input', {
    type: 'text',
    class: 'sync-remote',
    value: info?.remote ?? '',
    placeholder: 'git@github.com:you/notes.git',
    spellcheck: 'false',
    'aria-label': 'Git remote URL',
  });
  const nowBtn = h('button', { class: 'btn', type: 'button' }, 'Sync now');
  const connect = h('button', { class: 'btn primary', type: 'button' }, info?.repo ? 'Save' : 'Turn on sync');

  const refresh = (message?: string) => {
    const on = d.sync.enabled;
    nowBtn.setAttribute('aria-disabled', String(!on));
    connect.textContent = on ? 'Save' : 'Turn on sync';
    const s = d.sync.status;
    status.textContent = message ?? (on ? `${statusLabel(s, d.sync.info)}${s.message ? `: ${s.message}` : ''}` : 'Off');
    status.title = on ? statusDetail(s, d.sync.info) : '';
    status.className = `sync-line ${on ? s.phase : 'off'}`;
  };

  // Don't disable the focused button while busy: a disabled button drops focus
  // to <body>, and then Escape no longer reaches the dialog.
  let busy = false;
  connect.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    try {
      await d.sync.setup(remote.value);
      refresh(remote.value.trim() ? 'Connected. Syncing…' : 'On: keeping local history only (no remote)');
      await d.syncNow();
      refresh();
    } catch (err) {
      refresh(String(err instanceof Error ? err.message : err));
    } finally {
      busy = false;
    }
  });
  nowBtn.addEventListener('click', async () => {
    if (busy || !d.sync.enabled) return;
    busy = true;
    refresh('Syncing…');
    await d.syncNow();
    busy = false;
    refresh();
  });
  remote.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      connect.click();
    }
  });

  const interval = h('select', { 'aria-label': 'Sync interval' });
  for (const o of INTERVALS) interval.append(h('option', { value: String(o.value), selected: o.value === d.interval }, o.label));
  interval.addEventListener('change', () => d.setInterval(Number(interval.value)));

  const body =
    info && !info.gitInstalled
      ? [h('div', { class: 'note' }, IS_WINDOWS
          ? 'Git sync needs git: install Git for Windows (git-scm.com/download/win), then restart TypePad. Or use Syncthing instead.'
          : 'Git sync needs git: run “sudo apt install git”, then reopen Settings. Or use Syncthing instead.')]
      : [
          h('label', { class: 'field' }, h('span', {}, 'Git remote'), h('div', { class: 'path' }, remote, connect)),
          h('label', { class: 'field' }, h('span', {}, 'Sync'), interval),
          h('div', { class: 'field' }, h('span', {}, 'Status'), h('div', { class: 'path' }, status, nowBtn)),
        ];
  refresh();
  return h(
    'section',
    { class: 'sync-settings' },
    h('h3', {}, 'Sync'),
    ...body,
    h(
      'div',
      { class: 'note' },
      'Use an empty private repo (GitHub, GitLab…). Conflicts never lose text: both versions are kept. ',
      h('button', { class: 'linklike', type: 'button', onclick: () => d.showHelp() }, 'How sync works, and the Syncthing option'),
    ),
  );
}

export const SYNC_HELP: [string, string][] = [
  ['Git (built in)', 'Create an empty private repo, paste its URL in Settings > Sync and press Turn on sync. TypePad commits, pulls and pushes every few minutes, when the window gets focus, and when you close it.'],
  ['Signing in', 'TypePad uses your system git. For GitHub, either add an SSH key (use the git@github.com:… URL) or run “gh auth login” then “gh auth setup-git” (use the https:// URL).'],
  ['Second device', 'Install TypePad, point it at an empty notes folder, and paste the same URL. Your notes arrive on the first sync.'],
  ['Conflicts', 'If both devices change the same note before syncing, this device keeps its text and the other version is saved beside it as “Name (conflict date).md”. Nothing is lost.'],
  ['Syncthing (no git)', 'Install Syncthing on each device (Mint: sudo apt install syncthing; Windows: syncthing.net), share your notes folder between them, and leave TypePad sync off. Syncthing makes .sync-conflict files when both sides edit.'],
];
