# XreePad Feature Parity Audit

Original audit date: 2026-12-17

Scope: comparison of the original PySide6 application in `C:\projects\xreepad`
with the Tauri/React/Rust implementation in this repository. This is an audit
snapshot, not a current inventory. The original audit was read-only; see the
dated addendum below for current implementation and verification evidence.

## Current Verification Addendum — 2026-12-18

This addendum supersedes conflicting statements in the historical audit below.
It records implementation and verification evidence; it does not claim complete
visual or behavioral parity.

- M1–M6 implementation now covers metadata-safe note updates, hierarchy
  navigation, editor history and table interactions, attachment drop and
  inline previews, local OCR/transcription integration, attachment summaries,
  and cross-attachment Q&A.
- The later feature-port work added GPL/About access, image and audio previews,
  persisted per-note image sizing and attachment display modes, preview
  Hide/Show controls, editor zoom reset, and first-use Ollama model selection.
- A real Python → Tauri → Python archive round trip passed. It preserved note
  title, attachment Markdown and bytes, and custom metadata, summaries, image
  widths, and Hide/Show state.
- Windows release-executable smoke test verified startup, About text, the GPL
  text view, and third-party license list. MP3 playback was unavailable in the
  current WebView; the app displayed the system-app fallback message. External
  opening was not exercised. The user-approved NSIS installation also
  completed, and the installed app launched and loaded an inline PDF preview.
- The View menu's reset-zoom item was present; the toolbar action and Ctrl+0
  completed without errors. A visible inline preview exposed Open, Generate
  summary, and Hide in order. Hidden attachments remained plain-text labels
  with Show controls after relaunch; the test did not change those states.
- On a disposable notebook, visual/source switching preserved content;
  child-note creation and ArrowUp navigation worked; TXT Hide/Show survived
  note switching; image preview and resize worked and the chosen width
  persisted across a note switch; and table Tab inserted a row while resized
  column widths persisted across a note switch. Markdown still contained one
  attachment link and one image after preview, Hide/Show, and resize.
- Ollama Preferences discovered `qwen3:4b`. A later local check confirmed
  short requests work, while a large PDF request timed out after five minutes
  on CPU. Large summaries now use bounded chunks with status-bar progress and
  cancellation between requests; full-PDF generation and first-choice
  persistence still need manual verification.
- User-reported Windows checks confirmed Explorer file drag-and-drop for PDF,
  MP4, and MP3, inline Hide/Show, external opening, and inline playback of MP4
  and MP3. These checks were reported by the user and were not independently
  observed here.
- The user reported that dragging selected text from Copilot/browser into the
  note is rejected with a no-drop cursor. Local Wry source confirms that the
  Windows native drop target intercepts OS drops and rejects payloads without
  file paths before DOM `dragover` handlers run. The app now disables that
  handler on Windows and uses HTML5 drag-and-drop for text and files; file
  contents are imported through a Rust byte-based attachment command. Windows
  manual retest is pending. The user then confirmed text drop works but loses
  formatting compared with copy/paste. Visual drop and paste now use a shared
  sanitizer that preserves supported rich HTML; source mode converts it to
  Markdown. Retest of formatting preservation remains pending.
- Validation completed: 41 frontend tests, 30 Rust tests, frontend production
  build, Rust formatting check, the opt-in cross-app round-trip test, and x64
  MSI/NSIS bundle creation.
- Add Note from Clipboard is available in Notes, the toolbar, and via
  Ctrl+Shift+V. Rich clipboard HTML is sanitized and converted to Markdown;
  plain text is used when rich HTML is unavailable. Menu entries with keyboard
  shortcuts display those shortcuts at the right edge.

M7 follow-up remains in progress until formatted HTML5 text and file
drag-and-drop is retested on Windows in both editor modes. The user reports
that file drag-and-drop, Hide/Show, external opening, and inline MP4/MP3
playback work. Large-PDF Ollama summaries now use bounded chunks and report
progress; manual generation/cancellation verification remains pending.
Scanned-PDF OCR could not be exercised because Poppler/`pdftoppm` is
unavailable.

