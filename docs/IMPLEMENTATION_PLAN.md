# Implementation Plan

## Stage 1: Foundation

Create Tauri 2, React, TypeScript, Vite, and Rust foundation. Verify frontend build and Rust compilation.

## Stage 2: Application shell

Implement layout, menus, toolbar, status, navigation shell, dialogs, and XreePad branding.

## Stage 3: Core services

Implement settings, errors/logging, SQLite repository, path validation, and archive foundations.

## Stage 4: Notebook lifecycle

Create/open notebooks, recent notebooks, export/restore, and close cleanup.

## Stage 5: Notes and hierarchy

Implement note CRUD, ordering, indentation, drag/drop, search, title editing, and autosave.

## Stage 6: Rich editor

Implement Markdown source mode, visual editing, formatting, undo/redo, links, tabs, tables, and metadata.

## Stage 7: Attachments

Implement copy/drop, safe names, active-note panel, previews, external opening, and orphan cleanup.

## Stage 8: Text and AI

Implement extraction, OCR, transcription decision, lexical retrieval, Ollama summaries, and Q&A.

## Stage 9: Refinement

Implement shortcuts, focus, accessibility, responsive layout, icons, and error feedback.

## Stage 10: Testing

Run unit, integration, archive compatibility, and manual behavior tests.

## Stage 11: Packaging

Build Windows executable/installer and verify installed startup.

## Validation

Use `npm run build`, `cargo check/test`, `npm run tauri dev/build`, and Windows manual smoke tests. Record actual results in `DEVELOPMENT_LOG.md`.
