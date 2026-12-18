# Remaining Parity Milestones

This roadmap covers the remaining gaps between the Tauri application and the
original PySide6 application. It is an execution plan, not authorization to
implement the listed work.

## Approval Process

Milestones are completed one at a time. After each milestone, implementation
results, changed files, and validation are presented for review. Work on the
next milestone starts only after explicit user approval.

## Milestones

### M1 — Data Integrity and Note Metadata (Approved — 2026-12-17)

**Goal:** Preserve Python-compatible note metadata and attachment references
without losing existing notebook data.

**Scope:**

- Read, update, and preserve note metadata from the Tauri UI.
- Persist attachment summaries in the existing metadata shape.
- Verify attachment cleanup only removes unreferenced files and report failures.
- Add Python-created notebook fixtures for metadata and attachment compatibility.

**Acceptance criteria:**

- Existing metadata keys survive note edits and Tauri round trips unchanged.
- Summary metadata written by Tauri can be read by Python, and vice versa.
- Referenced attachments remain present; cleanup failures are visible.
- Focused Rust/frontend tests pass.

**Dependencies:** None.

**Current evidence:**

- Tauri reads note metadata and merges attachment summaries without discarding
  other metadata keys.
- Rust rejects malformed/non-object metadata instead of silently replacing it.
- Python-compatible SQLite fixture verifies metadata survives note updates.
- Cleanup tests verify referenced attachments remain and orphans are removed.
- Notebook switch and close save/cleanup failures are reported to the user.
- Frontend build passed; 6 Vitest tests passed; 13 Rust tests passed; Rust
  `cargo check` passed.
- Manual Windows close-failure and Python↔Tauri application round-trip
  verification remain pending and are tracked for M7.

### M2 — Note Navigation and Keyboard Parity (Approved)

**Goal:** Make hierarchy editing and navigation behave consistently with the
original application's keyboard and tree interactions.

**Scope:**

- Tree shortcuts for move up/down, indent/outdent, child, and sibling creation.
- Keep the active note and visible tree title synchronized after edits/moves.
- Include unsaved active-note content in search and avoid stale search results.
- Gate destructive hierarchy actions on successful save and report errors.

**Acceptance criteria:**

- Original tree shortcuts work when focus is in the note tree.
- New child/sibling and reorder operations leave the expected note selected.
- Search results include current unsaved title/body and can be opened by keyboard.
- Failed save or hierarchy operations are visible and do not silently proceed.

**Dependencies:** M1 is recommended for consistent metadata-safe note updates.

**Current implementation evidence:**

- Added tree-focused Ctrl+Arrow move/indent/outdent, plain ArrowUp/ArrowDown
  navigation, Insert child, Enter sibling-below, and Ctrl+Enter sibling-above.
- Hierarchy actions save the active note first, preserve the selected note,
  refresh the visible tree, and report errors or boundary no-ops.
- The live title is rendered in the tree while editing; unsaved active-note
  title/body are included in search results.
- Search results from earlier queries/notebooks are ignored after the query or
  active-note state changes.
- Note switching, creation, and deletion are gated on successful save.
- Frontend build passed; 8 Vitest tests passed.
- Manual Windows keyboard/tree interaction checks remain pending.
- **Milestone M2 approved by the user.** Manual checks remain tracked for M7.

### M3 — Rich Editor and Table Parity (Approved — 2026-12-17)

**Goal:** Close the core editing gaps, especially table editing and editor history.

**Scope:**

- Robust visual/source synchronization and undo/redo history across mode/note
  switches.
- Table cell navigation, row insertion, and column sizing/persistence.
- Complete formatting/link/horizontal-rule actions and literal Tab behavior.
- Preserve selection when formatting or inserting content from the toolbar.

**Acceptance criteria:**

- Visual/source toggling preserves note content and supported formatting.
- Table keyboard navigation and resizing work; widths persist through reopen.
- Undo/redo and formatting shortcuts work with editor focus.
- Focused editor conversion and interaction tests pass.

**Dependencies:** M1 for metadata-backed table-width persistence.

**Current implementation evidence:**

- Added note-scoped undo/redo history with grouped edits and redo-branch
  invalidation; Ctrl+Z/Ctrl+Y and toolbar/menu actions use the same history.
- Added source-mode formatting, code blocks, links, horizontal rules, and
  literal Tab/Shift+Tab handling. Preserved literal tabs during visual-to-
  Markdown conversion.
- Added visual table cell navigation, automatic row insertion at the final
  cell, and persisted resizable column widths in the existing note metadata.
- Preserved visual/source selections when formatting or using the table dialog.
- Frontend production build passed; 13 Vitest tests passed.
- Manual Windows editor, table-resize/reopen, and mode-switch checks remain
  pending and are tracked for M7.
- **Milestone M3 approved by the user.**

### M4 — Attachment Editing and Preview (Approved for continuation)

**Goal:** Restore the original inline attachment workflow.

**Scope:**

- Drag files from Explorer onto the editor and insert at the caret.
- Drag selected content from other applications onto either editor and preserve
  supported rich formatting; convert it to Markdown in source mode.
