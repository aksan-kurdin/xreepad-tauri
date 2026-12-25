mod ai;
mod archive;
mod attachment_text;
mod error;
mod repository;
mod settings;

use base64::Engine as _;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;

use archive::{export_notebook, restore_notebook};
use attachment_text::{ExtractionOptions, TranscriptSegment, WhisperLanguageList};
use error::AppError;
use repository::NotebookStore;

#[derive(Default)]
struct AiOperationRegistry {
    active: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl AiOperationRegistry {
    fn start(&self, operation_id: &str) -> Result<Arc<AtomicBool>, AppError> {
        if operation_id.trim().is_empty() || operation_id.len() > 128 {
            return Err(AppError::Message("Invalid AI operation ID.".into()));
        }
        let mut active = self
            .active
            .lock()
            .map_err(|_| AppError::Message("AI operation registry is unavailable.".into()))?;
        if !active.is_empty() {
            return Err(AppError::Message(
                "Another AI operation is already in progress.".into(),
            ));
        }
        let cancelled = Arc::new(AtomicBool::new(false));
        active.insert(operation_id.into(), Arc::clone(&cancelled));
        Ok(cancelled)
    }

    fn cancel(&self, operation_id: &str) -> Result<bool, AppError> {
        let active = self
            .active
            .lock()
            .map_err(|_| AppError::Message("AI operation registry is unavailable.".into()))?;
        let Some(cancelled) = active.get(operation_id) else {
            return Ok(false);
        };
        cancelled.store(true, Ordering::Relaxed);
        Ok(true)
    }

    fn finish(&self, operation_id: &str) -> Result<(), AppError> {
        self.active
            .lock()
            .map_err(|_| AppError::Message("AI operation registry is unavailable.".into()))?
            .remove(operation_id);
        Ok(())
    }
}

fn system_opener_path(path: &std::path::Path) -> String {
    let path = path.to_string_lossy();
    #[cfg(windows)]
    {
        if let Some(unc_path) = path.strip_prefix(r"\\?\UNC\") {
            return format!(r"\\{unc_path}");
        }
        if let Some(drive_path) = path.strip_prefix(r"\\?\") {
            return drive_path.to_owned();
        }
    }
    path.into_owned()
}

fn extraction_options(
    whisper_model: Option<String>,
    whisper_language: Option<String>,
    ocr_language: Option<String>,
) -> ExtractionOptions {
    let defaults = ExtractionOptions::default();
    ExtractionOptions {
        whisper_model: whisper_model.unwrap_or(defaults.whisper_model),
        whisper_language: whisper_language
            .filter(|language| !language.is_empty() && language != "auto"),
        ocr_language: ocr_language.unwrap_or(defaults.ocr_language),
    }
}

#[tauri::command]
fn get_settings(app: AppHandle) -> Result<HashMap<String, serde_json::Value>, AppError> {
    settings::load_settings(&app)
}

#[tauri::command]
fn save_settings(
    app: AppHandle,
    values: HashMap<String, serde_json::Value>,
) -> Result<(), AppError> {
    settings::save_settings(&app, &values)
}

#[tauri::command]
fn initialize_notebook(path: String) -> Result<String, AppError> {
    let store = NotebookStore::open_existing(&path)?;
    let root = store.root.to_string_lossy().into_owned();
    store.close()?;
    Ok(root)
}

#[tauri::command]
fn initialize_default_notebook(app: AppHandle) -> Result<String, AppError> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|error| AppError::Message(error.to_string()))?;
    let root = base.join("Notebooks").join("My Notebook");
    if root.join("notes.db").is_file() {
        let store = NotebookStore::open_existing(&root)?;
        let result = store.root.to_string_lossy().into_owned();
        store.close()?;
        return Ok(result);
    }
    let store = NotebookStore::open(&root)?;
    let result = store.root.to_string_lossy().into_owned();
    store.close()?;
    Ok(result)
}

