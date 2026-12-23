import { Extension, InputRule } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { Placeholder, CharacterCount } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import { FindReplace } from './findReplace';
import { MarkdownPaste } from './markdownPaste';
import { Autocorrect } from './autocorrect';
import { Spellcheck, type SpellcheckOptions } from './spellcheck';
import { styleExtensions } from './styles';
import { Pictures, type PictureSource } from './images';

/**
 * Google Docs shortcuts that TipTap does not provide out of the box.
 * Defaults we inherit from TipTap and keep: Mod-B/I/U, Mod-Shift-7/8/9,
 * Mod-Alt-0..6, Mod-Z / Mod-Shift-Z / Mod-Y, Tab / Shift-Tab in lists.
 */
export const DocsShortcuts = Extension.create({
  name: 'docsShortcuts',
  addKeyboardShortcuts() {
    return {
      // Docs: Alt+Shift+5 strikethrough
      'Alt-Shift-5': () => this.editor.commands.toggleStrike(),
      'Alt-Shift-%': () => this.editor.commands.toggleStrike(),
      // Docs: Ctrl+\ clear formatting
      'Mod-\\': () => this.editor.chain().focus().unsetAllMarks().clearNodes().run(),
      // Docs: Ctrl+Y redo (also Ctrl+Shift+Z via UndoRedo)
      'Mod-y': () => this.editor.commands.redo(),
    };
  },
});

/** Extra "smart typing" rules beyond TipTap's built-in markdown input rules. */
export const SmartTyping = Extension.create<{ isEnabled: () => boolean }>({
  name: 'smartTyping',
  addOptions() {
    return { isEnabled: () => true };
  },
  addInputRules() {
    const replace = (find: RegExp, to: string) =>
      new InputRule({
        find,
        handler: ({ state, range }) => {
          if (!this.options.isEnabled()) return null;
          state.tr.insertText(to, range.from, range.to);
        },
      });
    return [
      replace(/--$/, '—'),
      replace(/->$/, '→'),
      replace(/<-$/, '←'),
      replace(/\.\.\.$/, '…'),
    ];
  },
});

export interface ExtensionOptions {
  placeholder?: string;
  /** Smart punctuation (em dash, arrows, ellipsis). Markdown shortcuts always work. */
  smartPunctuation?: () => boolean;
  autocorrect?: () => boolean;
  spellcheck?: Partial<SpellcheckOptions>;
  pictures?: PictureSource;
}

export function buildExtensions(opts: ExtensionOptions = {}) {
  return [
    StarterKit.configure({
      heading: false, // styleExtensions() brings its own (and paragraph)
      paragraph: false,
      link: { openOnClick: false, autolink: true, linkOnPaste: true },
    }),
    ...styleExtensions(),
    TaskList,
    TaskItem.configure({ nested: true }),
    Placeholder.configure({ placeholder: opts.placeholder ?? 'Start writing…' }),
    CharacterCount,
    Markdown.configure({ markedOptions: { gfm: true } }),
    DocsShortcuts,
    SmartTyping.configure({ isEnabled: opts.smartPunctuation ?? (() => true) }),
    FindReplace,
    MarkdownPaste,
    Autocorrect.configure({ isEnabled: opts.autocorrect ?? (() => true) }),
    Spellcheck.configure(opts.spellcheck ?? {}),
    Pictures.configure(opts.pictures ? { source: opts.pictures } : {}),
  ];
}