## Method

The audit compared notebook and note storage, migration behavior, notebook
lifecycle, archives, menus, toolbar, editor, search, attachments, AI,
QSettings versus Tauri settings, keyboard behavior, and explicit error handling.
Automated build/test evidence does not establish visual or workflow parity.

## Post-Fix Update - 2026-12-17

The following P0/P1 audit findings have been addressed in code:

- `open_notebook` now uses open-only validation and rejects directories without
  `notes.db` or required `notes`/`attachments` tables.
- Added a Rust `update_note_metadata` command with JSON-object validation.
- Added a Rust `move_note_to` command and connected React tree drag/drop,
  including child, above/below, and viewport/root moves.
- Replaced menu placeholders with real handlers for notebook, note, save,
  format, insert, view, and basic preferences actions.
- Added delete confirmations to both the toolbar and shortcut flows.
- Added attachment Markdown insertion for images and ordinary files.
- Added recent-notebook persistence and Ollama-model persistence.
- Added Ctrl+Z, Ctrl+Y, Ctrl+B, Ctrl+I, Escape search, search result focus,
  title Tab navigation, and live menu handlers.
- Added awaited orphan cleanup on notebook switching and native window close;
  failures keep the window open and are shown to the user.
- Added attachment Markdown insertion for images and ordinary files.
- Added Rust regressions for invalid open paths, metadata persistence, and
  hierarchy moves.

The remaining OCR, Whisper, cross-attachment Q&A, inline document/video previews,
full table editing, complete Preferences, and manual Windows parity verification
remain outstanding.

### M1 implementation update — 2026-12-17

- Note metadata is now loaded into the UI and attachment summaries are merged
  into the existing Python-compatible `attachment_summaries` metadata object.
- Saved summaries are displayed in the attachment panel.
- Rust metadata decoding now rejects malformed JSON and non-object values
  explicitly; note edits preserve metadata.
- Notebook switch and close wait for save/cleanup. Errors are visible; close is
  prevented when the operation fails.
- Regression tests cover Python-compatible metadata, metadata preservation, and
  referenced-versus-orphan cleanup behavior.
- Manual Windows close-failure and Python↔Tauri application round-trip
  verification remain pending.

### M2 implementation update — 2026-12-17

- Added original tree keyboard operations: Ctrl+Arrow for reorder/indent level,
  plain ArrowUp/ArrowDown for node navigation, Insert for child, Enter for
  sibling below, and Ctrl+Enter for sibling above.
- Active-note edits save successfully before navigation or hierarchy changes;
  failures stop the requested operation.
- Active title changes are reflected in the tree immediately.
- Search includes unsaved active-note content and discards results from
  superseded queries.
- Automated frontend verification passed; manual Windows keyboard/tree checks
  remain pending.

## Historical Executive Summary (2026-12-17 pre-M1–M6)

The Tauri implementation covers basic notebook, note, attachment, archive,
and text/PDF AI shells, but it is not feature-parity complete. Remaining gaps
include:

- OCR, media transcription, cross-attachment Q&A, and inline document/video
  previews.
- Table cell navigation, column sizing/persistence, and complete editor history.
- Full AI preferences, advanced hierarchy shortcuts, and unsaved-content search.
- Explorer drag/drop, attachment preview, and resizable attachment layout.
- Manual Windows workflow checks and Python↔Tauri notebook/archive round trips.

## Severity

- **Blocker**: corrupts data, invalidates existing data, or blocks core use.
- **High**: a major workflow or documented feature is missing/different.
- **Medium**: usable workflow is incomplete or inconsistent.
- **Low**: polish, discoverability, or non-critical visual differences.

## Historical Discrepancy Matrix (2026-12-17 pre-M1–M6)

### Notebook and Application Lifecycle