#[tauri::command]
fn create_notebook(path: String) -> Result<String, AppError> {
    let root = std::path::Path::new(&path);
    if root.exists() && root.is_dir() {
        let database = root.join("notes.db");
        if database.is_file() {
            return open_notebook(path);
        }
        if root.read_dir()?.next().is_some() {
            return Err(AppError::Message(
                "The selected notebook folder is not empty".into(),
            ));
        }
    }
    let store = NotebookStore::open(root)?;
    let root = store.root.to_string_lossy().into_owned();
    store.close()?;
    Ok(root)
}

#[tauri::command]
fn open_notebook(path: String) -> Result<String, AppError> {
    let store = NotebookStore::open_existing(&path)?;
    let root = store.root.to_string_lossy().into_owned();
    store.close()?;
    Ok(root)
}

#[tauri::command]
fn update_note_metadata(
    path: String,
    note_id: String,
    metadata: serde_json::Value,
) -> Result<(), AppError> {
    let store = NotebookStore::open_existing(&path)?;
    store.update_note_metadata(&note_id, &metadata)?;
    store.close()
}

#[tauri::command]
fn move_note_to_command(
    path: String,
    note_id: String,
    parent_id: Option<String>,
    index: i64,
) -> Result<bool, AppError> {
    let store = NotebookStore::open_existing(&path)?;
    let changed = store.move_note_to(&note_id, parent_id.as_deref(), index)?;
    store.close()?;
    Ok(changed)
}

#[tauri::command]
fn move_notes_to_command(
    path: String,
    note_ids: Vec<String>,
    parent_id: Option<String>,
    index: i64,
) -> Result<bool, AppError> {
    let store = NotebookStore::open_existing(&path)?;
    let changed = store.move_notes_to(&note_ids, parent_id.as_deref(), index)?;
    store.close()?;
    Ok(changed)
}

#[tauri::command]
fn copy_notes_to_command(
    path: String,
    note_ids: Vec<String>,
    parent_id: Option<String>,
    index: i64,
) -> Result<Vec<String>, AppError> {
    let store = NotebookStore::open_existing(&path)?;
    let copies = store.copy_notes_to(&note_ids, parent_id.as_deref(), index)?;
    store.close()?;
    Ok(copies)
}

#[tauri::command]
fn export_notebook_command(notebook_path: String, archive_path: String) -> Result<(), AppError> {
    export_notebook(
        std::path::Path::new(&notebook_path),
        std::path::Path::new(&archive_path),
    )
}

#[tauri::command]
fn restore_notebook_command(
    archive_path: String,
    destination_path: String,
    replace_existing: bool,
) -> Result<Option<String>, AppError> {
    let backup = restore_notebook(
        std::path::Path::new(&archive_path),
        std::path::Path::new(&destination_path),
        replace_existing,
    )?;
    Ok(backup.map(|path| path.to_string_lossy().into_owned()))
}

#[tauri::command]
fn list_notes(path: String) -> Result<Vec<repository::NoteDto>, AppError> {
    let store = NotebookStore::open_existing(&path)?;
    let notes = store.list_notes()?;
    store.close()?;
    Ok(notes)
}

#[tauri::command]
fn create_note(path: String, title: String, parent_id: Option<String>) -> Result<String, AppError> {
    let store = NotebookStore::open_existing(&path)?;
    let id = store.create_note(&title, parent_id.as_deref())?;
    store.close()?;
    Ok(id)
}

#[tauri::command]
fn update_note(
    path: String,
    note_id: String,
    title: String,
    markdown: String,
) -> Result<(), AppError> {
    let store = NotebookStore::open_existing(&path)?;
    store.update_note(&note_id, &title, &markdown)?;
    store.close()
}

#[tauri::command]
fn delete_note(path: String, note_id: String) -> Result<(), AppError> {
    let store = NotebookStore::open_existing(&path)?;
    store.delete_note(&note_id)?;
    store.close()
}

