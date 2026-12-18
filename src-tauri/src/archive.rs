use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use zip::{CompressionMethod, ZipArchive, ZipWriter, write::SimpleFileOptions};

use crate::error::AppError;

const FORMAT: &str = "xreepad-notebook";
const FORMAT_VERSION: u32 = 1;

pub fn export_notebook(notebook: &Path, archive_path: &Path) -> Result<(), AppError> {
    if !notebook.is_dir() {
        return Err(AppError::Message("Notebook folder was not found".into()));
    }
    let database = notebook.join("notes.db");
    if !database.is_file() {
        return Err(AppError::Message("Notebook database was not found".into()));
    }

    let file = File::create(archive_path)?;
    let mut writer = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    writer.start_file("notes.db", options)?;
    let mut database_file = File::open(database)?;
    std::io::copy(&mut database_file, &mut writer)?;

    let attachments = notebook.join("attachments");
    if attachments.is_dir() {
        writer.add_directory("attachments/", options)?;
        for entry in fs::read_dir(attachments)? {
            let entry = entry?;
            if entry.file_type()?.is_file() {
                let name = entry.file_name();
                let archive_name = format!("attachments/{}", name.to_string_lossy());
                writer.start_file(archive_name, options)?;
                let mut attachment = File::open(entry.path())?;
                std::io::copy(&mut attachment, &mut writer)?;
            }
        }
    }

    let manifest = serde_json::json!({
        "format": FORMAT,
        "format_version": FORMAT_VERSION,
        "created_at": "portable-export"
    });
    writer.start_file("manifest.json", options)?;
    writer.write_all(serde_json::to_vec_pretty(&manifest)?.as_slice())?;
    writer.finish()?;
    Ok(())
}

pub fn validate_archive(archive_path: &Path, staging: &Path) -> Result<(), AppError> {
    let file = File::open(archive_path)?;
    let mut archive = ZipArchive::new(file)?;
    let mut names = std::collections::HashSet::new();

    for index in 0..archive.len() {
        let entry = archive.by_index(index)?;
        let name = entry.name()?.replace('\\', "/");
        if name.is_empty() || name.starts_with('/') || name.contains("..") {
            return Err(AppError::Message(format!("Unsafe archive path: {}", name)));
        }
        if !names.insert(name.clone()) {
            return Err(AppError::Message(format!(
                "Duplicate archive path: {}",
                name
            )));
        }
        if entry.is_symlink() {
            return Err(AppError::Message(format!(
                "Symbolic links are not allowed: {}",
                name
            )));
        }
    }
    if !names.contains("manifest.json") || !names.contains("notes.db") {
        return Err(AppError::Message(
            "Archive is missing its manifest or notebook database".into(),
        ));
    }

    archive.extract(staging).map_err(|error| {
        AppError::Message(format!("Could not extract notebook archive: {error}"))
    })?;
    let manifest_path = staging.join("manifest.json");
    let manifest: serde_json::Value = serde_json::from_slice(&fs::read(manifest_path)?)?;
    if manifest.get("format").and_then(|value| value.as_str()) != Some(FORMAT)
        || manifest
            .get("format_version")
            .and_then(|value| value.as_u64())
            != Some(FORMAT_VERSION as u64)
    {
        return Err(AppError::Message(
            "Unsupported notebook archive format".into(),
        ));
    }

    let database = staging.join("notes.db");
    let connection = Connection::open(database)?;
    let integrity: String = connection.query_row("PRAGMA integrity_check", [], |row| row.get(0))?;
    if integrity != "ok" {
        return Err(AppError::Message(
            "Notebook database failed integrity check".into(),
        ));
    }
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
    Ok(())
}

