import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

/** Heuristic: does this plain text use Markdown syntax worth converting? */
export function looksLikeMarkdown(text: string): boolean {
  return (
    /^(#{1,6} |[-*+] |\d+[.)] |> |- \[[ xX]\] |```)/m.test(text) ||
    /\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\)/.test(text)
  );
}

/**
 * Pasting plain text that contains Markdown (from a .md file, a chat, GitHub…)
 * turns it into formatted text. Ctrl+Shift+V pastes it literally, like Docs'
 * "paste without formatting".
 */
export const MarkdownPaste = Extension.create({
  name: 'markdownPaste',
  addProseMirrorPlugins() {
    const editor = this.editor;
    let plain = false;
    return [
      new Plugin({
        key: new PluginKey('markdownPaste'),
        props: {
          handleKeyDown(_view, event) {
            plain = (event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'v';
            return false;
          },
          handlePaste(_view, event) {
            const wasPlain = plain;
            plain = false;
            const data = event.clipboardData;
            if (!data || wasPlain) return false;
            if (data.types.includes('text/html')) return false; // rich paste already keeps formatting
            const text = data.getData('text/plain');
            if (!text || !looksLikeMarkdown(text)) return false;
            if (editor.isActive('codeBlock') || editor.isActive('code')) return false;
            return editor.commands.insertContent(text, { contentType: 'markdown' });
          },
        },
      }),
    ];
  },
});