#[tauri::command]
fn search_notes(path: String, query: String) -> Result<Vec<repository::NoteDto>, AppError> {
    let store = NotebookStore::open_existing(&path)?;
    let notes = store.search_notes(&query)?;
    store.close()?;
    Ok(notes)
}

#[tauri::command]
fn move_note_command(path: String, note_id: String, offset: i64) -> Result<bool, AppError> {
    let store = NotebookStore::open_existing(&path)?;
    let changed = store.move_note(&note_id, offset)?;
    store.close()?;
    Ok(changed)
}

#[tauri::command]
fn indent_note_command(path: String, note_id: String) -> Result<bool, AppError> {
    let store = NotebookStore::open_existing(&path)?;
    let changed = store.indent_note(&note_id)?;
    store.close()?;
    Ok(changed)
}

#[tauri::command]
fn outdent_note_command(path: String, note_id: String) -> Result<bool, AppError> {
    let store = NotebookStore::open_existing(&path)?;
    let changed = store.outdent_note(&note_id)?;
    store.close()?;
    Ok(changed)
}

#[tauri::command]
fn create_sibling_command(path: String, note_id: String, offset: i64) -> Result<String, AppError> {
    let store = NotebookStore::open_existing(&path)?;
    let id = store.create_sibling(&note_id, offset)?;
    store.close()?;
    Ok(id)
}

#[tauri::command]
fn add_attachment(
    path: String,
    note_id: String,
    source_path: String,
) -> Result<repository::AttachmentDto, AppError> {
    let store = NotebookStore::open_existing(&path)?;
    let attachment = store.add_attachment(&note_id, std::path::Path::new(&source_path))?;
    store.close()?;
    Ok(attachment)
}

#[tauri::command]
fn add_attachment_from_bytes(
    path: String,
    note_id: String,
    original_name: String,
    content_base64: String,
) -> Result<repository::AttachmentDto, AppError> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(content_base64)
        .map_err(|error| AppError::Message(format!("Invalid dropped attachment data: {error}")))?;
    let store = NotebookStore::open_existing(&path)?;
    let attachment = store.add_attachment_bytes(&note_id, &original_name, &bytes)?;
    store.close()?;
    Ok(attachment)
}

#[tauri::command]
fn list_attachments(
    path: String,
    note_id: String,
) -> Result<Vec<repository::AttachmentDto>, AppError> {
    let store = NotebookStore::open_existing(&path)?;
    let attachments = store.list_attachments(&note_id)?;
    store.close()?;
    Ok(attachments)
}

#[tauri::command]
fn open_attachment_externally(
    app: AppHandle,
    notebook_path: String,
    note_id: String,
    stored_name: String,
) -> Result<(), AppError> {
    let store = NotebookStore::open_existing(&notebook_path)?;
    let belongs_to_note = store
        .list_attachments(&note_id)?
        .iter()
        .any(|attachment| attachment.stored_name == stored_name);
    if !belongs_to_note {
        return Err(AppError::Message(
            "Attachment does not belong to the selected note".into(),
        ));
    }

    let path = store.attachment_path(&stored_name)?;
    if !path.is_file() {
        return Err(AppError::Message("Attachment file is missing".into()));
    }
    store.close()?;
    app.opener()
        .open_path(system_opener_path(&path), None::<String>)
        .map_err(|error| AppError::Message(error.to_string()))
}

#[tauri::command]
fn preview_attachment(
    path: String,
    note_id: String,
    stored_name: String,
) -> Result<repository::AttachmentPreviewDto, AppError> {
    let store = NotebookStore::open_existing(&path)?;
    let preview = store.preview_attachment(&note_id, &stored_name)?;
    store.close()?;
    Ok(preview)
}

#[tauri::command]
fn cleanup_attachments(path: String) -> Result<usize, AppError> {
    let store = NotebookStore::open_existing(&path)?;
    let removed = store.cleanup_orphan_attachments()?;
    store.close()?;
    Ok(removed)
}

