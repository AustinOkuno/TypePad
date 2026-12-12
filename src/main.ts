// Bundled DejaVu Sans Mono ("DejaVu Mono"): the default font on systems without it, like Windows.
import '@fontsource/dejavu-mono/latin-400.css';
import '@fontsource/dejavu-mono/latin-700.css';
import '@fontsource/dejavu-mono/latin-400-italic.css';
import '@fontsource/dejavu-mono/latin-700-italic.css';
import { App } from './app';
import { createBackend } from './backend';

const app = new App(createBackend(), document.getElementById('app')!);
app.start().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML('beforeend', `<pre style="color:#e57373;padding:16px">TypePad failed to start:\n${String(err)}</pre>`);
});
// Handy for debugging in devtools and for e2e tests.
(window as unknown as { typepad: App }).typepad = app;

