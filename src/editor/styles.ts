import { Extension, getHTMLFromFragment, type JSONContent } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';
import { Fragment, Node as PMNode } from '@tiptap/pm/model';
import Paragraph from '@tiptap/extension-paragraph';
import Heading from '@tiptap/extension-heading';
import { TextStyleKit } from '@tiptap/extension-text-style';
import Highlight from '@tiptap/extension-highlight';
import TextAlign from '@tiptap/extension-text-align';

/**
 * Docs-style formatting that plain Markdown has no syntax for: text colour,
 * highlight colour, font, font size, alignment and line spacing.
 *
 * Notes stay plain Markdown. A paragraph or heading that uses any of these is
 * written as one line of HTML (`<p style="text-align: center">Hi <span
 * style="color: #e57373">there</span></p>`), which Markdown allows and every
 * Markdown viewer shows. Everything else is ordinary Markdown as before.
 */

const BLOCK_TYPES = ['paragraph', 'heading'];

/** Per-paragraph line spacing (Docs: Format > Line & paragraph spacing). */
export const BlockLineHeight = Extension.create({
  name: 'blockLineHeight',
  addGlobalAttributes() {
    return [
      {
        types: BLOCK_TYPES,
        attributes: {
          lineHeight: {
            default: null,
            parseHTML: (el) => (el as HTMLElement).style.lineHeight || null,
            renderHTML: (attrs) => (attrs.lineHeight ? { style: `line-height: ${attrs.lineHeight}` } : {}),
          },
        },
      },
    ];
  },
  addCommands() {
    return {
      setBlockLineHeight:
        (value: string | null) =>
        ({ commands }) =>
          BLOCK_TYPES.map((t) => commands.updateAttributes(t, { lineHeight: value })).some(Boolean),
    };
  },
});

let schemaRef: Schema | null = null;
/** The live schema, kept for the HTML fallback below (one editor per window). */
const SchemaRef = Extension.create({
  name: 'schemaRef',
  onBeforeCreate() {
    schemaRef = this.editor.schema;
  },
});

/** Marks whose look Markdown can't express. */
function hasStyledMark(node: JSONContent): boolean {
  if (node.marks?.some((m) => m.type === 'textStyle' || (m.type === 'highlight' && m.attrs?.color))) return true;
  return (node.content ?? []).some(hasStyledMark);
}

export function needsHtml(node: JSONContent): boolean {
  const a = node.attrs ?? {};
  return !!((a.textAlign && a.textAlign !== 'left') || a.lineHeight || hasStyledMark(node));
}

function blockToHtml(node: JSONContent): string | null {
  if (!schemaRef) return null;
  try {
    const pm = PMNode.fromJSON(schemaRef, node);
    // One line, so Markdown sees a single HTML block.
    return getHTMLFromFragment(Fragment.from(pm), schemaRef).replace(/\n/g, '<br>');
  } catch {
    return null;
  }
}

const StyledParagraph = Paragraph.extend({
  parseMarkdown(token, helpers) {
    // TipTap unwraps a picture alone on its line, for block images. Ours are inline.
    if (token.tokens?.length === 1 && token.tokens[0].type === 'image') {
      return helpers.createNode('paragraph', undefined, helpers.parseInline(token.tokens));
    }
    return (this as unknown as { parent: (t: unknown, h: unknown) => JSONContent }).parent(token, helpers);
  },
  renderMarkdown(node, helpers, ctx) {
    if (node && needsHtml(node)) {
      const html = blockToHtml(node);
      if (html) return html;
    }
    return (this as unknown as { parent: (n: JSONContent, h: unknown, c: unknown) => string }).parent(node, helpers, ctx);
  },
});

const StyledHeading = Heading.extend({
  renderMarkdown(node, helpers, ctx) {
    if (node && needsHtml(node)) {
      const html = blockToHtml(node);
      if (html) return html;
    }
    return (this as unknown as { parent: (n: JSONContent, h: unknown, c: unknown) => string }).parent(node, helpers, ctx);
  },
});

export function styleExtensions() {
  return [
    SchemaRef,
    StyledParagraph,
    StyledHeading.configure({ levels: [1, 2, 3, 4, 5, 6] }),
    TextStyleKit.configure({ backgroundColor: false, lineHeight: false }),
    Highlight.configure({ multicolor: true }),
    TextAlign.configure({ types: BLOCK_TYPES, alignments: ['left', 'center', 'right', 'justify'] }),
    BlockLineHeight,
  ];
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    blockLineHeight: {
      /** Line spacing for the paragraphs in the selection, e.g. '1.5'; null resets. */
      setBlockLineHeight: (value: string | null) => ReturnType;
    };
  }
}
