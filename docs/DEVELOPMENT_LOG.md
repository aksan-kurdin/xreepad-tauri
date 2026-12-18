# Development Log

## 2026-12-17

- Inspected the original source without modifying it.
- Created and then restored migration planning documents.
- Installed Node.js LTS 26.15.0 and npm 11.21.3.
- Scaffolded Tauri 2.13.1 React/TypeScript.
- Ran baseline frontend build: passed.
- Ran baseline Rust `cargo check`: passed after first dependency download.
- Renamed scaffold identity to XreePad and removed the demo greet command.

## Stage status

- Analysis: Complete
- Foundation: Complete as startup baseline
- Stage 2 application shell: Implemented and validated
- Stage 2 validation:
  - `npm run build`: passed
  - `cargo check`: passed
  - `npm run tauri dev`: frontend served at `http://localhost:1420/`, Rust debug executable built and launched successfully
- Stage 3 core services:
  - Added typed Rust error serialization
  - Added JSON settings commands
  - Added SQLite notebook repository baseline
  - Added legacy metadata migration
  - Added attachment stored-name/path validation
  - Added typed frontend Tauri service wrappers
- Stage 3 validation:
  - 2 Rust repository unit tests passed
  - Frontend TypeScript/Vite build passed
- Stage 4 notebook lifecycle:
  - Added native dialog plugin
  - Added create/open/export/restore commands
  - Added ZIP export and restore validation
  - Connected notebook toolbar actions
- Stage 4 validation:
  - 4 Rust tests passed
  - Frontend TypeScript/Vite build passed
- Stage 5 notes and hierarchy:
  - Added note DTO and SQLite CRUD/search operations
  - Added sibling/child, move, indent, and outdent repository operations
  - Connected notebook tree, active note, autosave, and note toolbar actions
- Stage 5 validation:
  - 5 Rust tests passed
  - Frontend TypeScript/Vite build passed
- Stage 6 rich editor:
  - Added markdown-it GFM parsing
  - Added Turndown visual-to-Markdown conversion
  - Added visual/source toggle, basic formatting, undo/redo, and table insertion
  - Added Markdown service unit tests
- Stage 7 attachments:
  - Added attachment SQLite metadata and UUID stored-name copy
  - Added active-note attachment listing
  - Added attachment file dialog and external-open action
  - Added orphan cleanup command
- Stage 7 validation:
  - 6 Rust tests passed
  - Frontend TypeScript/Vite build passed
- Stage 8 text and local AI:
  - Added TXT/CSV/PDF text extraction
  - Added loopback-only Ollama HTTP client
  - Added per-attachment summary and Q&A commands
  - Added attachment UI summary/Q&A actions
- Stage 8 validation:
  - 8 Rust tests passed
  - Frontend TypeScript/Vite build passed
- Stage 8 limitations:
  - Tesseract OCR and Whisper media transcription remain to be implemented
  - Cross-attachment Q&A remains to be implemented
- Stage 9 UI refinement:
  - Added keyboard shortcuts for save, find, new note, child note, attach, delete, and F2 title focus
  - Added menu dropdown baseline and Ctrl+Tab focus switching
  - Added Enter-from-title editor focus
  - Added live-region status feedback
- Stage 9 validation:
  - Frontend TypeScript/Vite build passed
  - 3 Markdown regression tests passed
  - Rust cargo check passed
- Stage 10 testing:
  - Frontend Vitest: 3 tests passed
  - Rust unit tests: 8 tests passed
  - Frontend production build: passed
  - Desktop dev startup: passed; Vite served on port 1420 and xreepad.exe launched
- Remaining verification limitations:
  - Manual visual parity with the original app was not executed
  - Tauri dialog and archive workflows require Windows manual interaction
  - Cross-attachment Q&A, OCR, Whisper, and PDF/video preview are not fully implemented
  - Installer execution and installed-app smoke testing were not performed
  - No feature is marked Verified solely from automated build/test evidence
- Stage 6 validation:
  - 3 Markdown converter tests passed
  - Frontend TypeScript/Vite build passed
  - Rust check passed
- Core features: Partial implementation; parity with the original application is not verified

## Stage 11 Windows packaging

- Updated the project README with Windows prerequisites, development startup, and release build instructions.
- Built the production frontend and optimized Windows executable.
- Built the x64 NSIS setup executable successfully:
  - `src-tauri/target/release/bundle/nsis/XreePad_0.1.0_x64-setup.exe` (4.35 MiB)
