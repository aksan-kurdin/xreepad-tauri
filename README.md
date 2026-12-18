# XreePad

XreePad is a Windows desktop application built with Tauri 2, React, TypeScript,
and Rust. The project is a work in progress; see
[`docs/FEATURE_PARITY.md`](./docs/FEATURE_PARITY.md) for implementation and
verification status.

Copyright © Aksan. XreePad is licensed under the GNU General Public License,
version 3 only. The license is in [`LICENSE`](./LICENSE) and is bundled with
the application. Use **Help > About XreePad** to view the license,
third-party license references, and the source repository.

## Requirements

- Windows 10 or later
- Node.js and npm
- Rust stable and Cargo
- Microsoft C++ Build Tools
- WebView2 Runtime

## Run in development

From this directory, install the JavaScript dependencies once:

```powershell
npm install
```

Then start the desktop app:

```powershell
npm run tauri dev
```

This command runs Vite and compiles/launches the desktop application. You do
not need to build a standalone installer first.

## Build a Windows installer

For a one-click build of both MSI and NSIS installers, run
[`build-installer.bat`](./build-installer.bat). It builds the packages but does
not install them.

Or use the CLI:

```powershell
npm run tauri -- build
```

The release executable and Windows bundle artifacts are written under:

```text
src-tauri/target/release/
src-tauri/target/release/bundle/
```

Build only the NSIS installer with:

```powershell
npm run tauri -- build --bundles nsis
```

## Attachments and editor

- Images in notes display inline within the note width. Use the resize slider to
  change their displayed width; the aspect ratio is preserved and the width is
  stored per note and attachment without changing the Markdown link.
- Audio attachments with `.aac`, `.flac`, `.m4a`, `.mp3`, `.oga`, `.ogg`,
  `.opus`, `.wav`, or `.wma` get inline playback when supported by WebView2.
  If playback is unavailable, choose **Open with system app**.
- PDF, TXT, CSV, Markdown, and video previews remain inline. Text and Markdown
  previews are limited to 50,000 characters; CSV previews show at most 100
  rows, 50 columns, and 4,096 characters per field.
- Inline previews provide **Open with system app**, **Generate summary** when
  supported, and **Hide** controls. Hidden attachments show a clip action,
  plain-text filename, and eye action to restore the preview. Display mode is
  stored per attachment in note metadata. System apps only open after an
  explicit user action.
- Hold Ctrl and scroll over the note editor to zoom. Reset to 100% from
  **View > Reset Zoom**, the toolbar button, or **Ctrl+0**.

## Other checks

```powershell
npm test
npm run build
cd src-tauri
cargo test
cargo check
```

## Local AI

Attachment summaries and questions use a local Ollama server. Configure its
loopback URL in **Edit > Preferences** and discover installed models there. If
no model has been saved, the first summary or question prompts you to choose an
installed model and saves that choice. Cancelling the prompt does not start the
AI action. A saved model that is no longer installed, or an unavailable Ollama
server, produces an explicit error. Attachment content is sent only to the
configured local Ollama server. Large attachments are summarized in bounded
parts; progress is shown in the status bar and the operation can be cancelled
between model requests.
