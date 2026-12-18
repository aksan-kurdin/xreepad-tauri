# Original Application Analysis

## Application summary

XreePad is a local-first desktop hierarchical notes application implemented in Python/PySide6. A notebook is a folder containing `notes.db` and an `attachments/` directory.

The source project remains read-only. It contains pre-existing uncommitted changes and must not be reverted or modified.

## Project structure

- `pyproject.toml`: Python package metadata and dependencies
- `src/xreepad/main.py`: main window, UI, editor bridge, workers, menus, shortcuts, dialogs
- `src/xreepad/storage.py`: SQLite repository and ZIP archive handling
- `src/xreepad/ai_providers.py`: loopback-restricted Ollama client
- `src/xreepad/attachment_text.py`: PDF/text/CSV/media extraction and OCR/transcription
- `src/xreepad/attachment_context.py`: lexical chunking and retrieval
- `src/xreepad/attachment_summary.py`: source-grounded summaries
- `src/xreepad/attachment_question.py`: source-grounded Q&A
- `src/xreepad/resources/editor.html`: custom rich-editor HTML/JavaScript
- `src/xreepad/resources/icons/`: SVG and Windows icon assets
- `tests/`: unittest coverage for storage, UI, extraction, AI, and Markdown behavior

## Technologies

- Python 3.11+
- PySide6 6.8+
- Qt Widgets, WebEngine, WebChannel, PDF, Multimedia
- `markdown-it-py`
- `markdownify`
- Optional `faster-whisper` and `av`
- SQLite
- Tesseract executable
- Local Ollama HTTP API
- ZIP archives

## Data model

`notes.db` contains:

- `notes`: `id`, `parent_id`, `title`, `markdown`, `sort_order`, `created_at`, `updated_at`, `metadata`
- `attachments`: `id`, `note_id`, `stored_name`, `original_name`, `content_type`, `file_size`, `added_at`

User-version 1 schemas are migrated in-place to add the JSON `metadata` column and set user-version 2.

Attachments use UUID-like stored names and original names are retained for display.

## Archive format

Export creates a ZIP containing a SQLite backup, copied attachment directory, and `manifest.json` with format `xreepad-notebook`, version `1`, and UTC timestamp.

Restore rejects unsafe paths, duplicate entries, symbolic links, invalid manifests, missing required files/tables, and SQLite integrity failures. Existing destinations are renamed to timestamped backup folders when replacement is approved.

## Major features

- Notebook create/open/recent list
- Hierarchical notes and drag/drop
- Note title editing and autosave
- WYSIWYG and Markdown source editing
- Formatting, links, tables, undo/redo
- Notebook search and snippets
- Attachments, previews, external opening, cleanup
- PDF text/OCR
- TXT/CSV/Markdown previews and extraction
- Audio/video transcription
- Lexical context retrieval
- Ollama summaries and Q&A
- Preferences and progress feedback
- Export/restore and Windows integration

## UI structure

- File/Edit/Notes/Format/Insert/View/Help menus
- Note operation and editor toolbar
- Search/tree navigation panel
- Title field
- Rich editor/source editor
- Resizable attachment panel
- Status bar
- Custom dialogs and context menus

## Migration risks

1. Rich-editor DOM, selection, table, and Markdown round-trip parity.
2. PDF preview and extraction parity.
3. Video local asset and playback behavior.
4. faster-whisper packaging and runtime compatibility.
5. Tesseract discovery and language handling.
6. Ollama loopback security and citation grounding.
7. Exact SQLite and archive compatibility.
8. Qt shortcut/focus differences.

## Proposed target architecture

React/TypeScript owns UI state and interaction. Rust/Tauri owns native operations: SQLite, attachments, archives, settings, process integration, extraction, Ollama, and data validation.

Communication uses typed Tauri commands and events. Tauri capabilities must remain narrow.