pub fn restore_notebook(
    archive_path: &Path,
    destination: &Path,
    replace_existing: bool,
) -> Result<Option<PathBuf>, AppError> {
    if destination.exists() && destination.read_dir()?.next().is_some() && !replace_existing {
        return Err(AppError::Message(
            "Destination is not empty; replacement requires explicit restore approval".into(),
        ));
    }

    let staging = std::env::temp_dir().join(format!("xreepad-restore-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&staging)?;
    validate_archive(archive_path, &staging)?;

    if destination.exists() {
        let timestamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        let backup = destination.with_file_name(format!(
            "{}.backup-{}",
            destination
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("notebook"),
            timestamp
        ));
        fs::rename(destination, &backup)?;
        if let Err(error) = fs::rename(&staging, destination) {
            let _ = fs::rename(&backup, destination);
            let _ = fs::remove_dir_all(&staging);
            return Err(AppError::Io(error));
        }
        Ok(Some(backup))
    } else {
        if let Some(parent) = destination.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::rename(&staging, destination)?;
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::{export_notebook, restore_notebook};
    use rusqlite::Connection;
    use std::fs;
    use std::path::PathBuf;
    use std::process::Command;

    fn fixture() -> PathBuf {
        std::env::temp_dir().join(format!("xreepad-archive-{}", uuid::Uuid::new_v4()))
    }

    #[test]
    fn exports_and_restores_copy_without_overwriting() {
        let root = fixture();
        fs::create_dir_all(root.join("attachments")).unwrap();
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
                    updated_at TEXT NOT NULL,
                    metadata TEXT NOT NULL DEFAULT '{}'
                );
                CREATE TABLE attachments (
                    id TEXT PRIMARY KEY,
                    note_id TEXT NOT NULL,
                    stored_name TEXT NOT NULL,
                    original_name TEXT NOT NULL,
                    content_type TEXT NOT NULL,
                    file_size INTEGER NOT NULL,
                    added_at TEXT NOT NULL
                );
                "#,
            )
            .unwrap();
        drop(connection);
        fs::write(root.join("attachments/report.txt"), "report").unwrap();

        let archive = root.with_extension("xreepad.zip");
        export_notebook(&root, &archive).unwrap();

        let destination = fixture();
        let backup = restore_notebook(&archive, &destination, false).unwrap();
        assert!(backup.is_none());
        assert!(destination.join("notes.db").is_file());
        assert_eq!(
            fs::read_to_string(destination.join("attachments/report.txt")).unwrap(),
            "report"
        );

        fs::remove_dir_all(root).unwrap();
        fs::remove_file(archive).unwrap();
        fs::remove_dir_all(destination).unwrap();
    }

    #[test]
    fn replaces_destination_and_keeps_backup() {
        let root = fixture();
        fs::create_dir_all(root.join("attachments")).unwrap();
        let connection = Connection::open(root.join("notes.db")).unwrap();
        connection
            .execute_batch(
                "CREATE TABLE notes(id TEXT PRIMARY KEY, parent_id TEXT, title TEXT NOT NULL, markdown TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, metadata TEXT NOT NULL DEFAULT '{}'); CREATE TABLE attachments(id TEXT PRIMARY KEY, note_id TEXT NOT NULL, stored_name TEXT NOT NULL, original_name TEXT NOT NULL, content_type TEXT NOT NULL, file_size INTEGER NOT NULL, added_at TEXT NOT NULL);",
            )
            .unwrap();
        drop(connection);
        let archive = root.with_extension("xreepad.zip");
        export_notebook(&root, &archive).unwrap();

        let destination = fixture();
        fs::create_dir_all(&destination).unwrap();
        fs::write(destination.join("existing.txt"), "keep").unwrap();
        let backup = restore_notebook(&archive, &destination, true).unwrap();
        assert!(backup.is_some());
        assert!(destination.join("notes.db").is_file());
        assert!(!destination.join("existing.txt").exists());
        let backup_path = backup.unwrap();
        assert!(backup_path.join("existing.txt").is_file());

        fs::remove_dir_all(root).unwrap();
        fs::remove_file(archive).unwrap();
        fs::remove_dir_all(destination).unwrap();
        fs::remove_dir_all(backup_path).unwrap();
    }

    #[test]
    #[ignore = "Requires XREEPAD_PYTHON and XREEPAD_SOURCE_ROOT for cross-app verification"]
    fn round_trips_original_python_archives_in_both_directions() {
        let python = std::env::var("XREEPAD_PYTHON").expect("XREEPAD_PYTHON must be set");
        let source_root =
            std::env::var("XREEPAD_SOURCE_ROOT").expect("XREEPAD_SOURCE_ROOT must be set");
        let root = fixture();
        fs::create_dir_all(&root).unwrap();

        let create_script = r#"
import sys
from pathlib import Path
sys.path.insert(0, str(Path(sys.argv[1]) / "src"))
from xreepad.storage import NotebookStore, export_notebook

root = Path(sys.argv[2])
archive = Path(sys.argv[3])
store = NotebookStore(root)
note_id = store.create_note("Cross-app fixture")
source = root.parent / "round-trip-attachment.txt"
source.write_text("attachment survives both archive directions", encoding="utf-8")
attachment = store.add_attachment(note_id, source)
markdown = f"![diagram](attachments/{attachment['stored_name']})"
store.update_note(note_id, "Cross-app fixture", markdown)
store.update_note_metadata(note_id, {
    "custom": {"retained": True},
    "attachment_summaries": {attachment["id"]: "fixture summary"},
    "image_widths": {attachment["stored_name"]: 640},
    "attachment_display_modes": {attachment["stored_name"]: "hidden"},
})
store.close()
export_notebook(root, archive)
"#;
        let python_archive = root.join("python-export.zip");
        let created = Command::new(&python)
            .arg("-c")
            .arg(create_script)
            .arg(&source_root)
            .arg(root.join("python-notebook"))
            .arg(&python_archive)
            .output()
            .expect("Could not run the original Python application's archive exporter");
        assert!(
            created.status.success(),
            "Python archive export failed: {}",
            String::from_utf8_lossy(&created.stderr)
        );

        let rust_notebook = root.join("rust-restored");
        restore_notebook(&python_archive, &rust_notebook, false).unwrap();

        let connection = Connection::open(rust_notebook.join("notes.db")).unwrap();
        let (title, markdown, metadata): (String, String, String) = connection
            .query_row("SELECT title, markdown, metadata FROM notes", [], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?))
            })
            .unwrap();
        assert_eq!(title, "Cross-app fixture");
        assert!(markdown.starts_with("![diagram](attachments/"));
        let metadata: serde_json::Value = serde_json::from_str(&metadata).unwrap();
        assert_eq!(metadata["custom"]["retained"], true);
        assert_eq!(
            metadata["attachment_summaries"].as_object().unwrap().len(),
            1
        );
        assert_eq!(metadata["image_widths"].as_object().unwrap().len(), 1);
        assert_eq!(
            metadata["attachment_display_modes"]
                .as_object()
                .unwrap()
                .len(),
            1
        );

        let stored_name: String = connection
            .query_row("SELECT stored_name FROM attachments", [], |row| row.get(0))
            .unwrap();
        assert_eq!(
            fs::read_to_string(rust_notebook.join("attachments").join(stored_name)).unwrap(),
            "attachment survives both archive directions"
        );
        drop(connection);

        let rust_archive = root.join("tauri-export.zip");
        export_notebook(&rust_notebook, &rust_archive).unwrap();
        let verify_script = r#"