| Area | Original behavior | Tauri behavior | Severity | Assessment |
|---|---|---|---|---|
| Startup | Opens a starter `My Notebook` in the application data location. | Starts with no notebook. | High | Missing functionality |
| New notebook | Prompts for a notebook name and rejects existing non-empty folders. | Prompts for a parent folder and always creates `My Notebook`. | High | Behavioral/UI difference |
| Open notebook | Rejects folders without `notes.db`. | `open_notebook` now uses `open_existing` and validates `notes.db` plus required tables. | Blocker | Fixed |
| Window title | Sets `XreePad — <notebook name>` and status. | No title/status update for the open notebook. | Medium | UI difference |
| Recent notebooks | Stores up to 10 existing paths in `QSettings` and shows them under File. | No recent notebook state or menu entries. | High | Missing functionality/configuration |
| Switch/close cleanup | Saves the note and cleans orphan attachments at switch/close. | No automatic orphan cleanup; `cleanup_attachments` is not invoked. | High | Missing lifecycle behavior |
| Exit/close | Normal close and attachment-worker shutdown behavior. | File > Exit and native close both save and clean up before closing. | Low | Implemented; manual Windows verification pending |

### Note and Hierarchy Lifecycle

| Area | Original behavior | Tauri behavior | Severity | Assessment |
|---|---|---|---|---|
| Create sibling | Inserts above/below and focuses the new title. | Rust implements insertion; UI does not refocus/select title. | Medium | Behavioral difference |
| Live title tree | Updates selected tree title while typing. | Tree title refreshes only after refresh calls. | Medium | UI inconsistency |
| Delete | Confirms note and descendants, then selects the next note. | Confirms deletion and selects the next tree item after the deleted subtree, falling back to the previous item or an empty state. | High | Implemented; manual verification pending |
| Save | Debounced save plus explicit Ctrl+S; reports save failure. | 500 ms autosave plus Ctrl+S, but saves cannot be gated consistently. | Medium | Partial parity |
| Move/indent/outdent | Saves first and reports errors through a modal. | Calls Rust and refreshes, but command promises often lack catches. | Medium | Unhandled error condition |
| Drag/drop hierarchy | Supports child, sibling above/below, and root viewport drop. | React tree drag/drop and the Rust `move_note_to` command are implemented. | High | Implemented; manual verification pending |
| Title paste | Promotes the first non-empty pasted line from untouched `New note` to title. | No paste-title promotion logic. | Medium | Missing functionality |
| Search live state | Includes unsaved active title/Markdown. | Searches persisted notes after a 200 ms debounce. | Medium | Behavioral difference |
| Search results | Shows title and centered Markdown snippets; Enter/Escape navigation. | Shows titles only and `No matches`. | Medium | Missing UI/functionality |

### Editor

| Area | Original behavior | Tauri behavior | Severity | Assessment |
|---|---|---|---|---|
| Visual/source | Full Qt WebEngine editor plus Markdown source toggle. | Basic `contentEditable` and textarea with Markdown-it/Turndown conversion. | High | Significant difference |
| Undo/redo | Up to 100 editor states across note/source switches. | Browser/native undo only; no application history. | High | Missing functionality |
| Formatting | Bold, italic, strike, headings, quote, lists, code, link, table, horizontal rule. | Basic buttons exist; link, horizontal rule, and code are incomplete or absent. | High | Missing/incomplete |
| Link insertion | Link text/URL dialog and insertion. | No dedicated link action. | Medium | Missing functionality |
| Tables | Dialog, editable visual cells, navigation, widths, context menu, sizing. | Prompts for size and appends Markdown; no table metadata/navigation. | High | Missing/incomplete |
| Table metadata | Persists `metadata.table_widths`. | Rust exposes metadata in DTO but no update command. | High | Data compatibility problem |
| Literal tabs | Tab/Shift+Tab handling and round-trip Markdown tabs. | No custom Tab behavior. | Medium | Missing keyboard/behavior |
| Attachment insertion | Attaching inserts an image or Markdown link at the caret. | Attaching now appends an image/Markdown link and saves it. | High | Implemented; caret placement remains outstanding |
| Document preview | PDF, TXT, CSV, and Markdown inline previews with limits/fallback. | No inline preview. | High | Missing functionality |
| Video preview | Native controls, seeking, volume, and playback errors. | No preview/playback. | High | Missing functionality |
| Drag attachment | Drag Explorer files onto editor and insert at caret. | No editor/file drop handling. | High | Missing functionality |
| Attachment panel | Resizable and minimizes/restores. | Fixed-height section with restore/minimize only. | Medium | UI inconsistency |

