# Migration Mapping

| PySide6 | Tauri target |
|---|---|
| `QMainWindow` | React shell + Tauri window |
| Menu bar/toolbars/status | React shell or vetted Tauri menu |
| `QTreeWidget` | React tree |
| `QLineEdit` | React inputs |
| `QWebEngineView` | React rich editor |
| `QWebChannel` | Typed Tauri commands/callbacks |
| `QDialog`/`QMessageBox` | React dialogs |
| `QPdfView` | PDF.js/native candidate |
| `QMediaPlayer`/`QVideoWidget` | HTML5/native candidate |
| `QSettings` | Tauri store/config |
| `QFileDialog` | Tauri dialog plugin |
| `QDesktopServices` | Tauri opener/plugin |

| Python module | Target |
|---|---|
| `main.MainWindow` | React shell + Rust services |
| `main.EditorBridge` | React editor bridge |
| `main.AttachmentAiWorker` | Rust task + Tauri events |
| `storage.NotebookStore` | Rust repository |
| `storage.export/restore` | Rust archive service |
| `ai_providers.OllamaProvider` | Rust Ollama client |
| `attachment_text` | Extraction service |
| `attachment_context` | Chunk/retrieval service |
| `attachment_summary/question` | Rust/TS AI orchestration |

## Known uncertain differences

- Exact rich-editor selection/table behavior
- PDF rendering style
- HTML5 versus Qt video controls
- faster-whisper packaging
- Native menu accelerators
- Tauri local asset protocol behavior

Any difference must be recorded with original behavior, limitation, replacement, functional difference, and recommendation.