#[tauri::command]
fn validate_ollama_url(url: String) -> Result<String, AppError> {
    ai::validate_ollama_url(&url)
}

#[tauri::command]
fn list_ollama_models(base_url: String) -> Result<Vec<String>, AppError> {
    ai::list_ollama_models(&base_url)
}

#[tauri::command]
fn list_tesseract_languages() -> Result<Vec<String>, AppError> {
    attachment_text::list_tesseract_languages()
}

#[tauri::command]
fn list_whisper_languages() -> WhisperLanguageList {
    attachment_text::list_whisper_languages()
}

#[tauri::command]
async fn summarize_attachment(
    app: AppHandle,
    registry: State<'_, AiOperationRegistry>,
    notebook_path: String,
    stored_name: String,
    model: String,
    ollama_url: Option<String>,
    operation_id: String,
    whisper_model: Option<String>,
    whisper_language: Option<String>,
    ocr_language: Option<String>,
) -> Result<String, AppError> {
    let cancelled = registry.start(&operation_id)?;
    let app = app.clone();
    let work_operation_id = operation_id.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let store = NotebookStore::open_existing(&notebook_path)?;
        let path = store.attachment_path(&stored_name)?;
        store.close()?;
        ai::summarize_attachment_with_options(
            &path,
            &model,
            ollama_url.as_deref().unwrap_or("http://127.0.0.1:11434"),
            &extraction_options(whisper_model, whisper_language, ocr_language),
            &work_operation_id,
            &cancelled,
            |progress| {
                app.emit("attachment-ai-progress", progress)
                    .map_err(|error| {
                        AppError::Message(format!("Could not report AI progress: {error}"))
                    })
            },
        )
    })
    .await;
    let result = match result {
        Ok(result) => result,
        Err(error) => Err(AppError::Message(format!("AI operation failed: {error}"))),
    };
    let finish_result = registry.finish(&operation_id);
    match (result, finish_result) {
        (Err(error), _) => Err(error),
        (Ok(_), Err(error)) => Err(error),
        (Ok(summary), Ok(())) => Ok(summary),
    }
}

#[tauri::command]
fn ask_attachment(
    notebook_path: String,
    stored_name: String,
    model: String,
    ollama_url: Option<String>,
    question: String,
    whisper_model: Option<String>,
    whisper_language: Option<String>,
    ocr_language: Option<String>,
) -> Result<ai::AiAnswer, AppError> {
    let store = NotebookStore::open_existing(&notebook_path)?;
    let path = store.attachment_path(&stored_name)?;
    store.close()?;
    ai::answer_attachment_with_options(
        &path,
        &model,
        ollama_url.as_deref().unwrap_or("http://127.0.0.1:11434"),
        &question,
        &extraction_options(whisper_model, whisper_language, ocr_language),
    )
}

#[tauri::command]
async fn ask_attachments(
    app: AppHandle,
    registry: State<'_, AiOperationRegistry>,
    notebook_path: String,
    note_id: String,
    stored_names: Vec<String>,
    model: String,
    ollama_url: Option<String>,
    question: String,
    operation_id: String,
    whisper_model: Option<String>,
    whisper_language: Option<String>,
    ocr_language: Option<String>,
) -> Result<ai::CrossAttachmentAnswer, AppError> {
    let cancelled = registry.start(&operation_id)?;
    let app = app.clone();
    let work_operation_id = operation_id.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let store = NotebookStore::open_existing(&notebook_path)?;
        let note_attachments = store.list_attachments(&note_id)?;
        let mut selected = Vec::new();
        for stored_name in &stored_names {
            let attachment = note_attachments
                .iter()
                .find(|attachment| attachment.stored_name == *stored_name)
                .ok_or_else(|| {
                    AppError::Message("An attachment does not belong to the selected note.".into())
                })?;
            selected.push((
                attachment.original_name.clone(),
                store.attachment_path(&attachment.stored_name)?,
            ));
        }
        store.close()?;
        ai::answer_attachments_with_options(
            &selected,
            &model,
            ollama_url.as_deref().unwrap_or("http://127.0.0.1:11434"),
            &question,
            &extraction_options(whisper_model, whisper_language, ocr_language),
            &work_operation_id,
            &cancelled,
            |progress| {
                app.emit("attachment-ai-progress", progress)
                    .map_err(|error| {
                        AppError::Message(format!("Could not report AI progress: {error}"))
                    })
            },
        )
    })
    .await;
    let result = match result {
        Ok(result) => result,
        Err(error) => Err(AppError::Message(format!("AI operation failed: {error}"))),
    };
    let finish_result = registry.finish(&operation_id);
    match (result, finish_result) {
        (Err(error), _) => Err(error),
        (Ok(_), Err(error)) => Err(error),
        (Ok(answer), Ok(())) => Ok(answer),
    }
}

