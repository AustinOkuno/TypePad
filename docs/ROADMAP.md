# Roadmap

## Done (v0.1 scaffold)
- Tauri v2 app, DejaVu Sans Mono default + font picker
- TipTap editor: smart lists/headings/quotes/checkboxes, Docs shortcuts,
  smart punctuation, find & replace, word count, links, formatting bubble
- Notes folder sidebar: folders, drag to move, rename, trash, full-text search,
  quick open (Ctrl+O), autosave, reload when changed on disk
- Command palette, settings, keyboard shortcut sheet
- CI (types, unit, e2e, clippy, Rust tests) and a .deb build on every merge
- Paste Markdown as formatted text (Ctrl+Shift+V pastes plain), print / save as PDF (Ctrl+P), save on window close

## Done (sync)
- Git sync of the notes folder via system git: commit, pull --rebase, push on
  a timer, on focus, on close and on Ctrl+Alt+S; conflicts keep both versions;
  Settings > Sync setup; top-bar status; Syncthing guide in `docs/SYNC.md`

## Done (sidebar personalization)
- Pin notes to the top (right-click or palette), a Recent section (5 latest
  edits, hideable), sort by name or last edited, "Today's note" in `Daily/`

## Done (files screen redesign, v0.3)
- Sidebar removed. Home is a file-manager grid of folders and notes (previews,
  breadcrumbs, drag onto folders or the path, right-click menu, type to search,
  arrow-key navigation, grid or list). Notes open full screen with a back
  arrow (Alt+Left). Trash has Undo. One grid, no Recent/Folders/Notes
  sections: folders and notes mixed, newest edit first, pins first in their
  folder; blank new notes are dropped when you leave them. Austin tried seven themes and kept only
  Graphite, so there is no theme picker.

## Done (Docs toolbar, v0.4)
- Slim Docs toolbar (Austin's picks), title in the top bar, left-click
  spelling card with a better-ranked top suggestion, colour/highlight/font/
  size/align/line spacing saved as inline HTML in the Markdown, zoom.

## Done (version history)
- Version history per note (Ctrl+Alt+Shift+H, like Docs) read from sync's git
  commits, following renames; preview marks changed lines; restore is a
  normal edit (Ctrl+Z undoes it)

## Done (pictures)
- Paste a screenshot, a copied web image or a copied image file with Ctrl+V.
  Saved as a file in `images/` inside the notes folder and linked with plain
  Markdown, so it syncs with the notes. Links are fixed when a note moves.

## Next (parallel threads)
1. ~~**Spellcheck + autocorrect**~~ Done: bundled Hunspell en_US (nspell) with
   red underlines, right-click suggestions / Add to dictionary / Ignore, and
   ~100 autocorrect fixes undone by Backspace. Follow-ups: other languages
   (load system dictionaries from `/usr/share/hunspell`), a palette command to
   edit the personal dictionary, autocorrect on Enter.
2. ~~**Dictation (offline)**~~ Done: Ctrl+Shift+D / palette, whisper.cpp
   base.en downloaded on first use. Follow-ups: live partial text while
   speaking, model choice (tiny/small, multilingual) in Settings, mic picker.
3. ~~Sync~~ (done). Follow-up: a "Conflicts" palette command that lists
   conflict copies.
4. **Packaging polish**: .desktop entry, icon, app menu category, install docs.

## Ideas
- Tabs or split view
- Export to HTML / .docx
- Pictures: resize by dragging a corner, drag files in, clean up unused files in `images/`
- Tables
- Templates (new note from a template folder)
- Outline panel from headings; focus mode (dim other paragraphs); typewriter scrolling
- Backlinks / `[[wiki links]]` between notes