import sys
from pathlib import Path
sys.path.insert(0, str(Path(sys.argv[1]) / "src"))
from xreepad.storage import NotebookStore, restore_notebook

archive = Path(sys.argv[2])
destination = Path(sys.argv[3])
restore_notebook(archive, destination)
store = NotebookStore(destination)
notes = store.list_notes()
assert len(notes) == 1
note = notes[0]
assert note["title"] == "Cross-app fixture"
assert note["markdown"].startswith("![diagram](attachments/")
assert note["metadata"]["custom"]["retained"] is True
assert len(note["metadata"]["attachment_summaries"]) == 1
assert len(note["metadata"]["image_widths"]) == 1
assert len(note["metadata"]["attachment_display_modes"]) == 1
attachments = store.list_attachments(note["id"])
assert len(attachments) == 1
assert store.attachment_path(attachments[0]["stored_name"]).read_text(encoding="utf-8") == \
    "attachment survives both archive directions"
store.close()
"#;
        let verified = Command::new(&python)
            .arg("-c")
            .arg(verify_script)
            .arg(&source_root)
            .arg(&rust_archive)
            .arg(root.join("python-restored"))
            .output()
            .expect("Could not run the original Python application's archive importer");
        assert!(
            verified.status.success(),
            "Python archive import failed: {}",
            String::from_utf8_lossy(&verified.stderr)
        );

        fs::remove_dir_all(root).unwrap();
    }
}