### Attachments

| Area | Original behavior | Tauri behavior | Severity | Assessment |
|---|---|---|---|---|
| External open | Double-click/right-click/open with system app. | Double-click opens through Tauri; no context menu. | Medium | Partial parity |
| Attachment list | Per-active-note list with icon, context menu, summary/Q&A controls. | Per-note list with text Summarize/Ask buttons. | Medium | UI inconsistency |
| Orphan cleanup | Cleans unreferenced files through lifecycle flows. | Cleanup runs on notebook switch and close; errors prevent the switch/close and are reported. | High | Implemented; manual Windows verification pending |
| Attachment metadata | Table widths and AI summaries in note JSON. | Rust reads metadata but no update API. | High | Data compatibility |
| Saved summaries | Stored in note metadata and displayed in editor. | Summaries persist under `attachment_summaries` and display with their attachment rows. | High | Implemented; cross-app manual verification pending |
| Q&A | Inline temporary answer, progress, source labels, note invalidation. | Prompt-driven model/question and status-bar answer. | High | Missing behavior/UI |
| Cross-attachment Q&A | Queries supported note attachments with partial-read warnings. | Disabled and unavailable in UI. | High | Missing functionality |

### Text Extraction and AI

| Area | Original behavior | Tauri behavior | Severity | Assessment |
|---|---|---|---|---|
| Text formats | TXT, Markdown, CSV, PDF, OCR, and transcription pipeline. | TXT/Markdown/CSV/PDF extraction exists. | Medium | Partial |
| OCR | Tesseract OCR for scanned PDFs with configurable languages. | No Tesseract integration. | High | Missing functionality |
| Media transcription | faster-whisper for audio/video with model/language/timestamps. | No media extraction or Whisper. | High | Missing functionality |
| Ollama model | Preferences lists and validates installed models. | User enters model name for each action. | High | Missing configuration |
| Ollama URL | Loopback-only with persistent settings. | Default loopback URL passed by wrapper; no UI persistence. | High | Missing configuration |
| AI progress | Separate extraction/transcription and Ollama-generation progress/durations. | Summary extraction and chunk-generation progress appear in the status bar with cancellation between requests. | Medium | Partial |
| Citations | Summary/answer citations are validated. | Partial Rust source-marker validation for text/PDF. | Medium | Not fully equivalent |
| Concurrency | One worker and stale-note response protection. | No worker state or note-generation guard. | Medium | Behavioral difference |
| AI availability | Model discovery and persisted model validation. | No discovery/availability state. | High | Missing/error handling |

### Keyboard Shortcuts

Original shortcuts include Ctrl+S, Ctrl+Z, Ctrl+Y, Ctrl+F, Ctrl+N,
Ctrl+Shift+N, Ctrl+Delete, Ctrl+Shift+A, Ctrl+B, Ctrl+I, F2, Ctrl+Tab,
and tree/editor/table-specific keys.

