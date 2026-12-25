use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use base64::Engine as _;
use rusqlite::{Connection, Error as SqliteError, Transaction, types::Type};
use serde::Serialize;

use crate::error::AppError;

const TEXT_PREVIEW_LIMIT: u64 = 2 * 1024 * 1024;
const TEXT_PREVIEW_CHARACTER_LIMIT: usize = 50_000;
const BINARY_PREVIEW_LIMIT: u64 = 20 * 1024 * 1024;
const CSV_PREVIEW_ROW_LIMIT: usize = 100;
const CSV_PREVIEW_COLUMN_LIMIT: usize = 50;
const CSV_PREVIEW_FIELD_LIMIT: usize = 4096;

fn metadata_from_row(row: &rusqlite::Row<'_>, index: usize) -> rusqlite::Result<serde_json::Value> {
    let text: String = row.get(index)?;
    let metadata: serde_json::Value = serde_json::from_str(&text).map_err(|error| {
        SqliteError::FromSqlConversionFailure(index, Type::Text, Box::new(error))
    })?;
    if !metadata.is_object() {
        return Err(SqliteError::FromSqlConversionFailure(
            index,
            Type::Text,
            Box::new(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "Note metadata must be a JSON object",
            )),
        ));
    }
    Ok(metadata)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentPreviewDto {
    pub kind: String,
    pub content_type: String,
    pub text: Option<String>,
    pub rows: Option<Vec<Vec<String>>>,
    pub data_base64: Option<String>,
    pub truncated: bool,
}