- Inline PDF, TXT, CSV, and Markdown previews with safe size limits.
- Inline video preview and external-app fallback.
- Attachment panel resizing and consistent context actions.

**Acceptance criteria:**

- Dropped/attached files are copied into the notebook and inserted as valid
  Markdown at the intended location.
- Dropped external text is inserted at the visual or Markdown caret as plain
  text; file drops continue to use native file handling.
- Supported preview formats render safely and report missing/invalid files.
- Video playback errors provide a usable external-open fallback.
- Manual Windows checks cover Explorer drop and system-app open.

**Dependencies:** M1 for safe attachment reference and cleanup behavior.

**Current implementation evidence:**

- Uses HTML5 drag-and-drop over both editors. On Windows, the Tauri/Wry
  interception is disabled so external text reaches the DOM; dropped files are
  read as browser `File` bytes and imported through Rust before relative
  Markdown links are inserted at the visual caret or source selection.
- Serialized drop operations and made note saves/notebook cleanup wait for
  in-flight drops to prevent orphaning files or losing inserted links.
- Added inline previews for PDF, TXT, CSV, Markdown, MP4, WebM, MOV, MKV, and
  AVI attachments, plus a preview dialog and explicit system-app fallback.
- Preview reads verify note ownership and remain within the attachments folder.
  TXT/CSV/Markdown are capped at 2 MiB; PDF/video at 20 MiB; CSV output is
  limited to 500 rows, 50 columns, and 4096 characters per field.
- Added a keyboard/pointer-resizable attachment panel and consistent preview,
  external-open, summarize, and ask controls.
- Added formatted text drag-and-drop from other applications into visual and
  Markdown editors. Rich HTML is sanitized before insertion; source mode
  converts supported formatting to Markdown. File drops use the attachment
  import path.
- Frontend production build passed; 15 Vitest tests passed; 16 Rust tests and
  `cargo check` passed.
- M4 was accepted for continuation when the user requested external text-drop
  support and asked to proceed to M5. Windows Explorer text/file drop, actual
  PDF/video playback, and panel interaction checks remain pending for M7.

### M5 — AI Preferences, OCR, and Transcription

**Status: Implemented; final manual checks are tracked in M7**

**Goal:** Restore configurable local text extraction for scanned documents and
audio/video.

**Scope:**

- Preferences for Ollama model, Whisper model/language, OCR language, and
  loopback URL validation.
- Installed-model/language discovery and actionable dependency errors.
- Tesseract OCR for scanned PDFs.
- Local Whisper transcription with source timestamps.

**Acceptance criteria:**

- Preferences persist across restart and reject invalid/unavailable selections.
- Scanned PDFs return page-referenced OCR text when Tesseract and Poppler
  (`pdftoppm`) are configured.
- Supported media returns timestamped transcription when Whisper is configured.
- Missing dependencies and extraction failures are shown explicitly.

**Dependencies:** M1 is recommended for persistent AI results.

**Current implementation evidence:**

- Added persistent, Python-compatible preferences for Ollama model, Whisper
  model/language, and OCR language, plus an Ollama loopback URL setting.
- Preferences validate the loopback URL, expose Ollama installed-model
  discovery, and provide Whisper/Tesseract language discovery with clear
  dependency/status messages.
- Added scanned/mixed PDF OCR through Tesseract with page labels, configured
  language validation, bounded process output, temporary-file cleanup, and
  explicit timeouts/errors. PDF page rendering requires Poppler `pdftoppm`.
- Added local CPU/int8 faster-whisper transcription for the original supported
  media types, timestamped transcript display, and configurable model/language.
- Routed the configured extraction options through attachment summaries and
  questions; transcript citations are validated as timestamp ranges.
- Frontend production build passed; 17 Vitest tests passed; Rust `cargo check`
  passed; 20 Rust tests passed.
- This Windows machine has Tesseract with `eng` and `ind` language data and
  faster-whisper installed. Poppler/`pdftoppm` is not installed, so real scanned
  PDF OCR remains blocked here until Poppler is installed. Actual OCR,
  transcription/model download, and restart-persistence GUI checks remain
  pending.
- M5 was approved before M6 started.

### M6 — Attachment AI Results and Cross-Attachment Q&A

**Status: Implemented; final manual checks are tracked in M7**

**Goal:** Match the original note-scoped AI workflow.

**Scope:**

- Persist/display summaries and temporary Q&A results with source labels.
- Add cross-attachment Q&A with warnings for unreadable files.
- Show extraction/generation progress, prevent overlapping work, and discard
  stale results after note changes.

**Acceptance criteria:**

- Summary metadata persists and renders after reopening the note.
- Cross-attachment answers cite source attachment names and locations.
- Partial extraction produces a visible warning while usable sources are used.
- Progress, cancellation/failure, and stale-result behavior are tested.

**Dependencies:** M1 and M5.

**Current implementation evidence:**

- Attachment summaries are stored under the existing
  `attachment_summaries` metadata key and displayed in the attachment panel.