| Shortcut/function | Original | Tauri | Assessment |
|---|---|---|---|
| Ctrl+S | Save note | Implemented | Present |
| Ctrl+F | Focus/select search | Implemented | Present |
| Ctrl+N | New root note | Implemented | Present |
| Ctrl+Shift+N | New child | Implemented | Present |
| Ctrl+Shift+A | Attach file | Implemented | Present |
| Ctrl+Delete | Delete with confirmation | Shortcut confirmation is present; toolbar delete also lacks confirmation | Partial |
| F2 | Focus/select title | Implemented | Present |
| Ctrl+Tab | Cycle between navigation and note editing | Toggles tree↔note; search remains available through Ctrl+F | Present |
| Enter from title | Focus editor | Implemented | Present |
| Ctrl+Z/Ctrl+Y | Editor undo/redo | No application-level handler | Missing |
| Ctrl+B/Ctrl+I | Bold/italic | No global editor shortcut | Missing |
| Escape | Clear search and focus tree | No handler | Missing |
| Arrow Down in search | Move to result | No handler | Missing |
| Tab/Shift+Tab in title | Editor/tree navigation | No title Backtab navigation | Missing |
| Tab/Shift+Tab in editor | Literal-tab indentation/focus behavior | No custom behavior | Missing |
| Tree ArrowUp/ArrowDown | Navigate between nodes | Navigates and selects adjacent nodes | Present |
| Tree Ctrl+Up/Down | Move note | Saves then moves active note | Present |
| Tree Ctrl+Left/Right | Outdent/indent | Saves then changes active note hierarchy | Present |
| Tree Insert | Create child | Saves then creates child | Present |
| Tree Enter/Ctrl+Enter | Sibling below/above | Enter creates below; Ctrl+Enter creates above | Present |
| Table Arrow/Tab navigation | Move among cells/rows | No table navigation | Missing |

### Configuration and Settings

| Area | Original | Tauri | Severity | Assessment |
|---|---|---|---|---|
| Settings storage | `QSettings("XreePad", "XreePad")`; recent and `ai/*` keys. | Writes JSON settings, but no UI reads/writes known keys. | High | Missing wiring |
| Speech model size | `ai/whisperModel`, default `base`. | No setting or UI | High | Missing |
| Speech language | `ai/whisperLanguage`, default `auto`. | No setting or UI | High | Missing |
| OCR language | `ai/ocrLanguage`, environment default `eng`, Tesseract discovery. | No setting or UI | High | Missing |
| Ollama model | `ai/ollamaModel`, validated from installed models. | Entered per operation; not persisted. | High | Missing |
| Ollama URL | Fixed loopback URL and timeout checks. | Default loopback; no UI persistence. | Medium | Partial |
| Tesseract command | `XREEPAD_TESSERACT_CMD` | No support | High | Missing |

### Data Compatibility

| Area | Finding | Severity | Recommendation |
|---|---|---|---|
| SQLite schema | Both implementations create compatible core tables and migrate metadata to user version 2. | Low | Preserve migration and add cross-app schema tests |
| Legacy metadata | Rust rejects malformed JSON and non-object metadata, matching Python's strict behavior. | Low | Keep strict parsing and cross-app regression coverage |
| Metadata writes | Tauri persists summary metadata while preserving other metadata keys; table-width editing/persistence is not surfaced in the UI. | Medium | Add table-width UI integration and round-trip tests |
| Existing summaries | Tauri reads/writes `attachment_summaries` while preserving other metadata keys. | Medium | Verify bidirectional compatibility against a Python-created summary fixture |
| Archive format | Format ID, version, filenames, and required tables are compatible. | Low | Add cross-app ZIP round-trip tests |
| Archive consistency | Python takes a SQLite backup snapshot; Rust copies the live database. | Medium | Export using SQLite backup/snapshot |
| Manifest | Python stores UTC ISO timestamp; Rust stores `portable-export`. | Low | Store a real UTC timestamp |
| Restore staging | Rust stages in system temp and renames to destination; Python stages beside destination. | Medium | Stage adjacent to destination and improve rollback |
| Archive validation | Both reject traversal/duplicates/symlinks, but Python validates before extraction. | Medium | Add malicious-archive tests |
| Attachment names | Both use UUID stored names, but Rust MIME inference is less complete. | Medium | Align MIME types and integrity checks |
| Timestamps | Python uses UTC ISO seconds; Rust can emit RFC3339 offset/fractional forms. | Low | Normalize shared format or treat display-only |
| Notebook open | Tauri validates existing databases for required tables and does not create missing notebooks when opening. | Low | Preserve open-only validation |
| Attachment paths | Rust has a character whitelist and containment check. | Low | Test Unicode/case-insensitive behavior |