pub struct NotebookStore {
    connection: Connection,
    pub root: PathBuf,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteDto {
    pub id: String,
    pub parent_id: Option<String>,
    pub title: String,
    pub markdown: String,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
    pub metadata: serde_json::Value,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentDto {
    pub id: String,
    pub note_id: String,
    pub stored_name: String,
    pub original_name: String,
    pub content_type: String,
    pub file_size: i64,
    pub added_at: String,
}

fn selected_note_roots(notes: &[NoteDto], note_ids: &[String]) -> Result<Vec<String>, AppError> {
    let notes_by_id: HashMap<&str, &NoteDto> =
        notes.iter().map(|note| (note.id.as_str(), note)).collect();
    let selected: HashSet<&str> = note_ids.iter().map(String::as_str).collect();
    let mut seen = HashSet::new();
    let mut roots = Vec::new();

    for note_id in note_ids {
        if !seen.insert(note_id.as_str()) {
            continue;
        }
        let note = notes_by_id
            .get(note_id.as_str())
            .ok_or_else(|| AppError::Message(format!("Note does not exist: {note_id}")))?;
        let mut parent_id = note.parent_id.as_deref();
        let mut has_selected_ancestor = false;
        while let Some(ancestor_id) = parent_id {
            if selected.contains(ancestor_id) {
                has_selected_ancestor = true;
                break;
            }
            parent_id = notes_by_id
                .get(ancestor_id)
                .and_then(|ancestor| ancestor.parent_id.as_deref());
        }
        if !has_selected_ancestor {
            roots.push(note_id.clone());
        }
    }

    if roots.is_empty() {
        return Err(AppError::Message("Select at least one note".into()));
    }
    Ok(roots)
}

fn copy_note_branch(
    transaction: &Transaction<'_>,
    source: &NoteDto,
    parent_id: Option<&str>,
    sort_order: i64,
    children_by_parent: &HashMap<Option<String>, Vec<NoteDto>>,
    attachments_root: &Path,
    copied_files: &mut Vec<PathBuf>,
) -> Result<String, AppError> {
    let attachments = {
        let mut statement = transaction.prepare(
            "SELECT id, note_id, stored_name, original_name, content_type, file_size, added_at
             FROM attachments WHERE note_id = ? ORDER BY added_at, original_name COLLATE NOCASE",
        )?;
        let rows = statement.query_map([source.id.as_str()], |row| {
            Ok(AttachmentDto {
                id: row.get(0)?,
                note_id: row.get(1)?,
                stored_name: row.get(2)?,
                original_name: row.get(3)?,
                content_type: row.get(4)?,
                file_size: row.get(5)?,
                added_at: row.get(6)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>()?
    };

    let mut attachment_names = HashMap::new();
    let mut copied_attachments = Vec::new();
    for attachment in attachments {
        if attachment.stored_name.is_empty()
            || attachment.stored_name.chars().any(|character| {
                !character.is_ascii_alphanumeric() && !matches!(character, '.' | '_' | '-')
            })
            || attachment.stored_name.starts_with('.')
        {
            return Err(AppError::Message("Attachment path is invalid".into()));
        }
        let source_path = attachments_root
            .join(&attachment.stored_name)
            .canonicalize()?;
        if source_path.parent() != Some(attachments_root) || !source_path.is_file() {
            return Err(AppError::Message(
                "Attachment is missing or outside the notebook".into(),
            ));
        }

        let suffix = Path::new(&attachment.stored_name)
            .extension()
            .and_then(|value| value.to_str())
            .filter(|value| {
                value.len() <= 10
                    && value
                        .chars()
                        .all(|character| character.is_ascii_alphanumeric())
            })
            .map(|value| format!(".{}", value.to_lowercase()))
            .unwrap_or_default();
        let stored_name = format!("{}{suffix}", uuid::Uuid::new_v4().simple());
        let destination = attachments_root.join(&stored_name);
        copied_files.push(destination.clone());
        std::fs::copy(source_path, &destination)?;

        attachment_names.insert(attachment.stored_name.clone(), stored_name.clone());
        copied_attachments.push((attachment, stored_name));
    }

    let mut markdown = source.markdown.clone();
    let mut metadata = source.metadata.clone();
    if let Some(metadata) = metadata.as_object_mut() {
        for key in [
            "attachment_summaries",
            "attachment_display_modes",
            "image_widths",
        ] {
            if let Some(values) = metadata
                .get_mut(key)
                .and_then(serde_json::Value::as_object_mut)
            {
                let remapped: Vec<_> = attachment_names
                    .iter()
                    .filter_map(|(old_name, new_name)| {
                        values
                            .remove(old_name)
                            .map(|value| (new_name.clone(), value))
                    })
                    .collect();
                values.extend(remapped);
            }
        }
    }
    for (old_name, new_name) in &attachment_names {
        markdown = markdown.replace(
            &format!("attachments/{old_name}"),
            &format!("attachments/{new_name}"),
        );
    }

    let note_id = uuid::Uuid::new_v4().simple().to_string();
    let now = NotebookStore::utc_now();
    transaction.execute(
        "INSERT INTO notes(id, parent_id, title, markdown, sort_order, created_at, updated_at, metadata)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        rusqlite::params![
            note_id,
            parent_id,
            source.title,
            markdown,
            sort_order,
            now,
            now,
            serde_json::to_string(&metadata)?,
        ],
    )?;

    for (attachment, stored_name) in copied_attachments {
        transaction.execute(
            "INSERT INTO attachments(id, note_id, stored_name, original_name, content_type, file_size, added_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)",
            rusqlite::params![
                uuid::Uuid::new_v4().simple().to_string(),
                note_id,
                stored_name,
                attachment.original_name,
                attachment.content_type,
                attachment.file_size,
                now,
            ],
        )?;
    }

    if let Some(children) = children_by_parent.get(&Some(source.id.clone())) {
        for (index, child) in children.iter().enumerate() {
            copy_note_branch(
                transaction,
                child,
                Some(&note_id),
                index as i64,
                children_by_parent,
                attachments_root,
                copied_files,
            )?;
        }
    }
    Ok(note_id)
}

impl NotebookStore {
    pub fn open(root: impl AsRef<Path>) -> Result<Self, AppError> {
        let root = root.as_ref().to_path_buf();
        std::fs::create_dir_all(&root)?;
        std::fs::create_dir_all(root.join("attachments"))?;

        let connection = Connection::open(root.join("notes.db"))?;
        connection.execute_batch("PRAGMA foreign_keys = ON")?;

        let store = Self { connection, root };
        store.initialize_schema()?;
        Ok(store)
    }

    pub fn open_existing(root: impl AsRef<Path>) -> Result<Self, AppError> {
        let root = root.as_ref().to_path_buf();
        if !root.is_dir() {
            return Err(AppError::Message(format!(
                "Notebook folder was not found: {}",
                root.display()
            )));
        }
        let database = root.join("notes.db");
        if !database.is_file() {
            return Err(AppError::Message(format!(
                "This folder is not a notebook (missing notes.db): {}",
                root.display()
            )));
        }
        let connection = Connection::open(&database)?;
        connection.execute_batch("PRAGMA foreign_keys = ON")?;
        let required_tables: i64 = connection.query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name IN ('notes', 'attachments')",
            [],
            |row| row.get(0),
        )?;
        if required_tables != 2 {
            return Err(AppError::Message(
                "Notebook database is missing required tables".into(),
            ));
        }
        let store = Self { connection, root };
        store.initialize_schema()?;
        Ok(store)
    }

    fn initialize_schema(&self) -> Result<(), AppError> {
        self.connection.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS notes (
                id TEXT PRIMARY KEY,
                parent_id TEXT REFERENCES notes(id) ON DELETE CASCADE,
                title TEXT NOT NULL,
                markdown TEXT NOT NULL DEFAULT '',
                sort_order INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS notes_parent_order
                ON notes(parent_id, sort_order, title);

            CREATE TABLE IF NOT EXISTS attachments (
                id TEXT PRIMARY KEY,
                note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
                stored_name TEXT NOT NULL UNIQUE,
                original_name TEXT NOT NULL,
                content_type TEXT NOT NULL,
                file_size INTEGER NOT NULL,
                added_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS attachments_note_id
                ON attachments(note_id);
            "#,
        )?;

        let version: i64 = self
            .connection
            .query_row("PRAGMA user_version", [], |row| row.get(0))?;

        if version < 2 {
            let has_metadata = self.connection.query_row(
                "SELECT COUNT(*) FROM pragma_table_info('notes') WHERE name = 'metadata'",
                [],
                |row| row.get::<_, i64>(0),
            )? > 0;

            if !has_metadata {
                self.connection.execute(
                    "ALTER TABLE notes ADD COLUMN metadata TEXT NOT NULL DEFAULT '{}'",
                    [],
                )?;
            }
            self.connection.execute_batch("PRAGMA user_version = 2;")?;
        }

        Ok(())
    }

    pub fn attachment_path(&self, stored_name: &str) -> Result<PathBuf, AppError> {
        if stored_name.is_empty()
            || stored_name.chars().any(|character| {
                !character.is_ascii_alphanumeric() && !matches!(character, '.' | '_' | '-')
            })
            || stored_name.starts_with('.')
        {
            return Err(AppError::Message("Attachment path is invalid".into()));
        }

        let root = self.root.join("attachments").canonicalize()?;
        let path = root.join(stored_name);
        if path.parent() != Some(root.as_path()) {
            return Err(AppError::Message(
                "Attachment path escapes the notebook".into(),
            ));
        }
        if path.exists() {
            let resolved = path.canonicalize()?;
            if resolved.parent() != Some(root.as_path()) {
                return Err(AppError::Message(
                    "Attachment path resolves outside the notebook".into(),
                ));
            }
            return Ok(resolved);
        }
        Ok(path)
    }

    #[cfg(test)]
    pub fn note_count(&self) -> Result<i64, AppError> {
        Ok(self
            .connection
            .query_row("SELECT COUNT(*) FROM notes", [], |row| row.get(0))?)
    }

    pub fn close(self) -> Result<(), AppError> {
        self.connection
            .close()
            .map_err(|(_, error)| AppError::Sqlite(error))
    }

    fn utc_now() -> String {
        chrono::Utc::now().to_rfc3339()
    }

    pub fn list_notes(&self) -> Result<Vec<NoteDto>, AppError> {
        let mut statement = self.connection.prepare(
            "SELECT id, parent_id, title, markdown, sort_order, created_at, updated_at, metadata
             FROM notes
             ORDER BY COALESCE(parent_id, ''), sort_order, title COLLATE NOCASE",
        )?;
        let rows = statement.query_map([], |row| {
            Ok(NoteDto {
                id: row.get(0)?,
                parent_id: row.get(1)?,
                title: row.get(2)?,
                markdown: row.get(3)?,
                sort_order: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
                metadata: metadata_from_row(row, 7)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
    }

    pub fn preview_attachment(
        &self,
        note_id: &str,
        stored_name: &str,
    ) -> Result<AttachmentPreviewDto, AppError> {
        let belongs_to_note: bool = self.connection.query_row(
            "SELECT EXISTS(SELECT 1 FROM attachments WHERE note_id = ? AND stored_name = ?)",
            [note_id, stored_name],
            |row| row.get(0),
        )?;
        if !belongs_to_note {
            return Err(AppError::Message(
                "Attachment does not belong to the selected note".into(),
            ));
        }

        let attachment_root = self.root.join("attachments").canonicalize()?;
        let path = self.attachment_path(stored_name)?.canonicalize()?;
        if path.parent() != Some(attachment_root.as_path()) || !path.is_file() {
            return Err(AppError::Message(
                "Attachment is missing or outside the notebook".into(),
            ));
        }
        let file_size = path.metadata()?.len();
        let extension = path
            .extension()
            .and_then(|value| value.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase();

        let preview = match extension.as_str() {
            "txt" => {
                if file_size > TEXT_PREVIEW_LIMIT {
                    return Err(AppError::Message("Text preview is limited to 2 MiB".into()));
                }
                let text = std::fs::read_to_string(path)?;
                let mut characters = text.chars();
                let preview_text: String = characters
                    .by_ref()
                    .take(TEXT_PREVIEW_CHARACTER_LIMIT)
                    .collect();
                AttachmentPreviewDto {
                    kind: "text".into(),
                    content_type: "text/plain".into(),
                    text: Some(preview_text),
                    rows: None,
                    data_base64: None,
                    truncated: characters.next().is_some(),
                }
            }
            "md" | "markdown" => {
                if file_size > TEXT_PREVIEW_LIMIT {
                    return Err(AppError::Message(
                        "Markdown preview is limited to 2 MiB".into(),
                    ));
                }
                let text = std::fs::read_to_string(path)?;
                let mut characters = text.chars();
                let preview_text: String = characters
                    .by_ref()
                    .take(TEXT_PREVIEW_CHARACTER_LIMIT)
                    .collect();
                AttachmentPreviewDto {
                    kind: "markdown".into(),
                    content_type: "text/markdown".into(),
                    text: Some(preview_text),
                    rows: None,
                    data_base64: None,
                    truncated: characters.next().is_some(),
                }
            }
            "csv" => {
                if file_size > TEXT_PREVIEW_LIMIT {
                    return Err(AppError::Message("CSV preview is limited to 2 MiB".into()));
                }
                let mut reader = csv::ReaderBuilder::new()
                    .flexible(true)
                    .has_headers(false)
                    .from_path(path)
                    .map_err(|error| {
                        AppError::Message(format!("Could not read CSV preview: {error}"))
                    })?;
                let mut rows = Vec::new();
                let mut truncated = false;
                for record in reader.records() {
                    let record = record.map_err(|error| {
                        AppError::Message(format!("Could not parse CSV preview: {error}"))
                    })?;
                    if rows.len() >= CSV_PREVIEW_ROW_LIMIT {
                        truncated = true;
                        break;
                    }
                    if record.len() > CSV_PREVIEW_COLUMN_LIMIT {
                        truncated = true;
                    }
                    let row = record
                        .iter()
                        .take(CSV_PREVIEW_COLUMN_LIMIT)
                        .map(|field| {
                            let mut characters = field.chars();
                            let value: String =
                                characters.by_ref().take(CSV_PREVIEW_FIELD_LIMIT).collect();
                            if characters.next().is_some() {
                                truncated = true;
                            }
                            value
                        })
                        .collect();
                    rows.push(row);
                }
                AttachmentPreviewDto {
                    kind: "csv".into(),
                    content_type: "text/csv".into(),
                    text: None,
                    rows: Some(rows),
                    data_base64: None,
                    truncated,
                }
            }
            "pdf" | "mp4" | "m4v" | "webm" | "ogv" | "mov" | "mkv" | "avi" | "png" | "jpg"
            | "jpeg" | "gif" | "webp" | "bmp" | "tif" | "tiff" | "ico" | "avif" | "svg" | "aac"
            | "flac" | "m4a" | "mp3" | "oga" | "ogg" | "opus" | "wav" | "wma" => {
                if file_size > BINARY_PREVIEW_LIMIT {
                    return Err(AppError::Message(
                        "Image, audio, PDF, and video previews are limited to 20 MiB".into(),
                    ));
                }
                let (kind, content_type) = match extension.as_str() {
                    "pdf" => ("pdf", "application/pdf"),
                    "mp4" | "m4v" => ("video", "video/mp4"),
                    "webm" => ("video", "video/webm"),
                    "ogv" => ("video", "video/ogg"),
                    "mov" => ("video", "video/quicktime"),
                    "mkv" => ("video", "video/x-matroska"),
                    "avi" => ("video", "video/x-msvideo"),
                    "png" => ("image", "image/png"),
                    "jpg" | "jpeg" => ("image", "image/jpeg"),
                    "gif" => ("image", "image/gif"),
                    "webp" => ("image", "image/webp"),
                    "bmp" => ("image", "image/bmp"),
                    "tif" | "tiff" => ("image", "image/tiff"),
                    "ico" => ("image", "image/x-icon"),
                    "avif" => ("image", "image/avif"),
                    "svg" => ("image", "image/svg+xml"),
                    "aac" => ("audio", "audio/aac"),
                    "flac" => ("audio", "audio/flac"),
                    "m4a" => ("audio", "audio/mp4"),
                    "mp3" => ("audio", "audio/mpeg"),
                    "oga" | "ogg" | "opus" => ("audio", "audio/ogg"),
                    "wav" => ("audio", "audio/wav"),
                    _ => ("audio", "audio/x-ms-wma"),
                };
                let bytes = std::fs::read(path)?;
                AttachmentPreviewDto {
                    kind: kind.into(),
                    content_type: content_type.into(),
                    text: None,
                    rows: None,
                    data_base64: Some(base64::engine::general_purpose::STANDARD.encode(bytes)),
                    truncated: false,
                }
            }
            _ => {
                return Err(AppError::Message(
                    "Inline preview is available for TXT, CSV, Markdown, PDF, MP4, MOV, and WebM files".into(),
                ));
            }
        };
        Ok(preview)
    }

    pub fn get_note(&self, note_id: &str) -> Result<Option<NoteDto>, AppError> {
        let mut statement = self.connection.prepare(
            "SELECT id, parent_id, title, markdown, sort_order, created_at, updated_at, metadata
             FROM notes WHERE id = ?",
        )?;
        let mut rows = statement.query([note_id])?;
        if let Some(row) = rows.next()? {
            Ok(Some(NoteDto {
                id: row.get(0)?,
                parent_id: row.get(1)?,
                title: row.get(2)?,
                markdown: row.get(3)?,
                sort_order: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
                metadata: metadata_from_row(row, 7)?,
            }))
        } else {
            Ok(None)
        }
    }

    pub fn create_note(&self, title: &str, parent_id: Option<&str>) -> Result<String, AppError> {
        if let Some(parent_id) = parent_id {
            let exists: i64 = self.connection.query_row(
                "SELECT COUNT(*) FROM notes WHERE id = ?",
                [parent_id],
                |row| row.get(0),
            )?;
            if exists == 0 {
                return Err(AppError::Message("Parent note does not exist".into()));
            }
        }
        let next_order: i64 = self.connection.query_row(
            "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM notes WHERE parent_id IS ?",
            [parent_id],
            |row| row.get(0),
        )?;
        let id = uuid::Uuid::new_v4().simple().to_string();
        let now = Self::utc_now();
        self.connection.execute(
            "INSERT INTO notes(id, parent_id, title, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)",
            (&id, parent_id, title, next_order, &now, &now),
        )?;
        Ok(id)
    }

    pub fn update_note(&self, note_id: &str, title: &str, markdown: &str) -> Result<(), AppError> {
        let changed = self.connection.execute(
            "UPDATE notes SET title = ?, markdown = ?, updated_at = ? WHERE id = ?",
            (title, markdown, Self::utc_now(), note_id),
        )?;
        if changed == 0 {
            return Err(AppError::Message("Note does not exist".into()));
        }
        Ok(())
    }

    pub fn update_note_metadata(
        &self,
        note_id: &str,
        metadata: &serde_json::Value,
    ) -> Result<(), AppError> {
        if !metadata.is_object() {
            return Err(AppError::Message(
                "Note metadata must be a JSON object".into(),
            ));
        }
        let serialized = serde_json::to_string(metadata)?;
        let changed = self.connection.execute(
            "UPDATE notes SET metadata = ?, updated_at = ? WHERE id = ?",
            (&serialized, Self::utc_now(), note_id),
        )?;
        if changed == 0 {
            return Err(AppError::Message("Note does not exist".into()));
        }
        Ok(())
    }

    pub fn delete_note(&self, note_id: &str) -> Result<(), AppError> {
        let exists: i64 = self.connection.query_row(
            "SELECT COUNT(*) FROM notes WHERE id = ?",
            [note_id],
            |row| row.get(0),
        )?;
        if exists == 0 {
            return Err(AppError::Message("Note does not exist".into()));
        }
        self.connection
            .execute("DELETE FROM notes WHERE id = ?", [note_id])?;
        Ok(())
    }

    pub fn search_notes(&self, query: &str) -> Result<Vec<NoteDto>, AppError> {
        let term = query.trim().to_lowercase();
        if term.is_empty() {
            return Ok(Vec::new());
        }
        let notes = self.list_notes()?;
        Ok(notes
            .into_iter()
            .filter(|note| {
                note.title.to_lowercase().contains(&term)
                    || note.markdown.to_lowercase().contains(&term)
            })
            .collect())
    }

    fn siblings(&self, note_id: &str) -> Result<(Option<String>, Vec<String>, usize), AppError> {
        let note = self
            .get_note(note_id)?
            .ok_or_else(|| AppError::Message(format!("Note does not exist: {note_id}")))?;
        let mut statement = self.connection.prepare(
            "SELECT id FROM notes WHERE parent_id IS ? ORDER BY sort_order, title COLLATE NOCASE",
        )?;
        let rows = statement.query_map([note.parent_id.as_deref()], |row| row.get(0))?;
        let siblings = rows.collect::<Result<Vec<String>, _>>()?;
        let index = siblings
            .iter()
            .position(|id| id == note_id)
            .ok_or_else(|| AppError::Message("Note is missing from its sibling list".into()))?;
        Ok((note.parent_id, siblings, index))
    }

    pub fn move_note(&self, note_id: &str, offset: i64) -> Result<bool, AppError> {
        if offset != -1 && offset != 1 {
            return Err(AppError::Message("Move offset must be -1 or 1".into()));
        }
        let (_, mut siblings, index) = self.siblings(note_id)?;
        let destination = index as i64 + offset;
        if destination < 0 || destination >= siblings.len() as i64 {
            return Ok(false);
        }
        siblings.swap(index, destination as usize);
        let transaction = self.connection.unchecked_transaction()?;
        for (order, id) in siblings.iter().enumerate() {
            transaction.execute(
                "UPDATE notes SET sort_order = ?, updated_at = ? WHERE id = ?",
                (order as i64, Self::utc_now(), id),
            )?;
        }
        transaction.commit()?;
        Ok(true)
    }

    pub fn move_note_to(
        &self,
        note_id: &str,
        parent_id: Option<&str>,
        index: i64,
    ) -> Result<bool, AppError> {
        let note = self
            .get_note(note_id)?
            .ok_or_else(|| AppError::Message(format!("Note does not exist: {note_id}")))?;
        if let Some(parent_id) = parent_id {
            if self.get_note(parent_id)?.is_none() {
                return Err(AppError::Message("Parent note does not exist".into()));
            }
            let mut ancestor = parent_id.to_string();
            loop {
                if ancestor == note_id {
                    return Err(AppError::Message(
                        "A note cannot be moved into its own subtree".into(),
                    ));
                }
                let parent = self
                    .get_note(&ancestor)?
                    .ok_or_else(|| AppError::Message("Parent note does not exist".into()))?;
                if let Some(parent_parent) = parent.parent_id {
                    ancestor = parent_parent;
                } else {
                    break;
                }
            }
        }

        let mut statement = self.connection.prepare(
            "SELECT id FROM notes WHERE parent_id IS ? AND id != ? ORDER BY sort_order, title COLLATE NOCASE",
        )?;
        let rows = statement.query_map(rusqlite::params![parent_id, note_id], |row| row.get(0))?;
        let mut destination: Vec<String> = rows.collect::<Result<Vec<_>, _>>()?;
        if index < 0 || index > destination.len() as i64 {
            return Err(AppError::Message(
                "Note insertion index is out of range".into(),
            ));
        }
        destination.insert(index as usize, note_id.to_string());

        let mut source_statement = self.connection.prepare(
            "SELECT id FROM notes WHERE parent_id IS ? AND id != ? ORDER BY sort_order, title COLLATE NOCASE",
        )?;
        let source_rows = source_statement.query_map(
            rusqlite::params![note.parent_id.as_deref(), note_id],
            |row| row.get(0),
        )?;
        let source: Vec<String> = source_rows.collect::<Result<Vec<_>, _>>()?;

        let transaction = self.connection.unchecked_transaction()?;
        for (order, id) in source.iter().enumerate() {
            transaction.execute(
                "UPDATE notes SET parent_id = ?, sort_order = ?, updated_at = ? WHERE id = ?",
                (note.parent_id.as_deref(), order as i64, Self::utc_now(), id),
            )?;
        }
        for (order, id) in destination.iter().enumerate() {
            transaction.execute(
                "UPDATE notes SET parent_id = ?, sort_order = ?, updated_at = ? WHERE id = ?",
                (parent_id, order as i64, Self::utc_now(), id),
            )?;
        }
        transaction.commit()?;
        Ok(true)
    }

    pub fn move_notes_to(
        &self,
        note_ids: &[String],
        parent_id: Option<&str>,
        index: i64,
    ) -> Result<bool, AppError> {
        let notes = self.list_notes()?;
        let roots = selected_note_roots(&notes, note_ids)?;
        let selected: HashSet<&str> = roots.iter().map(String::as_str).collect();
        let notes_by_id: HashMap<&str, &NoteDto> =
            notes.iter().map(|note| (note.id.as_str(), note)).collect();

        if let Some(parent_id) = parent_id {
            if !notes_by_id.contains_key(parent_id) {
                return Err(AppError::Message("Parent note does not exist".into()));
            }
            let mut ancestor_id = Some(parent_id);
            let mut visited = HashSet::new();
            while let Some(current_id) = ancestor_id {
                if selected.contains(current_id) {
                    return Err(AppError::Message(
                        "A note cannot be moved into its own subtree".into(),
                    ));
                }
                if !visited.insert(current_id) {
                    return Err(AppError::Message("Note hierarchy contains a cycle".into()));
                }
                ancestor_id = notes_by_id
                    .get(current_id)
                    .and_then(|note| note.parent_id.as_deref());
            }
        }

        let mut destination: Vec<_> = notes
            .iter()
            .filter(|note| note.parent_id.as_deref() == parent_id)
            .filter(|note| !selected.contains(note.id.as_str()))
            .collect();
        destination.sort_by_key(|note| note.sort_order);
        if index < 0 || index > destination.len() as i64 {
            return Err(AppError::Message(
                "Note insertion index is out of range".into(),
            ));
        }
        let insertion_index = index as usize;
        let destination_ids: Vec<String> =
            destination.drain(..).map(|note| note.id.clone()).collect();
        let mut destination_ids = destination_ids;
        destination_ids.splice(insertion_index..insertion_index, roots.clone());

        let mut source_parents = HashSet::new();
        for root_id in &roots {
            if let Some(note) = notes_by_id.get(root_id.as_str()) {
                if note.parent_id.as_deref() != parent_id {
                    source_parents.insert(note.parent_id.clone());
                }
            }
        }
        let mut source_groups = Vec::new();
        for source_parent in source_parents {
            let mut siblings: Vec<_> = notes
                .iter()
                .filter(|note| note.parent_id == source_parent)
                .filter(|note| !selected.contains(note.id.as_str()))
                .collect();
            siblings.sort_by_key(|note| note.sort_order);
            source_groups.push(
                siblings
                    .into_iter()
                    .map(|note| note.id.clone())
                    .collect::<Vec<_>>(),
            );
        }

        let mut changed = false;
        for sibling_ids in &source_groups {
            for (order, note_id) in sibling_ids.iter().enumerate() {
                let note = notes_by_id[note_id.as_str()];
                if note.sort_order != order as i64 {
                    changed = true;
                }
            }
        }
        for (order, note_id) in destination_ids.iter().enumerate() {
            let note = notes_by_id[note_id.as_str()];
            if note.parent_id.as_deref() != parent_id || note.sort_order != order as i64 {
                changed = true;
            }
        }
        if !changed {
            return Ok(false);
        }

        let transaction = self.connection.unchecked_transaction()?;
        let now = Self::utc_now();
        for sibling_ids in source_groups {
            for (order, note_id) in sibling_ids.iter().enumerate() {
                transaction.execute(
                    "UPDATE notes SET sort_order = ?, updated_at = ? WHERE id = ?",
                    (order as i64, &now, note_id),
                )?;
            }
        }
        for (order, note_id) in destination_ids.iter().enumerate() {
            transaction.execute(
                "UPDATE notes SET parent_id = ?, sort_order = ?, updated_at = ? WHERE id = ?",
                (parent_id, order as i64, &now, note_id),
            )?;
        }
        transaction.commit()?;
        Ok(true)
    }

    pub fn copy_notes_to(
        &self,
        note_ids: &[String],
        parent_id: Option<&str>,
        index: i64,
    ) -> Result<Vec<String>, AppError> {
        let notes = self.list_notes()?;
        let roots = selected_note_roots(&notes, note_ids)?;
        if let Some(parent_id) = parent_id {
            if !notes.iter().any(|note| note.id == parent_id) {
                return Err(AppError::Message("Parent note does not exist".into()));
            }
        }

        let mut destination: Vec<_> = notes
            .iter()
            .filter(|note| note.parent_id.as_deref() == parent_id)
            .collect();
        destination.sort_by_key(|note| note.sort_order);
        if index < 0 || index > destination.len() as i64 {
            return Err(AppError::Message(
                "Note insertion index is out of range".into(),
            ));
        }
        let destination_ids: Vec<String> = destination.iter().map(|note| note.id.clone()).collect();

        let mut children_by_parent: HashMap<Option<String>, Vec<NoteDto>> = HashMap::new();
        for note in notes {
            children_by_parent
                .entry(note.parent_id.clone())
                .or_default()
                .push(note);
        }
        for children in children_by_parent.values_mut() {
            children.sort_by_key(|note| note.sort_order);
        }

        let attachments_root = self.root.join("attachments").canonicalize()?;
        let mut copied_files = Vec::new();
        let result: Result<Vec<String>, AppError> = (|| {
            let transaction = self.connection.unchecked_transaction()?;
            let now = Self::utc_now();
            for (order, note_id) in destination_ids.iter().enumerate() {
                let final_order = if (order as i64) < index {
                    order as i64
                } else {
                    order as i64 + roots.len() as i64
                };
                transaction.execute(
                    "UPDATE notes SET sort_order = ?, updated_at = ? WHERE id = ?",
                    (final_order, &now, note_id),
                )?;
            }

            let roots_by_id: HashMap<&str, &NoteDto> = children_by_parent
                .values()
                .flatten()
                .map(|note| (note.id.as_str(), note))
                .collect();
            let mut copies = Vec::with_capacity(roots.len());
            for (offset, root_id) in roots.iter().enumerate() {
                let source = roots_by_id
                    .get(root_id.as_str())
                    .ok_or_else(|| AppError::Message(format!("Note does not exist: {root_id}")))?;
                copies.push(copy_note_branch(
                    &transaction,
                    source,
                    parent_id,
                    index + offset as i64,
                    &children_by_parent,
                    &attachments_root,
                    &mut copied_files,
                )?);
            }
            transaction.commit()?;
            Ok(copies)
        })();

        if result.is_err() {
            for path in copied_files {
                let _ = std::fs::remove_file(path);
            }
        }
        result
    }

    pub fn indent_note(&self, note_id: &str) -> Result<bool, AppError> {
        let (_, siblings, index) = self.siblings(note_id)?;
        if index == 0 {
            return Ok(false);
        }
        let previous = siblings[index - 1].clone();
        let (_, mut source_siblings, source_index) = self.siblings(note_id)?;
        source_siblings.remove(source_index);
        let mut target_children: Vec<String> = {
            let mut statement = self.connection.prepare(
                "SELECT id FROM notes WHERE parent_id = ? ORDER BY sort_order, title COLLATE NOCASE",
            )?;
            let rows = statement.query_map([&previous], |row| row.get(0))?;
            rows.collect::<Result<Vec<_>, _>>()?
        };
        target_children.push(note_id.to_string());
        let transaction = self.connection.unchecked_transaction()?;
        for (order, id) in source_siblings.iter().enumerate() {
            transaction.execute(
                "UPDATE notes SET sort_order = ?, updated_at = ? WHERE id = ?",
                (order as i64, Self::utc_now(), id),
            )?;
        }
        for (order, id) in target_children.iter().enumerate() {
            transaction.execute(
                "UPDATE notes SET parent_id = ?, sort_order = ?, updated_at = ? WHERE id = ?",
                (&previous, order as i64, Self::utc_now(), id),
            )?;
        }
        transaction.commit()?;
        Ok(true)
    }

    pub fn outdent_note(&self, note_id: &str) -> Result<bool, AppError> {
        let note = self
            .get_note(note_id)?
            .ok_or_else(|| AppError::Message(format!("Note does not exist: {note_id}")))?;
        let Some(parent_id) = note.parent_id else {
            return Ok(false);
        };
        let parent = self
            .get_note(&parent_id)?
            .ok_or_else(|| AppError::Message("Parent note does not exist".into()))?;
        let transaction = self.connection.unchecked_transaction()?;
        let mut child_siblings: Vec<String> = {
            let mut statement = self.connection.prepare(
                "SELECT id FROM notes WHERE parent_id = ? ORDER BY sort_order, title COLLATE NOCASE",
            )?;
            let rows = statement.query_map([&parent_id], |row| row.get(0))?;
            rows.collect::<Result<Vec<_>, _>>()?
        };
        child_siblings.retain(|id| id != note_id);
        for (order, id) in child_siblings.iter().enumerate() {
            transaction.execute(
                "UPDATE notes SET sort_order = ?, updated_at = ? WHERE id = ?",
                (order as i64, Self::utc_now(), id),
            )?;
        }
        let mut parent_siblings: Vec<String> = {
            let mut statement = self.connection.prepare(
                "SELECT id FROM notes WHERE parent_id IS ? ORDER BY sort_order, title COLLATE NOCASE",
            )?;
            let rows = statement.query_map([parent.parent_id.as_deref()], |row| row.get(0))?;
            rows.collect::<Result<Vec<_>, _>>()?
        };
        let parent_index = parent_siblings
            .iter()
            .position(|id| id == &parent_id)
            .ok_or_else(|| AppError::Message("Parent is missing from hierarchy".into()))?;
        parent_siblings.insert(parent_index + 1, note_id.to_string());
        for (order, id) in parent_siblings.iter().enumerate() {
            let parent_for_id = if id == note_id {
                parent.parent_id.as_deref()
            } else {
                parent.parent_id.as_deref()
            };
            transaction.execute(
                "UPDATE notes SET parent_id = ?, sort_order = ?, updated_at = ? WHERE id = ?",
                (parent_for_id, order as i64, Self::utc_now(), id),
            )?;
        }
        transaction.commit()?;
        Ok(true)
    }

    pub fn create_sibling(&self, note_id: &str, offset: i64) -> Result<String, AppError> {
        if offset != -1 && offset != 1 {
            return Err(AppError::Message("Sibling offset must be -1 or 1".into()));
        }
        let note = self
            .get_note(note_id)?
            .ok_or_else(|| AppError::Message(format!("Note does not exist: {note_id}")))?;
        let siblings: Vec<String> = {
            let mut statement = self.connection.prepare(
                "SELECT id FROM notes WHERE parent_id IS ? ORDER BY sort_order, title COLLATE NOCASE",
            )?;
            let rows = statement.query_map([note.parent_id.as_deref()], |row| row.get(0))?;
            rows.collect::<Result<Vec<_>, _>>()?
        };
        let index = siblings
            .iter()
            .position(|id| id == note_id)
            .ok_or_else(|| AppError::Message("Note is missing from sibling list".into()))?;
        let insertion = if offset < 0 { index } else { index + 1 };
        for (order, id) in siblings.iter().enumerate() {
            if order >= insertion {
                self.connection.execute(
                    "UPDATE notes SET sort_order = sort_order + 1, updated_at = ? WHERE id = ?",
                    (Self::utc_now(), id),
                )?;
            }
        }
        let id = uuid::Uuid::new_v4().simple().to_string();
        let now = Self::utc_now();
        self.connection.execute(
            "INSERT INTO notes(id, parent_id, title, sort_order, created_at, updated_at)
             VALUES (?, ?, 'New note', ?, ?, ?)",
            (&id, note.parent_id.as_deref(), insertion as i64, &now, &now),
        )?;
        Ok(id)
    }

    fn content_type(path: &Path) -> String {
        match path
            .extension()
            .and_then(|value| value.to_str())
            .map(str::to_lowercase)
            .as_deref()
        {
            Some("pdf") => "application/pdf",
            Some("txt" | "md" | "markdown") => "text/plain",
            Some("csv") => "text/csv",
            Some("png") => "image/png",
            Some("jpg" | "jpeg") => "image/jpeg",
            Some("gif") => "image/gif",
            Some("svg") => "image/svg+xml",
            Some("webp") => "image/webp",
            Some("bmp") => "image/bmp",
            Some("tif" | "tiff") => "image/tiff",
            Some("ico") => "image/x-icon",
            Some("avif") => "image/avif",
            Some("aac") => "audio/aac",
            Some("flac") => "audio/flac",
            Some("m4a") => "audio/mp4",
            Some("mp3") => "audio/mpeg",
            Some("oga" | "ogg" | "opus") => "audio/ogg",
            Some("wav") => "audio/wav",
            Some("wma") => "audio/x-ms-wma",
            Some("mp4" | "m4v") => "video/mp4",
            Some("webm") => "video/webm",
            Some("mkv") => "video/x-matroska",
            Some("mov") => "video/quicktime",
            Some("avi") => "video/x-msvideo",
            Some("ogv") => "video/ogg",
            _ => "application/octet-stream",
        }
        .to_string()
    }

    pub fn add_attachment(&self, note_id: &str, source: &Path) -> Result<AttachmentDto, AppError> {
        let exists: i64 = self.connection.query_row(
            "SELECT COUNT(*) FROM notes WHERE id = ?",
            [note_id],
            |row| row.get(0),
        )?;
        if exists == 0 {
            return Err(AppError::Message("Note does not exist".into()));
        }
        if !source.is_file() {
            return Err(AppError::Message(format!(
                "Attachment source was not found: {}",
                source.display()
            )));
        }

        let id = uuid::Uuid::new_v4().simple().to_string();
        let suffix = source
            .extension()
            .and_then(|value| value.to_str())
            .filter(|value| {
                value.len() <= 10
                    && value
                        .chars()
                        .all(|character| character.is_ascii_alphanumeric())
            })
            .map(|value| format!(".{}", value.to_lowercase()))
            .unwrap_or_default();
        let stored_name = format!("{id}{suffix}");
        let destination = self.root.join("attachments").join(&stored_name);
        std::fs::copy(source, &destination)?;
        let file_size = destination.metadata()?.len() as i64;
        let original_name = source
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("attachment")
            .to_string();
        let content_type = Self::content_type(source);
        let now = Self::utc_now();
        let result = self.connection.execute(
            "INSERT INTO attachments(id, note_id, stored_name, original_name, content_type, file_size, added_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)",
            (&id, note_id, &stored_name, &original_name, &content_type, file_size, &now),
        );
        if let Err(error) = result {
            let _ = std::fs::remove_file(&destination);
            return Err(AppError::Sqlite(error));
        }
        Ok(AttachmentDto {
            id,
            note_id: note_id.to_string(),
            stored_name,
            original_name,
            content_type,
            file_size,
            added_at: now,
        })
    }

    pub fn add_attachment_bytes(
        &self,
        note_id: &str,
        file_name: &str,
        bytes: &[u8],
    ) -> Result<AttachmentDto, AppError> {
        let exists: i64 = self.connection.query_row(
            "SELECT COUNT(*) FROM notes WHERE id = ?",
            [note_id],
            |row| row.get(0),
        )?;
        if exists == 0 {
            return Err(AppError::Message("Note does not exist".into()));
        }

        let original_name = file_name
            .rsplit(['/', '\\'])
            .next()
            .filter(|name| !name.trim().is_empty())
            .ok_or_else(|| AppError::Message("Attachment file name is invalid".into()))?
            .to_string();
        let id = uuid::Uuid::new_v4().simple().to_string();
        let suffix = Path::new(&original_name)
            .extension()
            .and_then(|value| value.to_str())
            .filter(|value| {
                value.len() <= 10
                    && value
                        .chars()
                        .all(|character| character.is_ascii_alphanumeric())
            })
            .map(|value| format!(".{}", value.to_lowercase()))
            .unwrap_or_default();
        let stored_name = format!("{id}{suffix}");
        let destination = self.root.join("attachments").join(&stored_name);
        std::fs::write(&destination, bytes)?;
        let file_size = i64::try_from(bytes.len())
            .map_err(|_| AppError::Message("Attachment is too large".into()))?;
        let content_type = Self::content_type(Path::new(&original_name));
        let now = Self::utc_now();
        let result = self.connection.execute(
            "INSERT INTO attachments(id, note_id, stored_name, original_name, content_type, file_size, added_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)",
            (
                &id,
                note_id,
                &stored_name,
                &original_name,
                &content_type,
                file_size,
                &now,
            ),
        );
        if let Err(error) = result {
            let _ = std::fs::remove_file(&destination);
            return Err(AppError::Sqlite(error));
        }
        Ok(AttachmentDto {
            id,
            note_id: note_id.to_string(),
            stored_name,
            original_name,
            content_type,
            file_size,
            added_at: now,
        })
    }

    pub fn list_attachments(&self, note_id: &str) -> Result<Vec<AttachmentDto>, AppError> {
        let mut statement = self.connection.prepare(
            "SELECT id, note_id, stored_name, original_name, content_type, file_size, added_at
             FROM attachments WHERE note_id = ? ORDER BY added_at, original_name COLLATE NOCASE",
        )?;
        let rows = statement.query_map([note_id], |row| {
            Ok(AttachmentDto {
                id: row.get(0)?,
                note_id: row.get(1)?,
                stored_name: row.get(2)?,
                original_name: row.get(3)?,
                content_type: row.get(4)?,
                file_size: row.get(5)?,
                added_at: row.get(6)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
    }

    pub fn cleanup_orphan_attachments(&self) -> Result<usize, AppError> {
        let mut markdown_rows = self.connection.prepare("SELECT markdown FROM notes")?;
        let markdown_documents = markdown_rows
            .query_map([], |row| row.get::<_, String>(0))?
            .collect::<Result<Vec<_>, _>>()?;
        let mut statement = self
            .connection
            .prepare("SELECT id, stored_name FROM attachments")?;
        let attachments = statement
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let mut removed = 0;
        for (id, stored_name) in attachments {
            let reference = format!("attachments/{stored_name}").to_lowercase();
            if markdown_documents
                .iter()
                .any(|markdown| markdown.to_lowercase().contains(&reference))
            {
                continue;
            }
            let path = self.attachment_path(&stored_name)?;
            if path.is_file() {
                std::fs::remove_file(path)?;
            }
            self.connection
                .execute("DELETE FROM attachments WHERE id = ?", [&id])?;
            removed += 1;
        }
        Ok(removed)
    }
}

#[cfg(test)]
mod tests {
    use super::{
        CSV_PREVIEW_ROW_LIMIT, NotebookStore, TEXT_PREVIEW_CHARACTER_LIMIT, TEXT_PREVIEW_LIMIT,
    };
    use rusqlite::Connection;
    use std::fs;

    fn test_root() -> std::path::PathBuf {
        std::env::temp_dir().join(format!("xreepad-stage3-{}", uuid::Uuid::new_v4()))
    }

    #[test]
    fn creates_compatible_schema_and_migrates_metadata() {
        let root = test_root();
        fs::create_dir_all(&root).unwrap();

        let connection = Connection::open(root.join("notes.db")).unwrap();
        connection
            .execute_batch(
                r#"
                CREATE TABLE notes (
                    id TEXT PRIMARY KEY,
                    parent_id TEXT,
                    title TEXT NOT NULL,
                    markdown TEXT NOT NULL DEFAULT '',
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                PRAGMA user_version = 1;
                "#,
            )
            .unwrap();
        drop(connection);

        let store = NotebookStore::open(&root).unwrap();
        assert_eq!(store.note_count().unwrap(), 0);
        assert!(root.join("attachments").is_dir());

        let connection = Connection::open(root.join("notes.db")).unwrap();
        let version: i64 = connection
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        let metadata_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM pragma_table_info('notes') WHERE name = 'metadata'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(version, 2);
        assert_eq!(metadata_count, 1);
        drop(connection);
        store.close().unwrap();

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rejects_invalid_attachment_names() {
        let root = test_root();
        let store = NotebookStore::open(&root).unwrap();

        assert!(store.attachment_path("../notes.db").is_err());
        assert!(store.attachment_path(".hidden").is_err());
        assert!(store.attachment_path("uuid_report.pdf").is_ok());
        store.close().unwrap();

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn previews_csv_only_for_the_owning_note() {
        let root = test_root();
        fs::create_dir_all(&root).unwrap();
        let source = root.join("sample.csv");
        fs::write(&source, "name,value\n\"one, two\",3\n").unwrap();

        let store = NotebookStore::open(&root).unwrap();
        let note_id = store.create_note("CSV", None).unwrap();
        let other_note_id = store.create_note("Other", None).unwrap();
        let attachment = store.add_attachment(&note_id, &source).unwrap();
        let preview = store
            .preview_attachment(&note_id, &attachment.stored_name)
            .unwrap();

        assert_eq!(preview.kind, "csv");
        assert_eq!(
            preview.rows.unwrap(),
            vec![
                vec!["name".to_string(), "value".to_string()],
                vec!["one, two".to_string(), "3".to_string()]
            ]
        );
        assert!(
            store
                .preview_attachment(&other_note_id, &attachment.stored_name)
                .is_err()
        );

        store.close().unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn stores_attachment_presentation_metadata_per_note() {
        let root = test_root();
        let store = NotebookStore::open(&root).unwrap();
        let note_id = store.create_note("Image note", None).unwrap();
        let other_note_id = store.create_note("Other note", None).unwrap();
        let metadata = serde_json::json!({
            "image_widths": {"photo.png": 640},
            "attachment_display_modes": {"photo.png": "hidden"},
            "attachment_summaries": {"photo.png": "A saved summary"},
            "custom": {"keep": true}
        });
        store.update_note_metadata(&note_id, &metadata).unwrap();

        let notes = store.list_notes().unwrap();
        let saved = notes.iter().find(|note| note.id == note_id).unwrap();
        let other = notes.iter().find(|note| note.id == other_note_id).unwrap();
        assert_eq!(saved.metadata, metadata);
        assert_eq!(other.metadata, serde_json::json!({}));

        store.close().unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn limits_text_and_markdown_previews_to_fifty_thousand_characters() {
        let root = test_root();
        fs::create_dir_all(&root).unwrap();
        let text_path = root.join("long.txt");
        let markdown_path = root.join("long.md");
        let content = "x".repeat(TEXT_PREVIEW_CHARACTER_LIMIT + 1);
        fs::write(&text_path, &content).unwrap();
        fs::write(&markdown_path, &content).unwrap();

        let store = NotebookStore::open(&root).unwrap();
        let note_id = store.create_note("Text", None).unwrap();
        for path in [&text_path, &markdown_path] {
            let attachment = store.add_attachment(&note_id, path).unwrap();
            let preview = store
                .preview_attachment(&note_id, &attachment.stored_name)
                .unwrap();
            assert_eq!(
                preview.text.unwrap().chars().count(),
                TEXT_PREVIEW_CHARACTER_LIMIT
            );
            assert!(preview.truncated);
        }

        store.close().unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn caps_csv_preview_at_one_hundred_rows() {
        let root = test_root();
        fs::create_dir_all(&root).unwrap();
        let source = root.join("many-rows.csv");
        let content = (0..CSV_PREVIEW_ROW_LIMIT + 2)
            .map(|index| format!("row-{index},value"))
            .collect::<Vec<_>>()
            .join("\n");
        fs::write(&source, content).unwrap();

        let store = NotebookStore::open(&root).unwrap();
        let note_id = store.create_note("CSV", None).unwrap();
        let attachment = store.add_attachment(&note_id, &source).unwrap();
        let preview = store
            .preview_attachment(&note_id, &attachment.stored_name)
            .unwrap();

        assert_eq!(preview.rows.unwrap().len(), CSV_PREVIEW_ROW_LIMIT);
        assert!(preview.truncated);
        store.close().unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn previews_image_and_audio_attachments_as_bounded_media() {
        let root = test_root();
        fs::create_dir_all(&root).unwrap();
        let image_path = root.join("photo.png");
        let audio_path = root.join("voice.flac");
        fs::write(&image_path, b"image bytes").unwrap();
        fs::write(&audio_path, b"audio bytes").unwrap();

        let store = NotebookStore::open(&root).unwrap();
        let note_id = store.create_note("Media", None).unwrap();
        let image = store.add_attachment(&note_id, &image_path).unwrap();
        let audio = store.add_attachment(&note_id, &audio_path).unwrap();
        let image_preview = store
            .preview_attachment(&note_id, &image.stored_name)
            .unwrap();
        let audio_preview = store
            .preview_attachment(&note_id, &audio.stored_name)
            .unwrap();

        assert_eq!(image_preview.kind, "image");
        assert_eq!(image_preview.content_type, "image/png");
        assert!(image_preview.data_base64.is_some());
        assert_eq!(audio_preview.kind, "audio");
        assert_eq!(audio_preview.content_type, "audio/flac");
        assert!(audio_preview.data_base64.is_some());

        store.close().unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rejects_oversized_text_previews() {
        let root = test_root();
        fs::create_dir_all(&root).unwrap();
        let source = root.join("large.txt");
        fs::write(&source, vec![b'x'; (TEXT_PREVIEW_LIMIT + 1) as usize]).unwrap();

        let store = NotebookStore::open(&root).unwrap();
        let note_id = store.create_note("Text", None).unwrap();
        let attachment = store.add_attachment(&note_id, &source).unwrap();
        assert!(
            store
                .preview_attachment(&note_id, &attachment.stored_name)
                .is_err()
        );

        store.close().unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn returns_bounded_video_data_for_inline_playback() {
        let root = test_root();
        fs::create_dir_all(&root).unwrap();
        let source = root.join("clip.mp4");
        fs::write(&source, b"fake video").unwrap();

        let store = NotebookStore::open(&root).unwrap();
        let note_id = store.create_note("Video", None).unwrap();
        let attachment = store.add_attachment(&note_id, &source).unwrap();
        let preview = store
            .preview_attachment(&note_id, &attachment.stored_name)
            .unwrap();

        assert_eq!(preview.kind, "video");
        assert_eq!(preview.content_type, "video/mp4");
        assert_eq!(preview.data_base64.as_deref(), Some("ZmFrZSB2aWRlbw=="));

        store.close().unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn creates_hierarchical_notes_and_reorders_them() {
        let root = test_root();
        let store = NotebookStore::open(&root).unwrap();
        let parent = store.create_note("Parent", None).unwrap();
        let first = store.create_note("First", Some(&parent)).unwrap();
        let second = store.create_note("Second", Some(&parent)).unwrap();

        assert!(store.move_note(&second, -1).unwrap());
        let first_moved = store.get_note(&first).unwrap().unwrap();
        let second_moved = store.get_note(&second).unwrap().unwrap();
        assert!(second_moved.sort_order < first_moved.sort_order);

        assert!(store.indent_note(&second).unwrap() == false);
        assert!(
            store
                .search_notes("first")
                .unwrap()
                .iter()
                .any(|note| note.id == first)
        );

        store.update_note(&first, "Renamed", "Needle body").unwrap();
        assert!(
            store
                .search_notes("needle")
                .unwrap()
                .iter()
                .any(|note| note.id == first)
        );
        store.delete_note(&parent).unwrap();
        assert_eq!(store.note_count().unwrap(), 0);

        store.close().unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn copies_attachment_and_lists_it_for_active_note() {
        let root = test_root();
        let source = root.with_extension("source.txt");
        fs::write(&source, "hello").unwrap();
        let store = NotebookStore::open(&root).unwrap();
        let note = store.create_note("Notes", None).unwrap();
        let attachment = store.add_attachment(&note, &source).unwrap();

        assert!(attachment.original_name.ends_with(".source.txt"));
        assert_eq!(attachment.content_type, "text/plain");
        assert_eq!(store.list_attachments(&note).unwrap().len(), 1);
        assert!(
            store
                .root
                .join("attachments")
                .join(&attachment.stored_name)
                .is_file()
        );

        store.close().unwrap();
        fs::remove_dir_all(root).unwrap();
        let _ = fs::remove_file(source);
    }

    #[test]
    fn open_existing_rejects_arbitrary_directory_and_requires_schema() {
        let root = test_root();
        fs::create_dir_all(&root).unwrap();

        assert!(NotebookStore::open_existing(&root).is_err());

        Connection::open(root.join("notes.db"))
            .unwrap()
            .execute_batch("CREATE TABLE notes(id TEXT PRIMARY KEY);")
            .unwrap();
        assert!(NotebookStore::open_existing(&root).is_err());

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn persists_metadata_and_moves_notes_between_hierarchy() {
        let root = test_root();
        let store = NotebookStore::open(&root).unwrap();
        let parent_a = store.create_note("A", None).unwrap();
        let parent_b = store.create_note("B", None).unwrap();
        let child = store.create_note("Child", Some(&parent_a)).unwrap();

        let metadata = serde_json::json!({
            "table_widths": [[120, 240]],
            "attachment_summaries": {"uuid.txt": "Summary"}
        });
        store.update_note_metadata(&child, &metadata).unwrap();
        store.update_note(&child, "Renamed child", "Body").unwrap();
        assert_eq!(store.get_note(&child).unwrap().unwrap().metadata, metadata);
        assert!(store.move_note_to(&child, Some(&parent_b), 0).unwrap());
        let moved = store.get_note(&child).unwrap().unwrap();
        assert_eq!(moved.parent_id.as_deref(), Some(parent_b.as_str()));

        store.close().unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn moves_multiple_notes_to_a_parent_in_selection_order() {
        let root = test_root();
        let store = NotebookStore::open(&root).unwrap();
        let first = store.create_note("First", None).unwrap();
        let second = store.create_note("Second", None).unwrap();
        let third = store.create_note("Third", None).unwrap();
        let target = store.create_note("Target", None).unwrap();

        assert!(
            store
                .move_notes_to(&[first.clone(), third.clone()], Some(&target), 0)
                .unwrap()
        );
        assert!(
            !store
                .move_notes_to(&[first.clone(), third.clone()], Some(&target), 0)
                .unwrap()
        );
        let notes = store.list_notes().unwrap();
        let target_children: Vec<_> = notes
            .iter()
            .filter(|note| note.parent_id.as_deref() == Some(target.as_str()))
            .map(|note| note.id.as_str())
            .collect();
        assert_eq!(target_children, vec![first.as_str(), third.as_str()]);
        let roots: Vec<_> = notes
            .iter()
            .filter(|note| note.parent_id.is_none())
            .map(|note| note.id.as_str())
            .collect();
        assert_eq!(roots, vec![second.as_str(), target.as_str()]);

        store.close().unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn copies_selected_note_subtrees_and_their_attachments() {
        let root = test_root();
        let store = NotebookStore::open(&root).unwrap();
        let source_root = store.create_note("Source", None).unwrap();
        let source_child = store.create_note("Child", Some(&source_root)).unwrap();
        let other_root = store.create_note("Other", None).unwrap();
        let attachment = store
            .add_attachment_bytes(&source_child, "report.txt", b"report contents")
            .unwrap();
        store
            .update_note(
                &source_child,
                "Child",
                &format!("[report](attachments/{})", attachment.stored_name),
            )
            .unwrap();
        store
            .update_note_metadata(
                &source_child,
                &serde_json::json!({
                    "attachment_summaries": {(attachment.stored_name.clone()): "summary"},
                    "attachment_display_modes": {(attachment.stored_name.clone()): "hidden"},
                    "image_widths": {(attachment.stored_name.clone()): 640},
                    "custom": {"retained": true}
                }),
            )
            .unwrap();

        let copied_roots = store
            .copy_notes_to(std::slice::from_ref(&source_root), None, 1)
            .unwrap();
        let copied_root = store.get_note(&copied_roots[0]).unwrap().unwrap();
        assert_eq!(copied_root.title, "Source");
        assert_eq!(copied_root.parent_id, None);
        let notes = store.list_notes().unwrap();
        let copied_child = notes
            .iter()
            .find(|note| note.parent_id.as_deref() == Some(copied_root.id.as_str()))
            .unwrap();
        assert_eq!(copied_child.title, "Child");

        let copied_attachment = store
            .list_attachments(&copied_child.id)
            .unwrap()
            .into_iter()
            .next()
            .unwrap();
        assert_ne!(copied_attachment.stored_name, attachment.stored_name);
        assert_eq!(
            fs::read(
                root.join("attachments")
                    .join(&copied_attachment.stored_name)
            )
            .unwrap(),
            b"report contents"
        );
        assert!(
            copied_child
                .markdown
                .contains(&format!("attachments/{}", copied_attachment.stored_name))
        );
        assert_eq!(
            copied_child.metadata["attachment_summaries"][&copied_attachment.stored_name],
            "summary"
        );
        assert_eq!(
            copied_child.metadata["attachment_display_modes"][&copied_attachment.stored_name],
            "hidden"
        );
        assert_eq!(
            copied_child.metadata["image_widths"][&copied_attachment.stored_name],
            640
        );
        assert_eq!(copied_child.metadata["custom"]["retained"], true);
        let roots: Vec<_> = notes
            .iter()
            .filter(|note| note.parent_id.is_none())
            .map(|note| note.id.as_str())
            .collect();
        assert_eq!(
            roots,
            vec![
                source_root.as_str(),
                copied_root.id.as_str(),
                other_root.as_str()
            ]
        );

        store.close().unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn stores_webview_dropped_attachment_bytes_safely() {
        let root = test_root();
        let store = NotebookStore::open(&root).unwrap();
        let note = store.create_note("Notes", None).unwrap();

        let attachment = store
            .add_attachment_bytes(&note, r"C:\incoming\sample.txt", b"dragged text")
            .unwrap();

        assert_eq!(attachment.original_name, "sample.txt");
        assert_eq!(attachment.content_type, "text/plain");
        assert_eq!(attachment.file_size, 12);
        assert_eq!(
            fs::read(root.join("attachments").join(&attachment.stored_name)).unwrap(),
            b"dragged text"
        );

        store.close().unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rejects_non_object_or_invalid_note_metadata_instead_of_silently_resetting() {
        let root = test_root();
        let store = NotebookStore::open(&root).unwrap();
        let note = store.create_note("Note", None).unwrap();

        store
            .connection
            .execute(
                "UPDATE notes SET metadata = ? WHERE id = ?",
                ("not-json", &note),
            )
            .unwrap();
        assert!(store.get_note(&note).is_err());
        assert!(store.list_notes().is_err());

        store
            .connection
            .execute("UPDATE notes SET metadata = ? WHERE id = ?", ("[]", &note))
            .unwrap();
        assert!(store.get_note(&note).is_err());

        store.close().unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn opens_python_compatible_notebook_and_preserves_metadata_on_note_update() {
        let root = test_root();
        fs::create_dir_all(root.join("attachments")).unwrap();
        let metadata =
            r#"{"table_widths":[[120,240]],"attachment_summaries":{"report.txt":"Summary"}}"#;
        let connection = Connection::open(root.join("notes.db")).unwrap();
        connection
            .execute_batch(
                r#"
                CREATE TABLE notes (
                    id TEXT PRIMARY KEY,
                    parent_id TEXT REFERENCES notes(id) ON DELETE CASCADE,
                    title TEXT NOT NULL,
                    markdown TEXT NOT NULL DEFAULT '',
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    metadata TEXT NOT NULL DEFAULT '{}'
                );
                CREATE TABLE attachments (
                    id TEXT PRIMARY KEY,
                    note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
                    stored_name TEXT NOT NULL UNIQUE,
                    original_name TEXT NOT NULL,
                    content_type TEXT NOT NULL,
                    file_size INTEGER NOT NULL,
                    added_at TEXT NOT NULL
                );
                PRAGMA user_version = 2;
                "#,
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO notes(id, title, markdown, sort_order, created_at, updated_at, metadata) VALUES (?, ?, ?, 0, ?, ?, ?)",
                ("python-note", "From Python", "[report](attachments/report.txt)", "now", "now", metadata),
            )
            .unwrap();
        drop(connection);

        let store = NotebookStore::open_existing(&root).unwrap();
        let original = store.get_note("python-note").unwrap().unwrap();
        assert_eq!(
            original.metadata["attachment_summaries"]["report.txt"],
            "Summary"
        );
        store
            .update_note("python-note", "Updated in Tauri", "Updated body")
            .unwrap();
        let updated = store.get_note("python-note").unwrap().unwrap();
        assert_eq!(updated.metadata["table_widths"][0][0], 120);
        assert_eq!(
            updated.metadata["attachment_summaries"]["report.txt"],
            "Summary"
        );

        store.close().unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn cleanup_removes_only_unreferenced_attachments() {
        let root = test_root();
        let store = NotebookStore::open(&root).unwrap();
        let note = store.create_note("Note", None).unwrap();
        let referenced_name = "referenced.txt";
        let orphan_name = "orphan.txt";
        fs::write(
            store.root.join("attachments").join(referenced_name),
            "referenced",
        )
        .unwrap();
        fs::write(store.root.join("attachments").join(orphan_name), "orphan").unwrap();
        store
            .connection
            .execute(
                "INSERT INTO attachments(id, note_id, stored_name, original_name, content_type, file_size, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                ("reference-id", &note, referenced_name, referenced_name, "text/plain", 10, "now"),
            )
            .unwrap();
        store
            .connection
            .execute(
                "INSERT INTO attachments(id, note_id, stored_name, original_name, content_type, file_size, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                ("orphan-id", &note, orphan_name, orphan_name, "text/plain", 6, "now"),
            )
            .unwrap();
        store
            .update_note(&note, "Note", "[referenced](attachments/referenced.txt)")
            .unwrap();

        assert_eq!(store.cleanup_orphan_attachments().unwrap(), 1);
        assert!(
            store
                .root
                .join("attachments")
                .join(referenced_name)
                .is_file()
        );
        assert!(!store.root.join("attachments").join(orphan_name).exists());
        assert_eq!(store.list_attachments(&note).unwrap().len(), 1);

        store.close().unwrap();
        fs::remove_dir_all(root).unwrap();
    }
}
