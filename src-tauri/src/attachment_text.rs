use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, ExitStatus, Stdio};
use std::thread;
use std::time::Duration;

use lopdf::Document;
use serde::{Deserialize, Serialize};
use wait_timeout::ChildExt;

use crate::error::AppError;

const TEXT_TOOL_TIMEOUT: Duration = Duration::from_secs(30);
const OCR_TIMEOUT: Duration = Duration::from_secs(120);
const WHISPER_TIMEOUT: Duration = Duration::from_secs(30 * 60);
const OCR_RENDER_MAX_PIXELS: u32 = 3500;
const MAX_TOOL_OUTPUT: usize = 16 * 1024 * 1024;
const WHISPER_MODELS: &[&str] = &["tiny", "base", "small", "medium", "large-v3"];
const FALLBACK_WHISPER_LANGUAGES: &[&str] = &["en", "id"];
const MEDIA_EXTENSIONS: &[&str] = &[
    "aac", "avi", "flac", "m4a", "m4v", "mkv", "mov", "mp3", "mp4", "mpeg", "mpg", "oga", "ogg",
    "ogv", "opus", "wav", "webm", "wma", "wmv",
];

#[derive(Debug, Clone)]
pub struct ExtractionOptions {
    pub whisper_model: String,
    pub whisper_language: Option<String>,
    pub ocr_language: String,
}