### UI and Interaction Consistency

| Area | Finding | Severity | Recommendation |
|---|---|---|---|
| Menus | Menu items are placeholders and only set status text. | Core menu items now invoke handlers; unsupported rich-editor features still need deeper implementations. | Blocker | Fixed for core handlers |
| Toolbar | Text-only controls instead of original icons/tooltips/separators. | Medium | Align icons/tooltips and unavailable states |
| Missing menu entries | No Preferences or recent notebooks. | High | Implement remaining entries/actions |
| Status feedback | One footer; no timed save, modal error, or per-attachment progress. | Medium | Standardize progress/error/status components |
| Notes panel | No hierarchy widget semantics, renaming, reordering, or keyboard tree focus. | High | Implement an accessible tree |
| Splitters/layout | Fixed grid/panel height differs from resizable original splitters. | Medium | Restore resizable navigation/editor/attachment layout |
| App icon/About | Tauri bundle exists, but original icon/taskbar/About behavior is not implemented/audited. | Medium | Verify icon and About UI |
| Source mode toggle | Separate bottom button rather than a View menu checkable action. | Low | Align menu/checkable state |

### Unhandled Error Conditions

1. Move, indent, and outdent have inconsistent promise error handling.
2. Menu items silently report `${item} action`; unsupported actions give no real error/implementation signal.
3. Open Notebook cannot distinguish a missing notebook from an arbitrary directory.
4. Restore replacement/rollback behavior depends on Windows dialogs and is not fully modeled in UI code.
5. Attachment AI uses prompts and generic status text; no model discovery, cancellation, or worker-concurrency state.
6. Settings load/save have no schema validation, migration, or corrupted-JSON UI.
7. Visual/source conversion can lose unsupported HTML or return stale Markdown due to state timing.
8. Search debounce callbacks can race notebook changes and do not merge live unsaved state.
9. Attachment cleanup is backend-only and not reported during switch/close.
11. New/open/restore operations do not share original modal error conventions.

## Historical Priority Recommendations (2026-12-17 pre-M1–M6)

### P0 — Prevent Data Loss

1. Change Rust `open_notebook` to open-only: validate `notes.db` and required
   schema; create only in New Notebook.
2. Implement metadata update APIs and strict metadata round-trip tests.
3. Wire orphan cleanup into switch/close and display failures.

### P1 — Restore Core Functionality

1. Replace placeholder menus with real handlers and disabled states.
2. Insert attachment Markdown at the editor caret.
3. Implement tree drag/drop and keyboard hierarchy operations.
4. Implement undo/redo, Ctrl+B/Ctrl+I, search Escape/Down navigation, and
   tree/editor navigation shortcuts.
5. Implement a Preferences view for Ollama, Whisper, OCR, and loopback settings.

### P2 — Restore AI and Rich-Editor Depth

1. Implement OCR and Whisper support or clearly gate unsupported features.
2. Implement cross-attachment Q&A with partial-source warnings.
3. Persist/display summaries and table-width metadata.
4. Implement inline PDF/text/video previews and editor file drop.
5. Implement table editing/navigation/column sizing.

### P3 — Verification

1. Test opening a Python-created notebook in Tauri.
2. Verify legacy metadata, summaries, table widths, and attachment Markdown links in both directions.
3. Add Python-to-Tauri and Tauri-to-Python ZIP round-trip tests.
4. Run manual Windows tests for dialogs, drag/drop, external open, video/PDF,
   source/visual switching, and installed-app behavior.
