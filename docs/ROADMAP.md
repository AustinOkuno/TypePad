# Roadmap

## Done (v0.1 scaffold)
- Tauri v2 app, dark/Mint/light themes, DejaVu Sans Mono default + font picker
- TipTap editor: smart lists/headings/quotes/checkboxes, Docs shortcuts,
  smart punctuation, find & replace, word count, links, formatting bubble
- Notes folder sidebar: folders, drag to move, rename, trash, full-text search,
  quick open (Ctrl+O), autosave, reload when changed on disk
- Command palette, settings, keyboard shortcut sheet
- CI (types, unit, e2e, clippy, Rust tests) and a .deb build on every merge

## Next (parallel threads)
1. ~~**Spellcheck + autocorrect**~~ Done: bundled Hunspell en_US (nspell) with
   red underlines, right-click suggestions / Add to dictionary / Ignore, and
   ~100 autocorrect fixes undone by Backspace. Follow-ups: other languages
   (load system dictionaries from `/usr/share/hunspell`), a palette command to
   edit the personal dictionary, autocorrect on Enter.
2. ~~**Dictation (offline)**~~ Done: Ctrl+Shift+D / palette, whisper.cpp
   base.en downloaded on first use. Follow-ups: live partial text while
   speaking, model choice (tiny/small, multilingual) in Settings, mic picker.
3. **Sync**: git-backed notes folder (auto commit + pull/push on a timer and
   on focus) with clear conflict handling; docs for Syncthing as an alternative.
4. **Packaging polish**: .desktop entry, icon, app menu category, install docs.

## Ideas
- Tabs or split view; pinned / favorite notes; recent notes list
- Export to PDF / HTML; print
- Images (paste/drag) stored next to notes; tables
- Daily note command; templates
- Outline panel from headings; focus mode (dim other paragraphs); typewriter scrolling
- Backlinks / `[[wiki links]]` between notes