- Tauri CLI downloaded and hash-validated its NSIS packaging tools automatically.
- Installer execution and installed-app smoke testing remain outstanding.

## 2026-12-17 feature parity audit

- Added `docs/FEATURE_PARITY.md` with a code-level comparison against the original
  PySide6 application.
- Confirmed that the shared SQLite and notebook archive formats provide a
  compatibility baseline, but full parity has not been verified.
- Identified a blocker: opening an arbitrary folder through the Tauri open
  command can create `notes.db` and an `attachments` directory instead of
  rejecting it as a non-notebook folder.
- Identified high-risk gaps in:
  - attachment Markdown insertion
  - note metadata for table widths and saved AI summaries
  - menu handlers and Preferences configuration
  - OCR and Whisper media transcription
  - cross-attachment Q&A
  - inline PDF/TXT/CSV/Markdown/video previews
  - editor and hierarchy drag/drop behavior
  - complete keyboard parity
  - recent notebooks and switch/close orphan cleanup
- Confirmed that the Tauri text/PDF AI shell and loopback-only Ollama integration
  are partial implementations, not parity with the original full AI workflow.
- Updated parity recommendations with P0 data-safety fixes before P1/P2 feature
  completion and P3 cross-app Windows verification.
- No additional features were implemented during the audit.

## 2026-12-17 P0/P1 parity fixes

- Added open-only notebook validation: `open_notebook` now rejects directories
  without `notes.db` and required `notes`/`attachments` tables.
- Added a Rust metadata update command and Rust regression coverage for metadata
  persistence.
- Added a Rust move-to command and React hierarchy drag/drop for child,
  sibling above/below, and root-level moves.
- Wired core File, Edit, Notes, Format, Insert, View, and Help menu handlers.
- Added delete confirmation to the toolbar; added Ctrl+Z, Ctrl+Y, Ctrl+B,
  Ctrl+I, Escape search, search-result focus, and title Tab navigation.
- Added attachment Markdown insertion and Ollama/recent-notebook settings
  persistence.
- Added orphan cleanup when switching notebooks and on window unload.
- Frontend build: passed.
- Frontend Vitest: 3 tests passed.

## 2026-12-17 table paste fix

- Added HTML table detection for rich clipboard and raw HTML clipboard text.
- Converted pasted HTML tables to GFM pipe-table Markdown for storage.
- Added visual-editor table borders and header styling.
- Added a Markdown service regression test for HTML-to-pipe-table conversion.
- Frontend build: passed.
- Frontend Vitest: 4 tests passed.

## 2026-12-17 toolbar icon conversion

- Copied 28 original PySide6 SVG icons into Tauri public assets.
- Replaced main note-toolbar text with icons and native `title`/ARIA tooltips.
- Replaced editor formatting, undo/redo, and Markdown source buttons with icons.
- Replaced attachment, minimize/restore, summarize, ask, and source-mode controls
  with icon buttons and tooltips.
- Frontend build: passed.
- Frontend Vitest: 4 tests passed.

## 2026-12-17 table insertion dialog

- Replaced the two sequential table-size prompts with one dialog containing
  column and data-row fields.
- Table creation now inserts at the current visual-editor selection, or at the
  current Markdown source selection, instead of always appending to the note.
- Added size validation (1–50 columns, 0–500 data rows) and dialog styling.
- Frontend build: passed.
- Frontend Vitest: 4 tests passed.

## 2026-12-17 consolidated toolbar

- Moved visual-formatting and undo/redo icon buttons into the top notebook
  toolbar next to notebook/note actions.
- Moved the Markdown source toggle into the top toolbar.
- Removed the separate editor toolbar and bottom source-mode button to give the
  note editor more vertical space.
- Preserved icon tooltips and prevented toolbar mouse-down from discarding the
  editor selection before formatting.
- Frontend build: passed.
- Frontend Vitest: 4 tests passed.

## 2026-12-17 milestone M1 — data integrity and note metadata

- Wired note metadata into the UI and persistently saved generated attachment
  summaries under the Python-compatible `attachment_summaries` metadata key.
- Kept existing metadata keys when saving summaries and displayed saved summaries
  with their attachments.
- Changed Rust metadata reads to surface malformed JSON/non-object values rather
  than silently substituting an empty object.
