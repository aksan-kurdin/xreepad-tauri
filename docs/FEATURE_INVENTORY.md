# Feature Inventory

Statuses use `Not Started` until implementation is validated.

| ID | Feature | Python implementation | Target implementation | Category | Complexity | Priority | Status |
|---|---|---|---|---|---|---|---|
| F001 | Starter notebook | `MainWindow.__init__` | Rust app-data path | Core/System | Medium | Core | Not Started |
| F002 | Notebook folder format | `NotebookStore` | Rust SQLite repository | Core | High | Core | Not Started |
| F003 | Create/open notebook | `_new_notebook`, `_open_notebook` | Rust commands/dialog | Core | Medium | Core | Not Started |
| F004 | Recent notebooks | `QSettings`, `_refresh_recent_notebooks` | Settings store | Supporting | Medium | Supporting | Not Started |
| F005 | Export notebook | `export_notebook` | Rust SQLite backup + ZIP | Core | High | Core | Not Started |
| F006 | Restore notebook | `restore_notebook` | Rust validated restore | Core | High | Core | Not Started |
| F007 | Hierarchical notes | `notes.parent_id`, `move_note_to` | Rust repository + React tree | Core | High | Core | Not Started |
| F008 | Create/delete notes | `create_note`, `delete_note` | Typed Rust commands | Core | High | Core | Not Started |
| F009 | Move/indent/outdent | `move_note`, `indent_note`, `outdent_note` | Rust transaction | Core | High | Core | Not Started |
| F010 | Tree drag/drop | `_move_note_by_drop`, `NoteTreeWidget` | React DnD + Rust | Core | High | Core | Not Started |
| F011 | Title editing/autosave | `title_edit`, `_schedule_save` | React debounce + Rust save | Core | High | Core | Not Started |
| F012 | Explicit save | `_save_note_now` | Shortcut + Rust command | Core | Medium | Core | Not Started |
| F013 | WYSIWYG editor | `NoteEditorView`, `editor.html` | React editor | Core | Very High | Core | Not Started |
| F014 | Markdown source mode | `_set_markdown_mode` | React source view | Core | High | Core | Not Started |
| F015 | Markdown conversion | `MARKDOWN`, `GfmMarkdownConverter` | Verified JS/Rust conversion | Core | High | Core | Not Started |
| F016 | Undo/redo | Bridge/history JS | Editor history | Core | High | Core | Not Started |
| F017 | Formatting/blocks | `_apply_editor_command`, `_apply_editor_block` | Editor commands | Supporting | Medium | Core | Not Started |
| F018 | Links/horizontal rule | `_insert_editor_link`, `_insert_editor_horizontal_rule` | Dialog/editor commands | Supporting | Medium | Supporting | Not Started |
| F019 | GFM tables | editor JavaScript | React table/editor | Core | High | Core | Not Started |
| F020 | Table navigation/resizing | editor JavaScript | React table handlers | Supporting | High | Supporting | Not Started |
| F021 | Table width metadata | `_update_table_widths` | SQLite metadata JSON | Supporting | High | Supporting | Not Started |
| F022 | Notebook search | `search_notes`, `_search_notes` | Rust search + React results | Core | Medium | Core | Not Started |
| F023 | Search snippets | `_search_snippet` | Shared snippet helper | Supporting | Medium | Supporting | Not Started |
| F024 | Literal tabs | editor JavaScript/event filter | React key handlers | Core | Medium | Core | Not Started |
| F025 | Paste title inference | `_title_from_pasted_text` | React paste handler | Supporting | Medium | Supporting | Not Started |
| F026 | Attach file | `add_attachment`, `_attach_file` | Tauri dialog + Rust copy | Core | High | Core | Not Started |
| F027 | Drag/drop attachments | `_handle_editor_file_drop` | Tauri/React drop handlers | Core | High | Core | Not Started |
| F028 | Safe attachment names | `attachment_path`, UUID suffix | Rust path validation | System | High | Core | Not Started |
| F029 | Attachment panel | `_refresh_attachment_list` | React resizable panel | Core | Medium | Core | Not Started |
| F030 | Open attachment | `QDesktopServices` | Tauri opener/native command | System | Medium | Core | Not Started |
| F031 | Inline images/links | `_attachment_markdown` | React asset rendering | Supporting | Medium | Core | Not Started |
| F032 | PDF preview | `QPdfView` | PDF.js/native candidate | Supporting | Very High | Supporting | Not Started |
| F033 | Text/CSV/Markdown preview | `_render_inline_attachment_content` | React bounded preview | Supporting | High | Supporting | Not Started |
| F034 | Video preview | `VideoPreviewOverlay` | React/HTML5 media | Supporting | Very High | Supporting | Not Started |
| F035 | Orphan cleanup | `cleanup_orphan_attachments` | Rust cleanup transaction | Core | High | Core | Not Started |
| F036 | Text extraction | `_extract_line_text` | Rust text extraction | Core | Medium | Core | Not Started |
| F037 | CSV extraction | `_extract_csv_text` | Rust CSV parser | Core | Medium | Core | Not Started |
| F038 | PDF extraction/OCR | `_extract_pdf_text`, `_extract_pdf_ocr_text` | Rust/PDF/Tesseract | Core | Very High | Core | Not Started |
| F039 | Tesseract languages | `available_tesseract_languages` | Rust subprocess | Supporting | Medium | Supporting | Not Started |
| F040 | Media transcription | `_transcribe_media` | Native/helper runtime | Optional | Very High | Supporting | Not Started |
| F041 | Lexical retrieval | `chunk_attachment_text`, `search_attachment_context` | Rust/TS retrieval | Core | Medium | Core | Not Started |
| F042 | Ollama client | `OllamaProvider` | Rust loopback client | Core | High | Core | Not Started |
| F043 | Ollama model discovery | `list_models`, `_select_ollama_model` | Rust command | Supporting | Medium | Supporting | Not Started |
| F044 | Attachment summary | `summarize_attachment` | Rust/TS summary task | Core | High | Core | Not Started |
| F045 | Saved summary | `_save_attachment_summary_result` | Metadata/Markdown storage | Supporting | High | Supporting | Not Started |
| F046 | Per-attachment Q&A | `answer_attachment_question` | Rust/TS AI task | Core | High | Core | Not Started |
| F047 | Cross-attachment Q&A | `_ask_across_note_attachments` | Rust task orchestration | Core | Very High | Core | Not Started |
| F048 | AI progress/cancel | `AttachmentAiWorker` | Tauri events/task cancellation | Supporting | High | Supporting | Not Started |
| F049 | AI preferences | `QSettings` | Tauri settings | Supporting | Medium | Supporting | Not Started |
| F050 | Menus/toolbar/status | `_create_actions`, toolbars | React/Tauri shell | Supporting | Medium | Core | Not Started |
| F051 | Keyboard navigation | `eventFilter`, tree key handlers | React focus/key handlers | Core | High | Core | Not Started |
| F052 | Dialogs/errors | `QDialog`, `QMessageBox` | React dialogs/status | Core | Medium | Core | Not Started |
| F053 | App icon/about | `_application_icon`, `_show_about_dialog` | Tauri bundle/React dialog | Supporting | Medium | Supporting | Not Started |
| F054 | Window close lifecycle | `closeEvent` | Tauri close lifecycle | System | High | Core | Not Started |

**Phase 2 count: 54 features.**

Difficulty relationships:

- F001-F006: notebook lifecycle and archive compatibility.
- F007-F025: hierarchy, editor, search, and note behavior.
- F026-F035: attachment storage and previews.
- F036-F049: extraction, retrieval, local AI, and preferences.
- F050-F054: shell, keyboard, system lifecycle.