impl Default for ExtractionOptions {
    fn default() -> Self {
        Self {
            whisper_model: "base".into(),
            whisper_language: None,
            ocr_language: "eng".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WhisperLanguageList {
    pub languages: Vec<String>,
    pub available: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptSegment {
    pub start: String,
    pub end: String,
    pub text: String,
}

#[derive(Debug, Deserialize)]
struct RawTranscriptSegment {
    start: f64,
    end: f64,
    text: String,
}

struct CommandOutput {
    status: ExitStatus,
    stdout: Vec<u8>,
    stderr: Vec<u8>,
    truncated: bool,
}

struct TemporaryDirectory(PathBuf);

impl Drop for TemporaryDirectory {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn read_bounded<R: Read>(mut reader: R) -> io::Result<(Vec<u8>, bool)> {
    let mut captured = Vec::new();
    let mut buffer = [0_u8; 8192];
    let mut truncated = false;
    loop {
        let count = reader.read(&mut buffer)?;
        if count == 0 {
            break;
        }
        let remaining = MAX_TOOL_OUTPUT.saturating_sub(captured.len());
        let accepted = count.min(remaining);
        captured.extend_from_slice(&buffer[..accepted]);
        truncated |= accepted < count;
    }
    Ok((captured, truncated))
}

fn join_reader(
    reader: thread::JoinHandle<io::Result<(Vec<u8>, bool)>>,
) -> Result<(Vec<u8>, bool), AppError> {
    reader
        .join()
        .map_err(|_| AppError::Message("A local tool output reader failed".into()))?
        .map_err(AppError::from)
}

fn run_command(
    mut command: Command,
    timeout: Duration,
    description: &str,
) -> Result<CommandOutput, AppError> {
    command.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child: Child = command.spawn().map_err(|error| {
        AppError::Message(format!("{description} could not be started: {error}"))
    })?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| AppError::Message(format!("{description} did not expose stdout")))?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| AppError::Message(format!("{description} did not expose stderr")))?;
    let stdout_reader = thread::spawn(move || read_bounded(stdout));
    let stderr_reader = thread::spawn(move || read_bounded(stderr));

    let status = match child.wait_timeout(timeout)? {
        Some(status) => status,
        None => {
            let _ = child.kill();
            let _ = child.wait();
            let _ = join_reader(stdout_reader);
            let _ = join_reader(stderr_reader);
            return Err(AppError::Message(format!(
                "{description} timed out after {} seconds",
                timeout.as_secs()
            )));
        }
    };
    let (stdout, stdout_truncated) = join_reader(stdout_reader)?;
    let (stderr, stderr_truncated) = join_reader(stderr_reader)?;
    Ok(CommandOutput {
        status,
        stdout,
        stderr,
        truncated: stdout_truncated || stderr_truncated,
    })
}

fn output_detail(output: &CommandOutput) -> String {
    String::from_utf8_lossy(&output.stderr)
        .trim()
        .chars()
        .take(1200)
        .collect()
}

pub fn list_tesseract_languages() -> Result<Vec<String>, AppError> {
    let executable =
        std::env::var_os("XREEPAD_TESSERACT_CMD").unwrap_or_else(|| "tesseract".into());
    let mut command = Command::new(executable);
    command.arg("--list-langs");
    let output = run_command(command, TEXT_TOOL_TIMEOUT, "Tesseract").map_err(|error| {
        AppError::Message(format!(
            "Tesseract was not found or could not run. Install Tesseract and make sure it is on PATH: {error}"
        ))
    })?;
    if !output.status.success() {
        return Err(AppError::Message(format!(
            "Tesseract could not list installed languages. {}",
            output_detail(&output)
        )));
    }
    let languages: Vec<String> = String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| {
            let value = line.trim();
            (!value.is_empty()
                && value
                    .chars()
                    .all(|character| character.is_ascii_alphanumeric() || character == '_'))
            .then(|| value.to_string())
        })
        .collect();
    if languages.is_empty() {
        return Err(AppError::Message(
            "Tesseract is installed but has no OCR language data. Install at least one language pack.".into(),
        ));
    }
    Ok(languages)
}

fn python_commands(
    script: &str,
    arguments: &[&str],
    timeout: Duration,
) -> Result<CommandOutput, AppError> {
    let mut errors = Vec::new();
    for (program, prefix) in [("python", &[][..]), ("py", &["-3"][..])] {
        let mut command = Command::new(program);
        command.args(prefix).arg("-c").arg(script).args(arguments);
        match run_command(command, timeout, "Python/faster-whisper") {
            Ok(output) if output.status.success() => return Ok(output),
            Ok(output) => {
                let detail = output_detail(&output);
                errors.push(if detail.is_empty() {
                    format!("{program} exited with {}", output.status)
                } else {
                    detail
                });
            }
            Err(error) => errors.push(error.to_string()),
        }
    }
    Err(AppError::Message(format!(
        "Audio/video transcription requires Python with faster-whisper and its audio dependencies. Install them with `python -m pip install faster-whisper av`; the model downloads on first use. {}",
        errors.join(" | ")
    )))
}

pub fn list_whisper_languages() -> WhisperLanguageList {
    const SCRIPT: &str = r#"
import json
from faster_whisper.tokenizer import _LANGUAGE_CODES
print(json.dumps(list(_LANGUAGE_CODES)))
"#;
    let fallback = || {
        WhisperLanguageList {
        languages: FALLBACK_WHISPER_LANGUAGES.iter().map(|value| value.to_string()).collect(),
        available: false,
        message: "Whisper language discovery is unavailable. Install Python and faster-whisper; English and Indonesian remain selectable.".into(),
    }
    };
    let Ok(output) = python_commands(SCRIPT, &[], TEXT_TOOL_TIMEOUT) else {
        return fallback();
    };
    if output.truncated {
        return fallback();
    }
    let languages: Result<Vec<String>, _> = serde_json::from_slice(&output.stdout);
    match languages {
        Ok(languages)
            if !languages.is_empty()
                && languages.iter().all(|language| {
                    !language.is_empty()
                        && language
                            .chars()
                            .all(|character| character.is_ascii_alphanumeric() || character == '_')
                }) =>
        {
            WhisperLanguageList {
                languages,
                available: true,
                message: "Languages provided by the installed faster-whisper package.".into(),
            }
        }
        _ => fallback(),
    }
}

pub fn extract_text(
    path: &Path,
    options: &ExtractionOptions,
) -> Result<(String, String), AppError> {
    let suffix = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    match suffix.as_str() {
        "txt" | "md" | "markdown" => {
            let text = std::fs::read_to_string(path)?;
            Ok((text, "line".into()))
        }
        "csv" => extract_csv_text(path),
        "pdf" => extract_pdf_text(path, options),
        extension if MEDIA_EXTENSIONS.contains(&extension) => {
            let segments = transcribe_media(
                path,
                &options.whisper_model,
                options.whisper_language.as_deref(),
            )?;
            let text = segments
                .iter()
                .map(|segment| format!("[{}-{}] {}", segment.start, segment.end, segment.text))
                .collect::<Vec<_>>()
                .join("\n");
            Ok((text, "time".into()))
        }
        other => Err(AppError::Message(format!(
            "Text extraction is not supported for .{other}"
        ))),
    }
}

fn extract_csv_text(path: &Path) -> Result<(String, String), AppError> {
    let mut reader = csv::ReaderBuilder::new()
        .flexible(true)
        .from_path(path)
        .map_err(|error| AppError::Message(format!("Could not read CSV: {error}")))?;
    let mut text = String::new();
    for (index, record) in reader.records().enumerate() {
        let record = record
            .map_err(|error| AppError::Message(format!("Could not read CSV row: {error}")))?;
        text.push_str(&format!("CSV row {}: ", index + 1));
        text.push_str(&record.iter().collect::<Vec<_>>().join(" | "));
        text.push('\n');
    }
    Ok((text, "row".into()))
}

fn extract_pdf_text(
    path: &Path,
    options: &ExtractionOptions,
) -> Result<(String, String), AppError> {
    let document = Document::load(path)
        .map_err(|error| AppError::Message(format!("Could not read PDF: {error}")))?;
    let (mut text, pages_without_text) = extract_pdf_pages(&document)?;
    if !pages_without_text.is_empty() {
        let ocr_text = extract_pdf_ocr_text(path, &pages_without_text, &options.ocr_language)?;
        text.push_str(&ocr_text);
    }
    if text.trim().is_empty() {
        return Err(AppError::Message(
            "PDF contains no extractable text. Scanned PDFs require Tesseract and Poppler (pdftoppm).".into(),
        ));
    }
    Ok((text, "page".into()))
}

fn extract_pdf_pages(document: &Document) -> Result<(String, Vec<usize>), AppError> {
    let mut text = String::new();
    let mut pages_without_text = Vec::new();
    let pages = document.get_pages();
    for page_number in pages.keys() {
        let page_text = document.extract_text(&[*page_number]).map_err(|error| {
            AppError::Message(format!(
                "Could not extract text from PDF page {page_number}: {error}"
            ))
        })?;
        if page_text.trim().is_empty() {
            pages_without_text.push(*page_number as usize);
        } else {
            text.push_str(&format!("PDF page {page_number}:\n{}\n", page_text.trim()));
        }
    }
    Ok((text, pages_without_text))
}

fn validate_ocr_language(language: &str, installed: &[String]) -> Result<(), AppError> {
    let codes: Vec<&str> = language.split('+').collect();
    if codes.is_empty()
        || codes.iter().any(|code| {
            code.is_empty()
                || !code
                    .chars()
                    .all(|character| character.is_ascii_alphanumeric() || character == '_')
        })
    {
        return Err(AppError::Message(
            "OCR language must contain Tesseract language codes separated by '+', such as eng+ind."
                .into(),
        ));
    }
    if codes
        .iter()
        .any(|code| !installed.iter().any(|value| value == code))
    {
        return Err(AppError::Message(format!(
            "Tesseract does not have OCR language '{}'. Installed languages: {}",
            codes.join("+"),
            installed.join(", ")
        )));
    }
    Ok(())
}

fn extract_pdf_ocr_text(
    path: &Path,
    page_numbers: &[usize],
    language: &str,
) -> Result<String, AppError> {
    let installed = list_tesseract_languages()?;
    validate_ocr_language(language, &installed)?;
    let temp_path = std::env::temp_dir().join(format!("xreepad-ocr-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir(&temp_path)?;
    let _temp_dir = TemporaryDirectory(temp_path.clone());
    let renderer = std::env::var_os("XREEPAD_PDFTOPPM_CMD").unwrap_or_else(|| "pdftoppm".into());
    let tesseract = std::env::var_os("XREEPAD_TESSERACT_CMD").unwrap_or_else(|| "tesseract".into());
    let mut text = String::new();

    for page_number in page_numbers {
        let output_prefix = temp_path.join(format!("page-{page_number}"));
        let mut render = Command::new(&renderer);
        render
            .arg("-f")
            .arg(page_number.to_string())
            .arg("-l")
            .arg(page_number.to_string())
            .arg("-singlefile")
            .arg("-scale-to")
            .arg(OCR_RENDER_MAX_PIXELS.to_string())
            .arg("-png")
            .arg(path)
            .arg(&output_prefix);
        let rendered = run_command(render, OCR_TIMEOUT, "Poppler pdftoppm")?;
        if !rendered.status.success() {
            return Err(AppError::Message(format!(
                "Could not render PDF page {page_number} for OCR. Install Poppler and ensure pdftoppm is on PATH. {}",
                output_detail(&rendered)
            )));
        }
        let image_path = output_prefix.with_extension("png");
        if !image_path.is_file() {
            return Err(AppError::Message(format!(
                "Poppler did not produce an image for PDF page {page_number}."
            )));
        }

        let mut ocr = Command::new(&tesseract);
        ocr.arg(&image_path)
            .arg("stdout")
            .arg("-l")
            .arg(language)
            .arg("--dpi")
            .arg("300");
        let result = run_command(ocr, OCR_TIMEOUT, "Tesseract OCR")?;
        if !result.status.success() {
            return Err(AppError::Message(format!(
                "Tesseract failed on PDF page {page_number}. {}",
                output_detail(&result)
            )));
        }
        let page_text = String::from_utf8_lossy(&result.stdout).trim().to_string();
        if !page_text.is_empty() {
            text.push_str(&format!("PDF page {page_number} (OCR):\n{page_text}\n"));
        }
    }
    if text.trim().is_empty() {
        return Err(AppError::Message(
            "OCR found no readable text on scanned PDF pages.".into(),
        ));
    }
    Ok(text)
}

pub fn transcribe_media(
    path: &Path,
    model: &str,
    language: Option<&str>,
) -> Result<Vec<TranscriptSegment>, AppError> {
    if !WHISPER_MODELS.contains(&model) {
        return Err(AppError::Message(format!(
            "Unsupported Whisper model '{model}'. Choose tiny, base, small, medium, or large-v3."
        )));
    }
    let language = language.unwrap_or("auto");
    if language != "auto"
        && (language.is_empty()
            || !language
                .chars()
                .all(|character| character.is_ascii_alphanumeric() || character == '_'))
    {
        return Err(AppError::Message("Invalid Whisper language code.".into()));
    }
    const SCRIPT: &str = r#"
import json, sys
from faster_whisper import WhisperModel
model = WhisperModel(sys.argv[1], device="cpu", compute_type="int8")
language = None if sys.argv[3] == "auto" else sys.argv[3]
segments, _ = model.transcribe(sys.argv[2], vad_filter=True, language=language)
print(json.dumps([
    {"start": item.start, "end": item.end, "text": item.text}
    for item in segments
], ensure_ascii=False))
"#;
    let path_string = path.to_string_lossy().into_owned();
    let output = python_commands(SCRIPT, &[model, &path_string, language], WHISPER_TIMEOUT)?;
    if output.truncated {
        return Err(AppError::Message(
            "Whisper transcription output exceeded the safe 16 MiB limit.".into(),
        ));
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let json_line = stdout
        .lines()
        .rev()
        .find(|line| line.trim_start().starts_with('['))
        .ok_or_else(|| AppError::Message("Whisper returned no transcript data.".into()))?;
    let raw_segments: Vec<RawTranscriptSegment> = serde_json::from_str(json_line)
        .map_err(|error| AppError::Message(format!("Invalid Whisper output: {error}")))?;
    let mut segments = Vec::new();
    for segment in raw_segments {
        if !segment.start.is_finite()
            || !segment.end.is_finite()
            || segment.start < 0.0
            || segment.end < segment.start
        {
            return Err(AppError::Message(
                "Whisper returned an invalid timestamp.".into(),
            ));
        }
        let text = segment.text.trim();
        if text.is_empty() {
            continue;
        }
        segments.push(TranscriptSegment {
            start: format_timestamp(segment.start.floor() as u64),
            end: format_timestamp(segment.end.ceil().max(segment.start.floor() + 1.0) as u64),
            text: text.to_string(),
        });
    }
    if segments.is_empty() {
        return Err(AppError::Message(format!(
            "Whisper recognized no speech in {}.",
            path.file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("the media file")
        )));
    }
    Ok(segments)
}

fn format_timestamp(total_seconds: u64) -> String {
    let hours = total_seconds / 3600;
    let minutes = (total_seconds % 3600) / 60;
    let seconds = total_seconds % 60;
    format!("{hours:02}:{minutes:02}:{seconds:02}")
}

#[cfg(test)]
mod tests {
    use super::{ExtractionOptions, extract_pdf_pages, format_timestamp, validate_ocr_language};
    use lopdf::{Document, Object, Stream, dictionary};

    #[test]
    fn extracts_pdf_using_page_number_not_object_id() {
        let mut document = Document::with_version("1.5");
        let pages_id = document.new_object_id();
        for _ in 0..40 {
            document.add_object(Object::Integer(0));
        }
        let page_id = document.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "Resources" => dictionary! {},
            "Contents" => Stream::new(dictionary! {}, Vec::new()),
            "MediaBox" => vec![0.into(), 0.into(), 1.into(), 1.into()],
        });
        document.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
                "Type" => "Pages",
                "Kids" => vec![page_id.into()],
                "Count" => 1,
            }),
        );
        let catalog_id = document.add_object(dictionary! {
            "Type" => "Catalog",
            "Pages" => pages_id,
        });
        document.trailer.set("Root", catalog_id);

        assert_ne!(page_id.0, 1);
        let (text, pages_without_text) = extract_pdf_pages(&document).unwrap();
        assert!(text.is_empty());
        assert_eq!(pages_without_text, vec![1]);
    }

    #[test]
    fn formats_transcription_timestamps() {
        assert_eq!(format_timestamp(0), "00:00:00");
        assert_eq!(format_timestamp(3661), "01:01:01");
    }

    #[test]
    fn validates_combined_installed_ocr_languages() {
        let installed = vec!["eng".to_string(), "ind".to_string()];
        assert!(validate_ocr_language("eng+ind", &installed).is_ok());
        assert!(validate_ocr_language("eng+fra", &installed).is_err());
        assert!(validate_ocr_language("eng+", &installed).is_err());
        assert_eq!(ExtractionOptions::default().whisper_model, "base");
    }
}