- Added a Python-compatible SQLite notebook fixture proving metadata remains
  intact after Tauri note updates.
- Added cleanup tests proving referenced attachments remain and only orphans are
  deleted.
- Notebook switching now waits for save and cleanup; failures are surfaced and
  prevent the switch.
- Window close now waits for save and cleanup; on failure the window stays open
  and displays the reason.
- Frontend build: passed.
- Frontend Vitest: 6 tests passed.
- Rust `cargo check`: passed.
- Rust `cargo test`: 13 tests passed.
- **Milestone M1 approved by the user.** Manual Windows close-failure and
  Python↔Tauri application round-trip checks remain for M7.

## 2026-12-17 milestone M2 — note navigation and keyboard parity

- Added tree-focused Ctrl+Arrow shortcuts for move up/down and indent/outdent,
  plain ArrowUp/ArrowDown for node navigation, Insert for child creation, Enter
  for sibling-below, and Ctrl+Enter for sibling-above.
- Hierarchy mutations, drag/drop moves, note creation, switching, and deletion
  now save the active note first and stop if that save fails.
- Hierarchy operations refresh the tree while retaining the selected note and
  show errors and no-op boundary conditions.
- The active note title now updates in the tree while it is being edited.
- Ctrl+Tab now toggles focus between the tree and note editor; Ctrl+F remains
  the dedicated search shortcut.
- Search now overlays the live active-note title/body on persisted results and
  removes stale saved matches when the draft no longer matches.
- Cancelled superseded search requests so older results cannot overwrite newer
  queries or notebook state.
- Added focused tests for unsaved active-note title/body matches and removal of
  stale saved matches.
- Frontend build: passed.
- Frontend Vitest: 8 tests passed.
- **Milestone M2 implementation is ready for user review. M3 has not started
  and requires explicit approval.**

## 2026-12-17 editor scrolling fix

- Restricted the app workspace and document panel to the viewport so arrows or
  content height cannot move or hide the menu/toolbar.
- Added internal vertical scrolling to visual and source editors.
- Kept the menu bar, toolbar, title, editor toolbar, and status bar in fixed
  flex regions.
- Limited the attachment panel/list height and made the attachment list itself
  scroll.
- Frontend build: passed.
- Frontend Vitest: 3 tests passed.
- Rust `cargo check`: passed.
- Rust `cargo test`: 10 tests passed.

## 2026-12-17 usability recovery

- Fixed the unusable initial state: startup now initializes or creates a default
  `My Notebook`, loads its first note, or creates a starter note when the notebook
  has no notes.
- Opening a notebook now selects its first note instead of leaving the editor
  and title disabled.
- Creating a new notebook now creates a starter note and activates it.
- Added `initialize_default_notebook` to keep startup consistent with the original
  app's starter-notebook behavior.
- Added a non-empty-folder guard when creating notebooks.
- Verified the frontend production build.
- Verified frontend Vitest tests: 3 passed.
- Verified Rust `cargo check`.
- Verified Rust tests: 10 passed.

## 2026-12-17 dialog and startup smoke fix

- Added `dialog:default` to the Tauri main-window capability.
- Restart smoke test reached Vite and compiled/launched `xreepad.exe` without
  dialog permission rejection errors.
- Startup now initializes a default notebook and active starter note, so the
  title and visual editor are enabled instead of remaining in the empty shell.

## 2026-12-17 paste rendering fix

- Disabled browser spellcheck on search, title, source editor, and visual editor
  so copied Indonesian text does not receive red browser spellcheck underlines.
- Changed visual-editor paste handling to insert `text/plain` instead of
  imported HTML/CSS, preventing source formatting and hidden markup from
  changing the note unexpectedly.
- Frontend build: passed.
- Frontend Vitest: 3 tests passed.

## Corrected stage status

- **Core features:** Partial implementation, not Started/Verified as a parity
  status. Basic notebook, note, hierarchy, attachment, archive, and text/PDF AI
  shells exist.
- **Feature parity:** Not Verified. Automated builds and unit tests validate
  selected implementation behavior only.
- **Manual visual parity:** Not executed.
- **Tauri dialogs and archive workflows:** Require Windows manual interaction.
- **Cross-attachment Q&A, OCR, Whisper, PDF/video preview, and full rich-editor
  parity:** Not implemented or not verified.
