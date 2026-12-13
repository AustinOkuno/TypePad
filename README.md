# TypePad

A calm, dark-first writing app for Linux Mint and Windows. It mixes the writing comforts of
Google Docs (smart lists, familiar shortcuts, find & replace, word count) with
the simplicity of a plain text editor. Notes are ordinary Markdown files in
one folder, so they are never locked in.

## Install on Linux Mint
1. Open the latest **Build installers** run under the repo's *Actions* tab and
   download the `typepad-linux` artifact (or grab a `.deb` from *Releases*).
2. Unzip it and double-click the `.deb`, or run
   `sudo apt install ./TypePad_*.deb`.
3. Start TypePad from the menu. Notes live in `~/Documents/TypePad` (change it
   in Settings with Ctrl+,).

## Install on Windows 10/11
1. From the same **Build installers** run, download `typepad-windows`.
2. Unzip it and run `TypePad_*_x64-setup.exe`. It installs just for you (no
   admin needed). If SmartScreen warns about an unknown publisher, choose
   *More info* > *Run anyway* (the app isn't code-signed).
3. Notes live in `Documents\TypePad`. To sync with your Mint laptop, see
   `docs/SYNC.md` (git or Syncthing both work across the two).

## Everyday keys
| Do this | Press |
| --- | --- |
| New note / open a note | Ctrl+N / Ctrl+O |
| Command palette (everything else lives here) | Ctrl+Shift+P or Alt+/ |
| Bold, italic, underline | Ctrl+B, Ctrl+I, Ctrl+U |
| Align left / center / right / justify | Ctrl+Shift+L / E / R / J |
| Bigger / smaller text | Ctrl+Shift+. / Ctrl+Shift+, |
| Zoom in / out / reset | Ctrl+= / Ctrl+- / Ctrl+0 |
| Bullets, numbers, checklist | Ctrl+Shift+8, 7, 9 (or type `- `, `1. `, `[] `) |
| Headings | Ctrl+Alt+1..3 (or type `# `) |
| Link | Ctrl+K |
| Find / replace | Ctrl+F / Ctrl+H |
| Search all notes | Ctrl+Shift+S |
| Back to your files | Alt+Left (or the back arrow, top left) |
| New folder | Ctrl+Shift+N |
| Word count | Ctrl+Shift+C |
| Dictate (speak to type, offline) | Ctrl+Shift+D to start and stop, Esc to discard |
| Print or save as PDF | Ctrl+P |
| Paste without formatting | Ctrl+Shift+V |
| Version history | Ctrl+Alt+Shift+H |
| All shortcuts | Ctrl+/ |

## Your files
TypePad opens on your files: one grid of folders and notes together, the most
recently edited first (a folder counts as new as the newest note in it). Each
note shows its first lines. Right-click a note to pin it to the top of its
folder. A new note you leave blank isn't kept. Click a folder to go in, click a note to write in it full screen,
and press Alt+Left to come back. Drag a tile onto a folder (or onto the path at
the top) to move it. Right-click for rename, pin, move up, and trash; Delete
trashes too, with Undo. Start typing to search every note. Arrow keys move
between tiles, Enter opens, Backspace goes up a folder. The list button switches
between tiles and a compact list.

The command palette also has **Today's note** and **Sort files by name**.

## Writing
The toolbar above the page has what you'd use in Google Docs: zoom, Normal
text and headings, font, size, bold/italic/underline, text colour, highlight,
alignment, line spacing, checklists, bullets, numbers, and a More menu
(strikethrough, quote, code, link, clear formatting). The note's name sits
top-left; click it to rename. A red underline marks a misspelling: click the
word for the suggested fix, or right-click for every option.

Notes stay Markdown. Formatting Markdown has no syntax for is kept as a short
bit of HTML on that paragraph, which other Markdown apps also understand.

## Dictation
Press Ctrl+Shift+D, talk, and press it again: your words appear at the cursor.
Speech is turned into text on your computer with whisper.cpp, so nothing is
sent anywhere. The first time, TypePad downloads the English speech model
(about 148 MB) into `~/.local/share/dev.okuno.typepad/models/`.

## Develop
Rust build needs `libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libasound2-dev libclang-dev cmake`.
See `CLAUDE.md` for architecture and commands.