#[tauri::command]
fn cancel_ai_operation(
    registry: State<'_, AiOperationRegistry>,
    operation_id: String,
) -> Result<bool, AppError> {
    registry.cancel(&operation_id)
}

#[tauri::command]
fn transcribe_attachment(
    notebook_path: String,
    note_id: String,
    stored_name: String,
    whisper_model: Option<String>,
    whisper_language: Option<String>,
) -> Result<Vec<TranscriptSegment>, AppError> {
    let store = NotebookStore::open_existing(&notebook_path)?;
    let attached_to_note = store
        .list_attachments(&note_id)?
        .iter()
        .any(|attachment| attachment.stored_name == stored_name);
    if !attached_to_note {
        return Err(AppError::Message(
            "Attachment does not belong to the selected note".into(),
        ));
    }
    let path = store.attachment_path(&stored_name)?;
    store.close()?;
    let options = extraction_options(whisper_model, whisper_language, None);
    attachment_text::transcribe_media(
        &path,
        &options.whisper_model,
        options.whisper_language.as_deref(),
    )
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AiOperationRegistry::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            get_settings,
            save_settings,
            initialize_notebook,
            create_notebook,
            open_notebook,
            export_notebook_command,
            restore_notebook_command,
            list_notes,
            create_note,
            update_note,
            delete_note,
            search_notes,
            move_note_command,
            indent_note_command,
            outdent_note_command,
            create_sibling_command,
            add_attachment,
            add_attachment_from_bytes,
            list_attachments,
            open_attachment_externally,
            preview_attachment,
            cleanup_attachments,
            validate_ollama_url,
            list_ollama_models,
            list_tesseract_languages,
            list_whisper_languages,
            summarize_attachment,
            ask_attachment,
            ask_attachments,
            cancel_ai_operation,
            transcribe_attachment,
            update_note_metadata,
            move_note_to_command,
            move_notes_to_command,
            copy_notes_to_command,
            initialize_default_notebook
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::{AiOperationRegistry, system_opener_path};
    use std::path::Path;

    #[test]
    fn system_opener_path_removes_windows_verbatim_prefixes() {
        assert_eq!(
            system_opener_path(Path::new(r"\\?\C:\notebook\attachments\file.pdf")),
            r"C:\notebook\attachments\file.pdf",
        );
        assert_eq!(
            system_opener_path(Path::new(r"\\?\UNC\server\share\file.pdf")),
            r"\\server\share\file.pdf",
        );
    }

    #[test]
    fn ai_registry_rejects_overlap_and_cancels_the_active_operation() {
        let registry = AiOperationRegistry::default();
        let cancelled = registry.start("first").unwrap();

        assert!(registry.start("second").is_err());
        assert!(registry.cancel("first").unwrap());
        assert!(cancelled.load(std::sync::atomic::Ordering::Relaxed));
        assert!(!registry.cancel("missing").unwrap());
        registry.finish("first").unwrap();
        assert!(registry.start("second").is_ok());
    }
}
