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
  showFatal(`TypePad failed to start:\n${err?.stack ?? err}`);
});
// Handy for debugging in devtools and for e2e tests.
(window as unknown as { typepad: App }).typepad = app;


/** Errors must be visible: the app fills the window, so a plain appended <pre> would be off-screen. */
function showFatal(text: string) {
  const pre = document.createElement('pre');
  pre.className = 'fatal-error';
  pre.textContent = text;
  pre.title = 'Click to dismiss';
  pre.onclick = () => pre.remove();
  document.body.append(pre);
}
addEventListener('error', (e) => showFatal(`Unexpected error:\n${e.error?.stack ?? e.message}`));
addEventListener('unhandledrejection', (e) => showFatal(`Unexpected error:\n${e.reason?.stack ?? e.reason}`));
