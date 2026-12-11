import { App } from './app';
import { createBackend, isTauri } from './backend';

const app = new App(createBackend(), document.getElementById('app')!);
app.start().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML('beforeend', `<pre style="color:#e57373;padding:16px">TypePad failed to start:\n${String(err)}</pre>`);
});
// Handy for debugging in devtools and for e2e tests.
(window as unknown as { typepad: App }).typepad = app;

// Save the open note before the window closes (autosave is debounced).
if (isTauri()) {
  void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
    getCurrentWindow().onCloseRequested(async () => {
      await app.flush().catch(() => {});
    }),
  );
}