- **Installer execution and installed-app smoke testing:** Outstanding.

## 2026-12-17 application exit

- Added File > Exit above the recent-notebooks separator and list.
- Exit uses the same save-and-clean close lifecycle as the native window close.
- The close-request handler now destroys the window after save/cleanup, avoiding
  recursively issuing another close request that the handler intercepts.
- Added `core:window:allow-close` and `core:window:allow-destroy` to the
  main-window capability.
- Frontend build passed; 8 Vitest tests passed; Rust `cargo check` passed.

## 2026-12-17 note save reliability

- Serialized frontend note writes so overlapping autosaves cannot complete out
  of order and overwrite newer title/body content.
- Save title and body immediately on blur in addition to the existing debounced
  autosave; switching/close paths use the same serialized writer.
- Update the in-memory note list after successful writes so selecting a note
  again does not restore stale title/body values.
- Frontend build passed; 8 Vitest tests passed.

## 2026-12-17 milestone M2 approval and M3 editor parity

- Recorded the user's M2 approval; manual Windows keyboard/tree checks remain
  tracked for M7.
- Added note-scoped undo/redo history with grouped edits, a 100-step limit, and
  redo-branch invalidation. Ctrl+Z/Ctrl+Y and toolbar/menu actions share it.
- Added Markdown source-mode formatting, code-block/link/horizontal-rule
  commands, and literal Tab/Shift+Tab behavior.
- Preserved literal tabs across visual-to-Markdown conversion and added a
  regression test after conversion initially normalized tabs to spaces.
- Added visual table-cell navigation, row insertion at the final cell, and
  draggable column resizing. Table widths persist in `table_widths` metadata
  while preserving other metadata keys.
- Serialized table-width and attachment-summary metadata writes and merge each
  update against the latest notebook metadata to avoid overwriting concurrent
  changes.
- Preserved the editor selection around formatting and table insertion dialogs.
- Frontend production build passed; 13 Vitest tests passed.
- Manual Windows editor behavior, table width persistence after reopen, and
  Python↔Tauri compatibility remain unverified; M3 is pending user review.

## 2026-12-17 milestone M3 approval and M4 attachment parity

- Recorded the user's M3 approval; manual editor and table checks remain tracked
  for M7.
- Added native Tauri Explorer file-drop handling over both editors. Dropped
  files are copied into the notebook and inserted as relative Markdown links
  at the visual caret or Markdown source selection.
- Serialized drop operations and made note-save/notebook-cleanup actions wait
  for active drops to avoid deleting unreferenced files before their links save.
- Added inline PDF, TXT, CSV, Markdown, and video previews plus a preview dialog
  with an explicit external-app fallback.
- Bound preview reads to the selected note's attachment records and canonical
  notebook attachment directory. Preview limits: 2 MiB for text/CSV/Markdown,
  20 MiB for PDF/video, 500 CSV rows, 50 columns, and 4096 characters per field.
- Made the attachment panel resizable and added consistent preview, external
  open, summarize, and ask controls.
- Added regression tests for Markdown attachment insertion, CSV ownership,
  oversized text rejection, and video preview payloads.
- Frontend production build passed; 15 Vitest tests passed; 16 Rust tests passed;
  Rust `cargo check` passed.
- Manual Windows Explorer drop, video/PDF playback, and attachment-panel
  resizing checks remain pending. M4 is ready for user review and not approved.

## 2026-12-17 milestone M4 text drop and M5 AI extraction

- Added external plain-text drag-and-drop to visual and Markdown editors;
  dropped content is inserted at the editor drop caret as plain text and native
  file-drop handling remains separate.
- The user's request to add external text drop and proceed to the next milestone
  was recorded as approval to continue from M4 to M5. Windows drag/drop and
  preview interaction checks remain tracked for M7.
- Added persistent preferences using the existing Python-compatible keys for
  Ollama model, Whisper model/language, and OCR language, plus a loopback-only
  Ollama URL setting.
- Added Ollama installed-model discovery and Whisper/Tesseract language
  discovery. Settings validation and missing-dependency messages are visible in
  the preferences UI.
- Added Tesseract OCR for scanned and mixed PDFs, using Poppler `pdftoppm` to
  render pages, and added local CPU/int8 faster-whisper transcription with
  timestamped transcript display. Configured extraction preferences also flow
  through attachment summary and Q&A.
