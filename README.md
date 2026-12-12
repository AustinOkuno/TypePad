# TypePad

A calm, dark-first writing app for Linux. It mixes the writing comforts of
Google Docs (smart lists, familiar shortcuts, find & replace, word count) with
the simplicity of a plain text editor. Notes are ordinary Markdown files in
one folder, so they are never locked in.

## Install on Linux Mint
1. Open the latest **Build .deb** run under the repo's *Actions* tab and
   download the `typepad-linux` artifact (or grab a `.deb` from *Releases*).
2. Unzip it and double-click the `.deb`, or run
   `sudo apt install ./TypePad_*.deb`.
3. Start TypePad from the menu. Notes live in `~/Documents/TypePad` (change it
   in Settings with Ctrl+,).

## Everyday keys
| Do this | Press |
| --- | --- |
| New note / open a note | Ctrl+N / Ctrl+O |
| Command palette | Ctrl+Shift+P or Alt+/ |
| Bold, italic, underline | Ctrl+B, Ctrl+I, Ctrl+U |
| Bullets, numbers, checklist | Ctrl+Shift+8, 7, 9 (or type `- `, `1. `, `[] `) |
| Headings | Ctrl+Alt+1..3 (or type `# `) |
| Link | Ctrl+K |
| Find / replace | Ctrl+F / Ctrl+H |
| Search all notes | Ctrl+Shift+S |
| Hide sidebar | Ctrl+Shift+F |
| Word count | Ctrl+Shift+C |
| Dictate (speak to type, offline) | Ctrl+Shift+D to start and stop, Esc to discard |
| Print or save as PDF | Ctrl+P |
| Paste without formatting | Ctrl+Shift+V |
| Version history | Ctrl+Alt+Shift+H |
| All shortcuts | Ctrl+/ |

Right-click a note to **pin it** to the top. The command palette also has
**Today's note**, **Sort notes by last edited**, and **Hide recent notes**.

## Dictation
Press Ctrl+Shift+D, talk, and press it again: your words appear at the cursor.
Speech is turned into text on your computer with whisper.cpp, so nothing is
sent anywhere. The first time, TypePad downloads the English speech model
(about 148 MB) into `~/.local/share/dev.okuno.typepad/models/`.

## Develop
Rust build needs `libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libasound2-dev libclang-dev cmake`.
See `CLAUDE.md` for architecture and commands.
