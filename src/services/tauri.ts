import { invoke } from "@tauri-apps/api/core";

export type SettingsValues = Record<string, unknown>;

export async function getSettings(): Promise<SettingsValues> {
  return invoke<SettingsValues>("get_settings");
}

export async function saveSettings(values: SettingsValues): Promise<void> {
  await invoke("save_settings", { values });
}

export async function validateOllamaUrl(url: string): Promise<string> {
  return invoke<string>("validate_ollama_url", { url });
}

export async function listOllamaModels(baseUrl: string): Promise<string[]> {
  return invoke<string[]>("list_ollama_models", { baseUrl });
}

export async function listTesseractLanguages(): Promise<string[]> {
  return invoke<string[]>("list_tesseract_languages");
}

export type WhisperLanguageList = {
  languages: string[];
  available: boolean;
  message: string;
};

export async function listWhisperLanguages(): Promise<WhisperLanguageList> {
  return invoke<WhisperLanguageList>("list_whisper_languages");
}

export async function initializeNotebook(path: string): Promise<string> {
  return invoke<string>("initialize_notebook", { path });
}

export async function initializeDefaultNotebook(): Promise<string> {
  return invoke<string>("initialize_default_notebook");
}

export async function openAttachmentExternally(
  notebookPath: string,
  noteId: string,
  storedName: string,
): Promise<void> {
  await invoke("open_attachment_externally", {
    notebookPath,
    noteId,
    storedName,
  });
}

export async function createNotebook(path: string): Promise<string> {
  return invoke<string>("create_notebook", { path });
}

export async function openNotebook(path: string): Promise<string> {
  return invoke<string>("open_notebook", { path });
}

export async function exportNotebook(
  notebookPath: string,
  archivePath: string,
): Promise<void> {
  await invoke("export_notebook_command", { notebookPath, archivePath });
}

export async function restoreNotebook(
  archivePath: string,
  destinationPath: string,
  replaceExisting = false,
): Promise<string | null> {
  return invoke<string | null>("restore_notebook_command", {
    archivePath,
    destinationPath,
    replaceExisting,
  });
}

export type NoteDto = {
  id: string;
  parentId: string | null;
  title: string;
  markdown: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  metadata: Record<string, unknown>;
};

export async function listNotes(notebookPath: string): Promise<NoteDto[]> {
  return invoke<NoteDto[]>("list_notes", { path: notebookPath });
}

export async function createNote(
  notebookPath: string,
  title = "New note",
  parentId: string | null = null,
): Promise<string> {
  return invoke<string>("create_note", {
    path: notebookPath,
    title,
    parentId,
  });
}

export async function updateNote(
  notebookPath: string,
  noteId: string,
  title: string,
  markdown: string,
): Promise<void> {
  await invoke("update_note", { path: notebookPath, noteId, title, markdown });
}

export async function updateNoteMetadata(
  notebookPath: string,
  noteId: string,
  metadata: Record<string, unknown>,
): Promise<void> {
  await invoke("update_note_metadata", { path: notebookPath, noteId, metadata });
}

export async function deleteNote(
  notebookPath: string,
  noteId: string,
): Promise<void> {
  await invoke("delete_note", { path: notebookPath, noteId });
}

export async function searchNotes(
  notebookPath: string,
  query: string,
): Promise<NoteDto[]> {
  return invoke<NoteDto[]>("search_notes", { path: notebookPath, query });
}

export async function moveNote(
  notebookPath: string,
  noteId: string,
  offset: number,
): Promise<boolean> {
  return invoke<boolean>("move_note_command", { path: notebookPath, noteId, offset });
}

export async function moveNoteTo(
  notebookPath: string,
  noteId: string,
  parentId: string | null,
  index: number,
): Promise<boolean> {
  return invoke<boolean>("move_note_to_command", {
    path: notebookPath,
    noteId,
    parentId,
    index,
  });
}

export async function moveNotesTo(
  notebookPath: string,
  noteIds: string[],
  parentId: string | null,
  index: number,
): Promise<boolean> {
  return invoke<boolean>("move_notes_to_command", {
    path: notebookPath,
    noteIds,
    parentId,
    index,
  });
}

export async function copyNotesTo(
  notebookPath: string,
  noteIds: string[],
  parentId: string | null,
  index: number,
): Promise<string[]> {
  return invoke<string[]>("copy_notes_to_command", {
    path: notebookPath,
    noteIds,
    parentId,
    index,
  });
}

export async function indentNote(
  notebookPath: string,
  noteId: string,
): Promise<boolean> {
  return invoke<boolean>("indent_note_command", { path: notebookPath, noteId });
}

export async function outdentNote(
  notebookPath: string,
  noteId: string,
): Promise<boolean> {
  return invoke<boolean>("outdent_note_command", { path: notebookPath, noteId });
}