- Frontend production build passed; 17 Vitest tests passed; Rust `cargo check`
  passed; 20 Rust tests passed.
- Local environment has Tesseract (`eng`/`ind`) and faster-whisper, but not
  Poppler/`pdftoppm`; real scanned-PDF OCR therefore requires installing
  Poppler. Actual OCR/transcription, model download, and Windows GUI settings
  checks remain outstanding.
- M5 is ready for user review; M6 has not started.

## 2026-12-18 M7 compatibility and release verification

- Added an opt-in cross-app archive integration test in `archive.rs`. It uses
  the original Python application's `NotebookStore`, `export_notebook`, and
  `restore_notebook` APIs to exercise Python → Tauri → Python archive round
  trips without modifying the source project.
- Ran the test against `C:\projects\xreepad` and its existing virtual
  environment: passed. It verifies note title, attachment Markdown and bytes,
  and preservation of custom note metadata, attachment summaries, image
  widths, and Hide/Show metadata in both applications.
- Windows release-executable smoke test passed. The About view displayed the
  version, copyright, GPL v3 and no-warranty statement; the GPL text and
  third-party license list opened. Inline MP3 playback was unavailable in this
  WebView, and the explicit system-app fallback message appeared. No external
  application was opened.
- Rebuilt and, with user approval, installed the x64 NSIS package. The
  installed application launched successfully and loaded its current notebook;
  an inline PDF preview reported successful loading.
- The installed UI exposed the View-menu Reset Zoom item, toolbar reset action,
  and Ctrl+0 shortcut without errors. Inline preview controls appeared in the
  required order; hidden attachments remained plain-text labels with Show
  controls after relaunch. No note content was intentionally changed.
- On a disposable notebook, visual/source switching preserved content;
  creating a child note and ArrowUp navigation worked; TXT Hide/Show survived
  note switching; image preview and resize worked, and the width persisted
  across a note switch; Tab inserted a table row and resized column widths
  persisted across a note switch. The Markdown retained one attachment link
  and one image after preview, Hide/Show, and resize. The user's notebook was
  not used.
- Ollama Preferences found `qwen3:4b`; a chat request and `/api/tags` probe
  timed out, so generation, cancellation, and first-choice persistence were
  not verified.
- User-reported Windows checks confirmed Explorer file drag-and-drop for PDF,
  MP4, and MP3, inline Hide/Show, successful external opening, and inline MP4
  and MP3 playback. These outcomes were reported by the user and were not
  independently observed in this session.
- Validation: 36 frontend tests passed; `npm run build` passed; 29 Rust tests
  passed; `cargo fmt --check` passed; the opt-in Python/Tauri round-trip test
  passed separately. The production frontend contains `GPL-3.0.txt`.
- The user reported that dragging selected text from Copilot/browser into the
  note is rejected with a no-drop cursor. Updated both editor drag handlers to
  accept non-file payloads, read `text/plain` or extract plain text from
  `text/html`. Source inspection confirmed that the Windows Tauri/Wry native
  handler intercepts OS drops and rejects non-file payloads before DOM handlers
  run. Disabled that handler and switched file and text drops to HTML5 events;
  file bytes are transferred to Rust and stored as notebook attachments.
  Focused tests (6), the frontend suite (40), and `npm run build` passed; 30
  Rust tests passed with one opt-in integration test ignored. Windows manual
  retest in visual and Markdown modes is pending.
- The user then confirmed text drag-and-drop works but loses formatting
  compared with copy/paste. Added a shared rich-HTML sanitizer for paste and
  visual drops, preserving supported formatting while stripping active or
  unsafe markup; Markdown source mode converts the sanitized HTML to Markdown.
  The updated frontend suite (41) and build pass. Retesting formatting
  preservation in the Windows app is pending. Rebuilt the x64 MSI and NSIS
  installers with these changes.
- The user confirmed inline MP4/MP3 playback, file drag-and-drop for PDF/MP4/MP3,
  Hide/Show, and external opening. These are user-reported results, not
  independently observed in this session. PDF preview loading completed.
- Poppler/`pdftoppm` is unavailable, so scanned-PDF OCR could not be exercised.
  Ollama generation/cancellation also remains unverified because the local
  service timed out. M7 follow-up remains in progress pending Windows text/file
  drop retesting; complete manual parity is not claimed.
