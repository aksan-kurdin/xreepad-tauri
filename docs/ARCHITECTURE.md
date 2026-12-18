# Target Architecture

## Frontend

React and strict TypeScript handle:

- Application shell, menus, toolbar, status, dialogs
- Note tree/navigation, search, title and editor state
- Rich editor, tables, attachment UI
- Keyboard/focus behavior
- Typed Tauri command calls
- Tauri event subscriptions

## Rust backend

Rust handles native operations:

- SQLite repository and legacy schema migration
- Hierarchical note transactions
- Attachment copy/delete/safe-path validation
- ZIP export and restore
- Settings
- Ollama loopback HTTP
- Text/PDF/CSV extraction and Tesseract
- Lexical retrieval
- Summary/Q&A orchestration
- OS integration

## Project structure

```text
src/
  app/
  components/
  features/
  services/
  types/
src-tauri/src/
  commands/
  domain/
  repositories/
  services/
  archive/
  settings/
```

## Communication

- Tauri commands for request/response operations
- Tauri events for AI extraction, transcription, generation, and completion progress
- `serde`/TypeScript DTOs for typed data
- No `any` in application code
- Stale task/note-generation checks for AI results

## Compatibility

The Rust repository opens existing `notes.db` files. It preserves:

- Table and column meanings
- UUID hex IDs
- Parent/sort-order hierarchy
- Markdown
- UTC timestamps
- Metadata JSON
- Attachment stored/original names
- ZIP format and backup behavior

Migrated copied fixtures must be tested before live compatibility can be claimed.

## Security

- Explicit Tauri capabilities and narrow permissions
- Notebook-relative paths only
- Stored-name regex and parent-directory validation
- Archive path, duplicate, symbolic-link, and manifest validation
- Ollama loopback host validation
- No remote upload of attachment content
- Structured errors rather than silent fallback