- Added note-scoped Q&A for one or all attachments. Answers show cited
  attachment names and validated source locations; extraction failures or
  truncated text appear as per-attachment warnings when other sources remain
  usable.
- Added extraction/generation progress, a single-operation gate, cancellation
  for cross-attachment questions, and stale-result rejection when the active
  note or notebook changes.
- Frontend production build passed; all 19 frontend tests passed; all 25 Rust
  library tests passed. Tests cover summary metadata preservation, concurrent
  operation prevention, stale targets, partial extraction warnings, progress,
  cancellation, and source-location citation validation.
- Manual Windows verification with Ollama—including multi-attachment answers,
  partial extraction, and cancellation—is tracked in M7.

### M7 — Compatibility and Release Verification

**Status: Follow-up in progress — HTML5 text/file drag-and-drop implemented;
Windows manual retest pending**

**Goal:** Establish evidence of parity and release readiness rather than relying
on build success alone.

**Scope:**

- Python-to-Tauri and Tauri-to-Python notebook/archive round trips.
- Manual Windows comparison for dialogs, editor, attachments, shortcuts, and
  installed-app startup.
- Resolve remaining high-severity differences or explicitly document accepted
  limitations.
- Update feature parity and development logs with observed results.

**Acceptance criteria:**

- Cross-app notebook, metadata, attachment, and archive data survives both-way
  round trips.
- Manual verification results are recorded per workflow.
- No feature is called verified based only on compilation or unit tests.

**Dependencies:** M1–M6, or an explicit user decision to defer a milestone.

**Current evidence (2026-12-18):**

- Added an opt-in Rust integration test that calls the original Python
  `NotebookStore` and archive functions. It creates a Python notebook/archive,
  restores and exports it through Tauri's Rust archive implementation, then
  restores and validates the Tauri archive with Python.
- The bidirectional test passed against the original source and its venv. It
  verifies note title, attachment Markdown, attachment bytes, and preservation
  of custom metadata, summaries, image widths, and Hide/Show metadata.
- Initial M7 validation: 36 frontend tests and 29 Rust tests passed; the
  production build, Rust formatting check, and opt-in cross-app test passed.
- The release executable launched on Windows. The About view displayed the
  version, copyright, GPL v3 and no-warranty text; the GPL text and third-party
  license list opened. Inline MP3 playback was unavailable in this WebView and
  the explicit system-app fallback was shown.
- The x64 NSIS installer was built and installed with user approval. The
  installed application launched successfully and opened a notebook; an inline
  PDF preview reported that loading completed.
- The View menu exposed Reset Zoom (100%), the toolbar reset control was
  callable, and Ctrl+0 completed without an error. On relaunch, already-hidden
  attachments were still shown as plain text with Show controls; the test did
  not change those attachment states.
- The visible attachment preview exposed controls in Open → Generate summary
  → Hide order, with the attachment title as plain text.
- On a disposable notebook only, visual/source switching preserved content;
  child-note creation and ArrowUp navigation worked; TXT preview Hide/Show
  survived note switching; image preview and resize worked, with the selected
  width surviving a note switch; and table Tab added a row while column
  resizing survived a note switch.
- The disposable note's Markdown still contained one attachment link and one
  image after preview, Hide/Show, and resize interactions. The user's notebook
  was not used for these tests.
- Ollama Preferences discovered the installed `qwen3:4b` model. A chat request
  and a separate `/api/tags` probe timed out, so generation, cancellation, and
  persistence of a newly selected model were not verified.
- User-reported Windows checks: Explorer file drag-and-drop worked for PDF,
  MP4, and MP3; inline Hide/Show worked; external opening succeeded; and MP4
  and MP3 inline playback both worked.
- The user reported that selected-text drag/drop worked but discarded
  formatting compared with browser copy/paste. Source inspection confirmed
  that Windows Tauri/Wry intercepted OS drops before DOM handlers, so the
  webview drop handler is disabled and both text and file drops use HTML5
  events. Files are passed as base64 bytes to Rust and stored in the notebook.
- Visual drop and paste now share a sanitizer that retains supported rich
  formatting and removes active/unsafe HTML; source mode converts sanitized
  HTML to Markdown. Focused tests cover bold, links, and script/event-attribute
  removal. Full frontend tests and build pass; Windows manual retest is pending.

**Still pending:**

- Retest formatted selected-text drag-and-drop from Copilot and a browser in
  both visual and Markdown editor modes, and ensure Explorer file drops still
  work. The previous Windows no-drop cursor was caused by the Tauri native
  handler rejecting text before DOM `dragover` ran.
- Ollama generation/cancellation remain unverified because the local service
  timed out. Although an earlier MP3 smoke test showed the WebView fallback,
  the user later confirmed MP3 inline playback and external opening work.
  PDF preview loading completed.
- Poppler/`pdftoppm` is unavailable in this environment, so scanned-PDF OCR
  cannot be exercised here.
- M7 remains in follow-up until the updated text and file drop behavior is
  retested. Ollama and scanned-PDF OCR remain explicitly blocked/deferred; no
  claim of complete manual parity is made.