export async function createSibling(
  notebookPath: string,
  noteId: string,
  offset: number,
): Promise<string> {
  return invoke<string>("create_sibling_command", { path: notebookPath, noteId, offset });
}

export type AttachmentDto = {
  id: string;
  noteId: string;
  storedName: string;
  originalName: string;
  contentType: string;
  fileSize: number;
  addedAt: string;
};

export type AttachmentPreviewDto = {
  kind: "text" | "markdown" | "csv" | "pdf" | "video" | "image" | "audio";
  contentType: string;
  text: string | null;
  rows: string[][] | null;
  dataBase64: string | null;
  truncated: boolean;
};

export async function addAttachment(
  notebookPath: string,
  noteId: string,
  sourcePath: string,
): Promise<AttachmentDto> {
  return invoke<AttachmentDto>("add_attachment", {
    path: notebookPath,
    noteId,
    sourcePath,
  });
}

export async function addAttachmentFromBytes(
  notebookPath: string,
  noteId: string,
  originalName: string,
  contentBase64: string,
): Promise<AttachmentDto> {
  return invoke<AttachmentDto>("add_attachment_from_bytes", {
    path: notebookPath,
    noteId,
    originalName,
    contentBase64,
  });
}

export async function listAttachments(
  notebookPath: string,
  noteId: string,
): Promise<AttachmentDto[]> {
  return invoke<AttachmentDto[]>("list_attachments", {
    path: notebookPath,
    noteId,
  });
}

export async function previewAttachment(
  notebookPath: string,
  noteId: string,
  storedName: string,
): Promise<AttachmentPreviewDto> {
  return invoke<AttachmentPreviewDto>("preview_attachment", {
    path: notebookPath,
    noteId,
    storedName,
  });
}

export async function cleanupAttachments(notebookPath: string): Promise<number> {
  return invoke<number>("cleanup_attachments", { path: notebookPath });
}

export type AiAnswer = {
  answer: string;
  found: boolean;
  sourceLabel: string;
};

export type AiAttachmentCitation = {
  attachmentName: string;
  locations: string[];
};

export type AiExtractionWarning = {
  attachmentName: string;
  message: string;
};

export type CrossAttachmentAnswer = {
  answer: string;
  found: boolean;
  sources: AiAttachmentCitation[];
  warnings: AiExtractionWarning[];
};

export type AiProgressEvent = {
  operationId: string;
  stage: "extracting" | "generating";
  completed: number;
  total: number;
  currentFile: string | null;
  message: string;
};

export type TranscriptSegment = {
  start: string;
  end: string;
  text: string;
};

export async function transcribeAttachment(
  notebookPath: string,
  noteId: string,
  storedName: string,
  whisperModel: string,
  whisperLanguage: string,
): Promise<TranscriptSegment[]> {
  return invoke<TranscriptSegment[]>("transcribe_attachment", {
    notebookPath,
    noteId,
    storedName,
    whisperModel,
    whisperLanguage,
  });
}

export type ExtractionSettings = {
  whisperModel: string;
  whisperLanguage: string;
  ocrLanguage: string;
};

export async function summarizeAttachment(
  notebookPath: string,
  storedName: string,
  model: string,
  operationId: string,
  ollamaUrl = "http://127.0.0.1:11434",
  extractionSettings: ExtractionSettings = {
    whisperModel: "base",
    whisperLanguage: "auto",
    ocrLanguage: "eng",
  },
): Promise<string> {
  return invoke<string>("summarize_attachment", {
    notebookPath,
    storedName,
    model,
    operationId,
    ollamaUrl,
    ...extractionSettings,
  });
}

export async function askAttachment(
  notebookPath: string,
  storedName: string,
  model: string,
  question: string,
  ollamaUrl = "http://127.0.0.1:11434",
  extractionSettings: ExtractionSettings = {
    whisperModel: "base",
    whisperLanguage: "auto",
    ocrLanguage: "eng",
  },
): Promise<AiAnswer> {
  return invoke<AiAnswer>("ask_attachment", {
    notebookPath,
    storedName,
    model,
    question,
    ollamaUrl,
    ...extractionSettings,
  });
}

export async function askAttachments(
  notebookPath: string,
  noteId: string,
  storedNames: string[],
  model: string,
  question: string,
  operationId: string,
  ollamaUrl = "http://127.0.0.1:11434",
  extractionSettings: ExtractionSettings = {
    whisperModel: "base",
    whisperLanguage: "auto",
    ocrLanguage: "eng",
  },
): Promise<CrossAttachmentAnswer> {
  return invoke<CrossAttachmentAnswer>("ask_attachments", {
    notebookPath,
    noteId,
    storedNames,
    model,
    question,
    operationId,
    ollamaUrl,
    ...extractionSettings,
  });
}

export async function cancelAiOperation(operationId: string): Promise<boolean> {
  return invoke<boolean>("cancel_ai_operation", { operationId });
}
