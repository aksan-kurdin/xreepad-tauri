import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type WheelEvent as ReactWheelEvent,
} from "react";
import { confirm, open, save } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { PhysicalPosition, PhysicalSize } from "@tauri-apps/api/dpi";
import { availableMonitors, getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import {
  createNotebook,
  openNotebook,
  exportNotebook,
  restoreNotebook,
  listNotes,
  createNote,
  updateNote,
  deleteNote,
  searchNotes,
  moveNote,
  indentNote,
  outdentNote,
  createSibling as createSiblingNote,
  addAttachment,
  listAttachments,
  previewAttachment,
  summarizeAttachment,
  askAttachments,
  cancelAiOperation,
  transcribeAttachment,
  validateOllamaUrl,
  listOllamaModels,
  listTesseractLanguages,
  listWhisperLanguages,
  moveNotesTo,
  copyNotesTo,
  cleanupAttachments,
  openAttachmentExternally,
  addAttachmentFromBytes,
  getSettings,
  saveSettings,
  updateNoteMetadata,
  initializeDefaultNotebook,
  type AttachmentDto,
  type AttachmentPreviewDto,
  type AiProgressEvent,
  type CrossAttachmentAnswer,
  type NoteDto,
  type TranscriptSegment,
} from "./services/tauri";
import { AiOperationGate, isAiTargetCurrent } from "./services/ai-operations";
import {
  decorateVisualCodeBlocks,
  htmlToMarkdown,
  markdownToHtml,
  markdownSourceOffsetToTextOffset,
  markdownToVisualHtml,
  sanitizeRichHtml,
  visualCodeBlockText,
} from "./services/markdown";
import { toggleFencedCodeBlock } from "./services/markdown-code";
import {
  attachmentMarkdownLink,
  insertMarkdownLinks,
} from "./services/attachment-markdown";
import {
  base64ToBlobUrl,
  markdownWithInlineAttachmentLinks,
  renderInlineAttachmentPreviews,
} from "./services/inline-attachments";
import { toggleMarkdownBlockFormat } from "./services/markdown-block";
import {
  getLastOpenedNotebookPath,
  getRecentNotebookPaths,
} from "./services/notebook-history";
import {
  fileToBase64,
  canAcceptTextDrop,
  hasFileDrop,
  insertDroppedPlainText,
  readDroppedPlainText,
} from "./services/text-drop";
import { readClipboardMarkdown } from "./services/clipboard";
import {
  createEditorHistory,
  recordEditorChange,
  stepEditorHistory,
  type EditorHistory,
} from "./services/editor-history";
import {
  isRecord,
  readTableWidths,
  withAttachmentDisplayMode,
  withAttachmentImageWidth,
  withAttachmentSummary,
  withTableWidths,
  type AttachmentDisplayMode,
  type TableWidths,
} from "./services/metadata";
import {
  getNoteSelectionAfterDelete,
  getTopLevelSelectedNoteIds,
  getTreeDropPlacement,
  getTreeSelectionRange,
  type TreeDropPlacement,
} from "./services/note-tree";
import { titleFromFirstLine } from "./services/note-title";
import {
  DEFAULT_EDITOR_ZOOM,
  adjustEditorZoom,
  resetEditorZoom,
} from "./services/editor-zoom";
import { resolveOllamaModel } from "./services/ollama-model-selection";
import { includeUnsavedCurrentNote } from "./services/search";
import packageInfo from "../package.json";
import "./App.css";

type ToolbarAction = {
  label: string;
  shortcut?: string;
  disabled?: boolean;
  icon: string;
};

type ClipboardNotePlacement = "sibling" | "child";

type TableResize = {
  pointerId: number;
  table: HTMLTableElement;
  columnIndex: number;
  startX: number;
  startWidth: number;
  widths: number[];
};

type AttachmentResize = {
  pointerId: number;
  startY: number;
  startHeight: number;
};

type DropContext = {
  notebookPath: string | null;
  activeNoteId: string | null;
  noteTitle: string;
  noteMarkdown: string;
  markdownMode: boolean;
};

type AiOperation = {
  operationId: string;
  notebookPath: string;
  noteId: string;
  targetVersion: number;
  label: string;
  progressMessage: string;
  progressStage: AiProgressEvent["stage"] | null;
  completed: number;
  total: number;
  canCancel: boolean;
  cancelRequested: boolean;
};

type AttachmentQuestionScope = {
  storedNames: string[];
  label: string;
};

type TreeDropIndicator =
  | { type: "note"; noteId: string; placement: TreeDropPlacement }
  | { type: "root-end" };

type StoredWindowBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
  maximized: boolean;
};

type UiLayoutSettings = {
  navigationPanelWidth: number;
  navigationPanelVisible: boolean;
  attachmentPanelHeight: number;
  attachmentsExpanded: boolean;
};

function parseTreeNoteDragData(value: string): string[] | null {
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      !Array.isArray(parsed) ||
      !parsed.every((noteId) => typeof noteId === "string")
    ) {
      return null;
    }
    return [...new Set(parsed)];
  } catch {
    return null;
  }
}

const TREE_NOTE_DRAG_TYPE = "application/x-xreepad-notes";
const TREE_TEXT_DRAG_TYPES = ["text/plain", "text/html"];
const MIN_NAVIGATION_PANEL_WIDTH = 220;
const MIN_DOCUMENT_PANEL_WIDTH = 400;
const NAVIGATION_RESIZER_WIDTH = 6;

function hasExternalTreeTextDrag(types: ArrayLike<string>): boolean {
  const availableTypes = Array.from(types).map((type) => type.toLowerCase());
  return (
    !availableTypes.includes(TREE_NOTE_DRAG_TYPE) &&
    !availableTypes.includes("files") &&
    TREE_TEXT_DRAG_TYPES.some((type) => availableTypes.includes(type))
  );
}

function readStoredWindowBounds(value: unknown): StoredWindowBounds | null {
  if (!isRecord(value)) return null;
  const { x, y, width, height, maximized } = value;
  if (
    typeof x !== "number" ||
    !Number.isFinite(x) ||
    typeof y !== "number" ||
    !Number.isFinite(y) ||
    typeof width !== "number" ||
    !Number.isFinite(width) ||
    width < 400 ||
    typeof height !== "number" ||
    !Number.isFinite(height) ||
    height < 300 ||
    typeof maximized !== "boolean"
  ) {
    return null;
  }
  return { x, y, width, height, maximized };
}

const menuLabels = ["File", "Edit", "Notes", "Format", "Insert", "View", "Help"];
const menuItems: Record<string, string[]> = {
  File: ["Save Note", "New Notebook", "Open Notebook", "Export Notebook", "Restore Notebook", "Exit"],
  Edit: ["Undo", "Redo", "Find", "Preferences"],
  Notes: ["New Note", "Add Note from Clipboard", "New Child Note", "New Sibling Above", "New Sibling Below", "Move Up", "Move Down", "Indent", "Outdent", "Delete", "Attach File"],
  Format: ["Bold", "Italic", "Strikethrough", "Heading 1", "Heading 2", "Quote", "Bulleted List", "Numbered List", "Code Block"],
  Insert: ["Link", "Table", "Horizontal Rule"],
  View: ["Toggle Notebook Tree", "Markdown Source Mode", "Reset Zoom (100%)"],
  Help: ["About XreePad"],
};

const menuShortcuts: Record<string, string> = {
  "Save Note": "Ctrl+S",
  Undo: "Ctrl+Z",
  Redo: "Ctrl+Y",
  Find: "Ctrl+F",
  "New Note": "Ctrl+N",
  "Add Note from Clipboard": "Ctrl+Shift+V",
  "New Child Note": "Ctrl+Shift+N",
  "New Sibling Above": "Ctrl+Enter",
  "New Sibling Below": "Enter",
  "Move Up": "Ctrl+Up",
  "Move Down": "Ctrl+Down",
  Indent: "Ctrl+Right",
  Outdent: "Ctrl+Left",
  Delete: "Ctrl+Delete",
  "Attach File": "Ctrl+Shift+A",
  Bold: "Ctrl+B",
  Italic: "Ctrl+I",
  "Reset Zoom (100%)": "Ctrl+0",
};

const toolbarActions: ToolbarAction[] = [
  { label: "New notebook", icon: "notebook-new.svg" },
  { label: "Open notebook", icon: "notebook-open.svg" },
  { label: "Export notebook", icon: "notebook-open.svg" },
  { label: "Restore notebook", icon: "notebook-new.svg" },
  { label: "New note", icon: "note-new.svg", shortcut: "Ctrl+N" },
  { label: "New child", icon: "note-child.svg", shortcut: "Ctrl+Shift+N" },
  {
    label: "Add note from clipboard",
    icon: "note-clipboard.svg",
    shortcut: "Ctrl+Shift+V",
  },
  { label: "Sibling above", icon: "sibling-above.svg", shortcut: "Ctrl+Enter" },
  { label: "Sibling below", icon: "sibling-below.svg", shortcut: "Enter" },
  { label: "Move up", icon: "move-up.svg", shortcut: "Ctrl+Up" },
  { label: "Move down", icon: "move-down.svg", shortcut: "Ctrl+Down" },
  { label: "Indent", icon: "indent.svg", shortcut: "Ctrl+Right" },
  { label: "Outdent", icon: "outdent.svg", shortcut: "Ctrl+Left" },
  { label: "Delete", icon: "delete.svg", shortcut: "Ctrl+Delete" },
  { label: "Attach", icon: "attach.svg", shortcut: "Ctrl+Shift+A" },
];

function setVisualTextSelection(
  editor: HTMLDivElement,
  start: number,
  end: number,
): Range {
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest(
        ".code-copy-button, .inline-attachment-widget, .hidden-inline-attachment, .attachment-preview-actions, [data-attachment-ui]",
      )
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });
  const textNodes: Text[] = [];
  let node: Node | null;
  while ((node = walker.nextNode())) {
    if (node instanceof Text) textNodes.push(node);
  }

  const boundaryAt = (offset: number): [Node, number] => {
    let remaining = Math.max(0, offset);
    for (const textNode of textNodes) {
      const length = textNode.textContent?.length ?? 0;
      if (remaining <= length) return [textNode, remaining];
      remaining -= length;
    }
    const last = textNodes[textNodes.length - 1];
    return last
      ? [last, last.textContent?.length ?? 0]
      : [editor, 0];
  };

  const [startNode, startOffset] = boundaryAt(start);
  const [endNode, endOffset] = boundaryAt(Math.max(start, end));
  const range = document.createRange();
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset);
  editor.focus();
  const selection = document.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  return range;
}

function visualTextOffset(editor: HTMLDivElement, node: Node, offset: number): number {
  const prefix = document.createRange();
  prefix.selectNodeContents(editor);
  prefix.setEnd(node, offset);
  const walker = document.createTreeWalker(
    prefix.cloneContents(),
    NodeFilter.SHOW_TEXT,
    {
      acceptNode: (textNode) =>
        textNode.parentElement?.closest(
          ".code-copy-button, .inline-attachment-widget, .hidden-inline-attachment, .attachment-preview-actions, [data-attachment-ui]",
        )
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
    },
  );
  let length = 0;
  let textNode: Node | null;
  while ((textNode = walker.nextNode())) {
    length += textNode.textContent?.length ?? 0;
  }
  return length;
}

function App() {
  const workspaceRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const clipboardComboRef = useRef<HTMLDivElement>(null);
  const visualEditorRef = useRef<HTMLDivElement>(null);
  const sourceEditorRef = useRef<HTMLTextAreaElement>(null);
  const savedEditorRangeRef = useRef<Range | null>(null);
  const pendingSourceToVisualSelectionRef = useRef<{
    noteId: string;
    start: number;
    end: number;
  } | null>(null);
  const focusNewNoteTitle = () => {
    requestAnimationFrame(() => {
      titleRef.current?.focus();
      titleRef.current?.select();
    });
  };
  const savedSourceSelectionRef = useRef<{ start: number; end: number } | null>(null);
  const closeCleanupInProgressRef = useRef(false);
  const pendingTreeFocusRef = useRef<string | null>(null);
  const treeSelectionAnchorRef = useRef<string | null>(null);
  const noteSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const attachmentDropQueueRef = useRef<Promise<void>>(Promise.resolve());
  const metadataSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const aiOperationRef = useRef<AiOperation | null>(null);
  const aiOperationGateRef = useRef(new AiOperationGate());
  const pendingOllamaModelResolverRef = useRef<
    ((model: string | null) => void) | null
  >(null);
  const ollamaModelSetupRef = useRef(false);
  const ollamaModelRef = useRef("");
  const ollamaUrlRef = useRef("http://127.0.0.1:11434");
  const settingsLoadPromiseRef = useRef<Promise<Record<string, unknown>>>(
    Promise.resolve({}),
  );
  const settingsLoadErrorRef = useRef<string | null>(null);
  const noteHistoryRef = useRef(new Map<string, EditorHistory>());
  const historyIdentityRef = useRef<string | null>(null);
  const tableWidthsRef = useRef<TableWidths>([]);
  const tableResizeRef = useRef<TableResize | null>(null);
  const attachmentResizeRef = useRef<AttachmentResize | null>(null);
  const inlineAttachmentCleanupRef = useRef<(() => void) | null>(null);
  const pendingVisualAttachmentCaretRef = useRef<{
    notebookPath: string;
    noteId: string;
    storedName: string;
  } | null>(null);
  const noteMetadataRef = useRef<Record<string, unknown>>({});
  const notebookPathRef = useRef<string | null>(null);
  const activeNoteIdRef = useRef<string | null>(null);
  const dropContextRef = useRef<DropContext>({
    notebookPath: null,
    activeNoteId: null,
    noteTitle: "",
    noteMarkdown: "",
    markdownMode: false,
  });
  const persistNoteRef = useRef<
    (path: string, noteId: string, title: string, markdown: string) => Promise<void>
  >(() => Promise.resolve());
  const [searchQuery, setSearchQuery] = useState("");
  const [navigationPanelWidth, setNavigationPanelWidth] = useState(280);
  const [navigationPanelVisible, setNavigationPanelVisible] = useState(true);
  const [markdownMode, setMarkdownMode] = useState(false);
  const [tableDialogOpen, setTableDialogOpen] = useState(false);
  const [tableColumns, setTableColumns] = useState("3");
  const [tableRows, setTableRows] = useState("3");
  const [attachmentsExpanded, setAttachmentsExpanded] = useState(true);
  const [attachmentPanelHeight, setAttachmentPanelHeight] = useState(150);
  const [attachmentPreview, setAttachmentPreview] = useState<AttachmentPreviewDto | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{
    notebookPath: string;
    noteId: string;
    attachment: AttachmentDto;
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null);
  const [videoPreviewFailed, setVideoPreviewFailed] = useState(false);
  const [audioPreviewFailed, setAudioPreviewFailed] = useState(false);
  const [fileDragOverEditor, setFileDragOverEditor] = useState(false);
  const [notebookPath, setNotebookPath] = useState<string | null>(null);
  const [notes, setNotes] = useState<NoteDto[]>([]);
  const [selectedTreeNoteIds, setSelectedTreeNoteIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [treeDropIndicator, setTreeDropIndicator] =
    useState<TreeDropIndicator | null>(null);
  const [collapsedNoteIds, setCollapsedNoteIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [searchResults, setSearchResults] = useState<NoteDto[]>([]);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [noteTitle, setNoteTitle] = useState("");
  const [noteMarkdown, setNoteMarkdown] = useState("");
  const [noteMetadata, setNoteMetadata] = useState<Record<string, unknown>>({});
  const [attachments, setAttachments] = useState<AttachmentDto[]>([]);
  const [aiOperation, setAiOperation] = useState<AiOperation | null>(null);
  const [attachmentQuestionOpen, setAttachmentQuestionOpen] = useState(false);
  const [attachmentQuestionScope, setAttachmentQuestionScope] =
    useState<AttachmentQuestionScope | null>(null);
  const [attachmentQuestion, setAttachmentQuestion] = useState("");
  const [attachmentAnswer, setAttachmentAnswer] =
    useState<CrossAttachmentAnswer | null>(null);
  const [attachmentQuestionError, setAttachmentQuestionError] = useState("");
  const [informationDialog, setInformationDialog] = useState<
    "about" | "license" | "third-party" | null
  >(null);
  const [licenseText, setLicenseText] = useState("");
  const [licenseLoading, setLicenseLoading] = useState(false);
  const [licenseError, setLicenseError] = useState("");
  const [modelSelectionOpen, setModelSelectionOpen] = useState(false);
  const [modelSelection, setModelSelection] = useState("");
  const [modelSelectionError, setModelSelectionError] = useState("");
  const [ollamaSetupBusy, setOllamaSetupBusy] = useState(false);
  const [editorZoom, setEditorZoom] = useState(DEFAULT_EDITOR_ZOOM);
  const [statusMessage, setStatusMessage] = useState(
    "Create or open a notebook to begin.",
  );
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [clipboardMenuOpen, setClipboardMenuOpen] = useState(false);
  const [clipboardMenuPosition, setClipboardMenuPosition] = useState({
    top: 0,
    left: 0,
  });
  const [clipboardNotePlacement, setClipboardNotePlacement] =
    useState<ClipboardNotePlacement>("sibling");
  const getMaximumNavigationPanelWidth = () =>
    Math.max(
      MIN_NAVIGATION_PANEL_WIDTH,
      (workspaceRef.current?.clientWidth ?? window.innerWidth) -
        NAVIGATION_RESIZER_WIDTH -
        MIN_DOCUMENT_PANEL_WIDTH,
    );
  const resizeNavigationPanel = (width: number) => {
    setNavigationPanelWidth(
      Math.max(
        MIN_NAVIGATION_PANEL_WIDTH,
        Math.min(width, getMaximumNavigationPanelWidth()),
      ),
    );
  };
  const uiLayoutRef = useRef<UiLayoutSettings>({
    navigationPanelWidth,
    navigationPanelVisible,
    attachmentPanelHeight,
    attachmentsExpanded,
  });
  uiLayoutRef.current = {
    navigationPanelWidth,
    navigationPanelVisible,
    attachmentPanelHeight,
    attachmentsExpanded,
  };
  const windowBoundsRef = useRef<StoredWindowBounds | null>(null);
  const uiSettingsLoadedRef = useRef(false);
  const windowStateReadyRef = useRef(false);
  const uiSettingsSaveTimeoutRef = useRef<number | null>(null);
  const uiSettingsSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const persistUiSettingsRef = useRef<() => Promise<void>>(
    () => Promise.resolve(),
  );
  const persistUiSettings = () => {
    const save = uiSettingsSaveQueueRef.current.then(async () => {
      await settingsLoadPromiseRef.current;
      const currentWindow = getCurrentWindow();
      const maximized = await currentWindow.isMaximized();
      let bounds = windowBoundsRef.current;
      if (!maximized || !bounds) {
        const [position, size] = await Promise.all([
          currentWindow.outerPosition(),
          currentWindow.innerSize(),
        ]);
        bounds = {
          x: position.x,
          y: position.y,
          width: size.width,
          height: size.height,
          maximized,
        };
        windowBoundsRef.current = bounds;
      }
      const existing = await getSettings();
      await saveSettings({
        ...existing,
        "ui/layout": uiLayoutRef.current,
        "ui/windowBounds": { ...bounds, maximized },
      });
    });
    uiSettingsSaveQueueRef.current = save.catch(() => undefined);
    return save;
  };
  persistUiSettingsRef.current = persistUiSettings;
  const scheduleUiSettingsSave = () => {
    if (!uiSettingsLoadedRef.current || !windowStateReadyRef.current) return;
    if (uiSettingsSaveTimeoutRef.current !== null) {
      window.clearTimeout(uiSettingsSaveTimeoutRef.current);
    }
    uiSettingsSaveTimeoutRef.current = window.setTimeout(() => {
      uiSettingsSaveTimeoutRef.current = null;
      void persistUiSettingsRef.current().catch((error) =>
        setStatusMessage(
          `Could not save window and panel settings: ${
            error instanceof Error ? error.message : String(error)
          }`,
        ),
      );
    }, 400);
  };
  const [recentNotebooks, setRecentNotebooks] = useState<string[]>([]);
  const [ollamaModel, setOllamaModel] = useState("");
  const [ollamaUrl, setOllamaUrl] = useState("http://127.0.0.1:11434");
  const [whisperModel, setWhisperModel] = useState("base");
  const [whisperLanguage, setWhisperLanguage] = useState("auto");
  const [ocrLanguage, setOcrLanguage] = useState("eng");
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [preferencesError, setPreferencesError] = useState("");
  const [preferencesSaving, setPreferencesSaving] = useState(false);

  useEffect(() => {
    if (!clipboardMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !clipboardComboRef.current?.contains(event.target)
      ) {
        setClipboardMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setClipboardMenuOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [clipboardMenuOpen]);
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [whisperLanguages, setWhisperLanguages] = useState<string[]>(["en", "id"]);
  const [tesseractLanguages, setTesseractLanguages] = useState<string[]>([]);
  const [languageDiscoveryMessage, setLanguageDiscoveryMessage] = useState("");
  const [transcript, setTranscript] = useState<TranscriptSegment[] | null>(null);
  const [transcriptTitle, setTranscriptTitle] = useState("");
  const noteHistoryKey =
    notebookPath && activeNoteId ? `${notebookPath}\u0000${activeNoteId}` : null;
  const aiTargetIdentity =
    notebookPath && activeNoteId ? `${notebookPath}\u0000${activeNoteId}` : "";
  const aiTargetIdentityRef = useRef(aiTargetIdentity);
  const aiTargetVersionRef = useRef(0);
  if (aiTargetIdentityRef.current !== aiTargetIdentity) {
    aiTargetIdentityRef.current = aiTargetIdentity;
    aiTargetVersionRef.current += 1;
  }

  noteMetadataRef.current = noteMetadata;
  notebookPathRef.current = notebookPath;
  activeNoteIdRef.current = activeNoteId;
  dropContextRef.current = {
    notebookPath,
    activeNoteId,
    noteTitle,
    noteMarkdown,
    markdownMode,
  };

  const beginAiOperation = (
    label: string,
    targetNotebook: string,
    targetNoteId: string,
    canCancel: boolean,
  ): AiOperation | null => {
    const operationId = crypto.randomUUID();
    if (!aiOperationGateRef.current.start(operationId)) return null;
    const operation: AiOperation = {
      operationId,
      notebookPath: targetNotebook,
      noteId: targetNoteId,
      targetVersion: aiTargetVersionRef.current,
      label,
      progressMessage: label,
      progressStage: null,
      completed: 0,
      total: 0,
      canCancel,
      cancelRequested: false,
    };
    aiOperationRef.current = operation;
    setAiOperation(operation);
    return operation;
  };

  const finishAiOperation = (operationId: string) => {
    if (aiOperationRef.current?.operationId !== operationId) return;
    aiOperationGateRef.current.finish(operationId);
    aiOperationRef.current = null;
    setAiOperation(null);
  };

  const isOperationTargetCurrent = (operation: AiOperation) =>
    operation.targetVersion === aiTargetVersionRef.current &&
    isAiTargetCurrent(operation, {
      notebookPath: notebookPathRef.current ?? "",
      noteId: activeNoteIdRef.current ?? "",
    });

  const requestAiCancellation = async () => {
    const operation = aiOperationRef.current;
    if (!operation?.canCancel || operation.cancelRequested) return;
    const cancelling = {
      ...operation,
      cancelRequested: true,
      progressMessage:
        operation.progressStage === "generating"
          ? "Cancellation requested; waiting for Ollama to finish the current generation..."
          : "Cancellation requested; waiting for the current extraction step...",
    };
    aiOperationRef.current = cancelling;
    setAiOperation(cancelling);
    try {
      const accepted = await cancelAiOperation(operation.operationId);
      if (!accepted && aiOperationRef.current?.operationId === operation.operationId) {
        setAiOperation((current) =>
          current?.operationId === operation.operationId
            ? {
                ...current,
                progressMessage: "The operation is already finishing...",
              }
            : current,
        );
      }
    } catch (error) {
      const message = `Could not cancel the AI operation: ${
        error instanceof Error ? error.message : String(error)
      }`;
      setAttachmentQuestionError(message);
      setStatusMessage(message);
    }
  };

  const openAttachmentQuestion = (scope: AttachmentQuestionScope) => {
    if (aiOperationRef.current || ollamaModelSetupRef.current) return;
    setAttachmentQuestionScope(scope);
    setAttachmentQuestion("");
    setAttachmentAnswer(null);
    setAttachmentQuestionError("");
    setAttachmentQuestionOpen(true);
  };

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<AiProgressEvent>("attachment-ai-progress", (event) => {
      const operation = aiOperationRef.current;
      if (!operation || operation.operationId !== event.payload.operationId) return;
      const updated = {
        ...operation,
        progressMessage: event.payload.message,
        progressStage: event.payload.stage,
        completed: event.payload.completed,
        total: event.payload.total,
      };
      aiOperationRef.current = updated;
      setAiOperation(updated);
    })
      .then((dispose) => {
        if (active) unlisten = dispose;
        else dispose();
      })
      .catch((error) =>
        setStatusMessage(
          `Could not listen for AI progress: ${
            error instanceof Error ? error.message : String(error)
          }`,
        ),
      );
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const operation = aiOperationRef.current;
    if (operation && !isOperationTargetCurrent(operation)) {
      setAttachmentQuestionOpen(false);
      setAttachmentAnswer(null);
      setAttachmentQuestionScope(null);
      if (operation.canCancel) void requestAiCancellation();
    }
  }, [activeNoteId, notebookPath]);

  useEffect(() => {
    if (!noteHistoryKey) {
      historyIdentityRef.current = null;
      return;
    }
    let history = noteHistoryRef.current.get(noteHistoryKey);
    if (historyIdentityRef.current !== noteHistoryKey) {
      if (!history || history.current !== noteMarkdown) {
        history = createEditorHistory(noteMarkdown);
        noteHistoryRef.current.set(noteHistoryKey, history);
      }
      historyIdentityRef.current = noteHistoryKey;
      return;
    }
    if (!history) {
      history = createEditorHistory(noteMarkdown);
      noteHistoryRef.current.set(noteHistoryKey, history);
      return;
    }
    recordEditorChange(history, noteMarkdown, Date.now());
  }, [noteHistoryKey, noteMarkdown]);

  useEffect(() => {
    try {
      tableWidthsRef.current = readTableWidths(noteMetadata);
    } catch (error) {
      setStatusMessage(
        `Could not read table widths: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      tableWidthsRef.current = [];
    }
  }, [activeNoteId, notebookPath, noteMetadata]);

  useEffect(() => {
    settingsLoadPromiseRef.current = getSettings()
      .then((settings): Record<string, unknown> => {
        setRecentNotebooks(getRecentNotebookPaths(settings).slice(0, 10));
        if (isRecord(settings["ui/layout"])) {
          const layout = settings["ui/layout"];
          if (typeof layout.navigationPanelWidth === "number") {
            resizeNavigationPanel(layout.navigationPanelWidth);
          }
          if (typeof layout.navigationPanelVisible === "boolean") {
            setNavigationPanelVisible(layout.navigationPanelVisible);
          }
          if (typeof layout.attachmentPanelHeight === "number") {
            setAttachmentPanelHeight(
              Math.max(
                100,
                Math.min(
                  Math.round(window.innerHeight * 0.6),
                  layout.attachmentPanelHeight,
                ),
              ),
            );
          }
          if (typeof layout.attachmentsExpanded === "boolean") {
            setAttachmentsExpanded(layout.attachmentsExpanded);
          }
        }
        if (typeof settings["ai/ollamaModel"] === "string") {
          const savedModel = settings["ai/ollamaModel"].trim();
          ollamaModelRef.current = savedModel;
          setOllamaModel(savedModel);
        }
        if (typeof settings["ai/ollamaUrl"] === "string") {
          ollamaUrlRef.current = settings["ai/ollamaUrl"];
          setOllamaUrl(settings["ai/ollamaUrl"]);
        }
        if (typeof settings["ai/whisperModel"] === "string") {
          setWhisperModel(settings["ai/whisperModel"]);
        }
        if (typeof settings["ai/whisperLanguage"] === "string") {
          setWhisperLanguage(settings["ai/whisperLanguage"]);
        }
        if (typeof settings["ai/ocrLanguage"] === "string") {
          setOcrLanguage(settings["ai/ocrLanguage"]);
        }
        uiSettingsLoadedRef.current = true;
        return settings;
      })
      .catch((error): Record<string, unknown> => {
        const message =
          error instanceof Error ? error.toString() : String(error);
        settingsLoadErrorRef.current = message;
        setStatusMessage(message);
        uiSettingsLoadedRef.current = true;
        return {};
      });
  }, []);

  useEffect(() => {
    if (!uiSettingsLoadedRef.current || !windowStateReadyRef.current) return;
    if (uiSettingsSaveTimeoutRef.current !== null) {
      window.clearTimeout(uiSettingsSaveTimeoutRef.current);
    }
    uiSettingsSaveTimeoutRef.current = window.setTimeout(() => {
      uiSettingsSaveTimeoutRef.current = null;
      void persistUiSettingsRef.current().catch((error) =>
        setStatusMessage(
          `Could not save panel settings: ${
            error instanceof Error ? error.message : String(error)
          }`,
        ),
      );
    }, 350);
    return () => {
      if (uiSettingsSaveTimeoutRef.current !== null) {
        window.clearTimeout(uiSettingsSaveTimeoutRef.current);
        uiSettingsSaveTimeoutRef.current = null;
      }
    };
  }, [
    navigationPanelWidth,
    navigationPanelVisible,
    attachmentPanelHeight,
    attachmentsExpanded,
  ]);

  useEffect(() => {
    let cancelled = false;
    let unlistenMoved: (() => void) | undefined;
    let unlistenResized: (() => void) | undefined;
    const restoreAndListen = async () => {
      const settings = await settingsLoadPromiseRef.current;
      const currentWindow = getCurrentWindow();
      const savedBounds = readStoredWindowBounds(settings["ui/windowBounds"]);
      if (savedBounds) {
        const monitors = await availableMonitors();
        let { x, y, width, height } = savedBounds;
        const intersectsMonitor = monitors.some((monitor) => {
          const area = monitor.workArea;
          return (
            x < area.position.x + area.size.width &&
            x + width > area.position.x &&
            y < area.position.y + area.size.height &&
            y + height > area.position.y
          );
        });
        if (!intersectsMonitor && monitors.length) {
          const area = monitors[0].workArea;
          width = Math.min(width, area.size.width);
          height = Math.min(height, area.size.height);
          x = Math.round(
            area.position.x + (area.size.width - width) / 2,
          );
          y = Math.round(
            area.position.y + (area.size.height - height) / 2,
          );
        }
        windowBoundsRef.current = { ...savedBounds, x, y, width, height };
        await currentWindow.setSize(new PhysicalSize(width, height));
        await currentWindow.setPosition(new PhysicalPosition(x, y));
        if (savedBounds.maximized) await currentWindow.maximize();
      } else {
        const [position, size, maximized] = await Promise.all([
          currentWindow.outerPosition(),
          currentWindow.innerSize(),
          currentWindow.isMaximized(),
        ]);
        windowBoundsRef.current = {
          x: position.x,
          y: position.y,
          width: size.width,
          height: size.height,
          maximized,
        };
      }
      if (cancelled) return;
      windowStateReadyRef.current = true;
      unlistenMoved = await currentWindow.onMoved(scheduleUiSettingsSave);
      unlistenResized = await currentWindow.onResized(scheduleUiSettingsSave);
      scheduleUiSettingsSave();
      if (cancelled) {
        unlistenMoved();
        unlistenResized();
      }
    };
    void restoreAndListen().catch((error) => {
      windowStateReadyRef.current = true;
      setStatusMessage(
        `Could not restore window position and size: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      scheduleUiSettingsSave();
    });
    return () => {
      cancelled = true;
      unlistenMoved?.();
      unlistenResized?.();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void settingsLoadPromiseRef.current
      .then(async (settings) => {
        if (cancelled) return;
        let startupWarning = settingsLoadErrorRef.current
          ? `Could not load saved notebook settings: ${settingsLoadErrorRef.current}. `
          : "";
        let path: string;
        const lastOpenedPath = getLastOpenedNotebookPath(settings);
        if (lastOpenedPath) {
          try {
            path = await openNotebook(lastOpenedPath);
          } catch (error) {
            const message =
              error instanceof Error ? error.message : String(error);
            startupWarning = `Could not reopen the last notebook (${lastOpenedPath}): ${message}. `;
            path = await initializeDefaultNotebook();
          }
        } else {
          path = await initializeDefaultNotebook();
        }
        if (cancelled) return;
        let loaded = await listNotes(path);
        if (loaded.length === 0) {
          const id = await createNote(path, "", null);
          loaded = await listNotes(path);
          const created = loaded.find((note) => note.id === id);
          if (created) {
            setActiveNoteId(created.id);
            setNoteTitle(created.title);
            setNoteMarkdown(created.markdown);
            setNoteMetadata(created.metadata);
            setAttachments([]);
            focusNewNoteTitle();
          }
        } else {
          const first = loaded[0];
          setActiveNoteId(first.id);
          setNoteTitle(first.title);
          setNoteMarkdown(first.markdown);
          setNoteMetadata(first.metadata);
          setAttachments(await listAttachments(path, first.id));
        }
        setNotebookPath(path);
        setNotes(loaded);
        rememberNotebook(path);
        setStatusMessage(`${startupWarning}Opened notebook: ${path}`);
      })
      .catch((error) =>
        setStatusMessage(error instanceof Error ? error.toString() : String(error)),
      );
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const noteId = pendingTreeFocusRef.current;
    if (!noteId) return;
    pendingTreeFocusRef.current = null;
    const button = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        ".tree-placeholder [data-note-id]",
      ),
    ).find((item) => item.dataset.noteId === noteId);
    button?.focus();
  }, [notes, searchQuery]);

  const refreshNotes = async (path: string) => {
    const loaded = await listNotes(path);
    setNotes(loaded);
  };

  const saveCurrentNote = async () => {
    await attachmentDropQueueRef.current;
    if (notebookPath && activeNoteId) {
      await persistNote(notebookPath, activeNoteId, noteTitle, noteMarkdown);
    }
  };

  const persistNote = async (
    path: string,
    noteId: string,
    title: string,
    markdown: string,
  ): Promise<void> => {
    await metadataSaveQueueRef.current;
    const save = noteSaveQueueRef.current.then(() =>
      updateNote(path, noteId, title, markdown),
    );
    const saved = save.then(() => {
      if (path === notebookPath) {
        setNotes((current) =>
          current.map((note) =>
            note.id === noteId ? { ...note, title, markdown } : note,
          ),
        );
      }
    });
    noteSaveQueueRef.current = saved.catch(() => {});
    await saved;
  };
  persistNoteRef.current = persistNote;

  const queueNoteMetadataUpdate = (
    path: string,
    noteId: string,
    update: (metadata: Record<string, unknown>) => Record<string, unknown>,
  ) => {
    const queued = metadataSaveQueueRef.current.then(async () => {
      const currentNotes = await listNotes(path);
      const note = currentNotes.find((candidate) => candidate.id === noteId);
      if (!note) throw new Error("The note no longer exists.");
      const metadata = update(note.metadata);
      await updateNoteMetadata(path, noteId, metadata);
      if (path === notebookPathRef.current) {
        setNotes((current) =>
          current.map((candidate) =>
            candidate.id === noteId ? { ...candidate, metadata } : candidate,
          ),
        );
        if (noteId === activeNoteIdRef.current) {
          noteMetadataRef.current = metadata;
          setNoteMetadata(metadata);
        }
      }
      return metadata;
    });
    metadataSaveQueueRef.current = queued.then(
      () => undefined,
      () => undefined,
    );
    return queued;
  };

  const renderNoteAttachments = (
    editor: HTMLDivElement,
    path: string,
    noteId: string,
  ) =>
    renderInlineAttachmentPreviews(editor, path, noteId, attachments, {
      metadata: noteMetadataRef.current,
      onDisplayModeChange: (storedName, mode: AttachmentDisplayMode) =>
        queueNoteMetadataUpdate(path, noteId, (metadata) =>
          withAttachmentDisplayMode(metadata, storedName, mode),
        ).then(() => undefined),
      onImageWidthChange: (storedName, width) =>
        queueNoteMetadataUpdate(path, noteId, (metadata) =>
          withAttachmentImageWidth(metadata, storedName, width),
        ).then(() => undefined),
      onGenerateSummary: (attachment) =>
        summarizeSelectedAttachment(attachment),
      onError: setStatusMessage,
    });

  const saveCurrentNoteOnBlur = () => {
    if (!notebookPath || !activeNoteId) return;
    void saveCurrentNote()
      .then(() => setStatusMessage("Note saved"))
      .catch((error) =>
        setStatusMessage(error instanceof Error ? error.toString() : String(error)),
      );
  };

  const runHierarchyAction = async (
    label: string,
    action: (path: string, noteId: string) => Promise<boolean>,
  ) => {
    if (!notebookPath || !activeNoteId) return;
    const path = notebookPath;
    const noteId = activeNoteId;
    try {
      await saveCurrentNote();
      const changed = await action(path, noteId);
      if (!changed) {
        setStatusMessage(`Could not ${label}: note is already at that boundary.`);
        return;
      }
      pendingTreeFocusRef.current = noteId;
      await refreshNotes(path);
    } catch (error) {
      pendingTreeFocusRef.current = null;
      setStatusMessage(
        `Could not ${label}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };

  const runTreeDrop = async (
    noteIds: string[],
    parentId: string | null,
    index: number,
    copy: boolean,
  ) => {
    if (!notebookPath || noteIds.length === 0) return;
    const path = notebookPath;
    let operationCompleted = false;
    try {
      await saveCurrentNote();
      if (copy) {
        const copiedIds = await copyNotesTo(path, noteIds, parentId, index);
        operationCompleted = true;
        pendingTreeFocusRef.current = copiedIds[0] ?? null;
        treeSelectionAnchorRef.current = copiedIds[0] ?? null;
        await refreshNotes(path);
        setSelectedTreeNoteIds(new Set(copiedIds));
        setStatusMessage(
          `Copied ${copiedIds.length} ${copiedIds.length === 1 ? "note" : "notes"}.`,
        );
      } else {
        const changed = await moveNotesTo(path, noteIds, parentId, index);
        if (!changed) {
          setStatusMessage("Selected notes are already at that position.");
          return;
        }
        operationCompleted = true;
        pendingTreeFocusRef.current = activeNoteId;
        await refreshNotes(path);
        setSelectedTreeNoteIds(new Set(noteIds));
        setStatusMessage(
          `Moved ${noteIds.length} ${noteIds.length === 1 ? "note" : "notes"}.`,
        );
      }
    } catch (error) {
      pendingTreeFocusRef.current = null;
      setTreeDropIndicator(null);
      const message = error instanceof Error ? error.message : String(error);
      setStatusMessage(
        operationCompleted
          ? `Notes were ${copy ? "copied" : "moved"}, but the tree could not be refreshed: ${message}`
          : `Could not ${copy ? "copy" : "move"} notes: ${message}`,
      );
    }
  };

  const rememberNotebook = (path: string) => {
    setRecentNotebooks((current) => {
      const next = [path, ...current.filter((item) => item !== path)].slice(0, 10);
      void getSettings()
        .then((existing) =>
          saveSettings({
            ...existing,
            recentNotebooks: next,
          }),
        )
        .catch((error) =>
          setStatusMessage(error instanceof Error ? error.toString() : String(error)),
        );
      return next;
    });
  };

  const saveAndCleanCurrentNotebook = async () => {
    if (!notebookPath) return;
    await attachmentDropQueueRef.current;
    if (activeNoteId) {
      await persistNote(notebookPath, activeNoteId, noteTitle, noteMarkdown);
    }
    const removed = await cleanupAttachments(notebookPath);
    if (removed > 0) {
      setStatusMessage(`Removed ${removed} unused attachment(s).`);
    }
  };
  const saveAndCleanCurrentNotebookRef = useRef(saveAndCleanCurrentNotebook);
  saveAndCleanCurrentNotebookRef.current = saveAndCleanCurrentNotebook;

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void getCurrentWindow()
      .onCloseRequested(async (event) => {
        event.preventDefault();
        if (closeCleanupInProgressRef.current) return;
        closeCleanupInProgressRef.current = true;
        try {
          await saveAndCleanCurrentNotebookRef.current();
          if (uiSettingsSaveTimeoutRef.current !== null) {
            window.clearTimeout(uiSettingsSaveTimeoutRef.current);
            uiSettingsSaveTimeoutRef.current = null;
          }
          await persistUiSettingsRef.current();
          await getCurrentWindow().destroy();
        } catch (error) {
          setStatusMessage(
            `Could not save or clean the current notebook: ${
              error instanceof Error ? error.message : String(error)
            }. The window remains open.`,
          );
          closeCleanupInProgressRef.current = false;
        }
      })
      .then((dispose) => {
        unlisten = dispose;
      })
      .catch((error) =>
        setStatusMessage(error instanceof Error ? error.toString() : String(error)),
      );
    return () => unlisten?.();
  }, []);

  const switchNotebook = async (path: string) => {
    await saveAndCleanCurrentNotebook();
    const result = await openNotebook(path);
    const loaded = await listNotes(result);
    setNotebookPath(result);
    setNotes(loaded);
    setSelectedTreeNoteIds(new Set());
    treeSelectionAnchorRef.current = null;
    if (loaded.length) {
      const first = loaded[0];
      setActiveNoteId(first.id);
      setNoteTitle(first.title);
      setNoteMarkdown(first.markdown);
      setNoteMetadata(first.metadata);
      setAttachments(await listAttachments(result, first.id));
    } else {
      setActiveNoteId(null);
      setNoteTitle("");
      setNoteMarkdown("");
      setNoteMetadata({});
      setAttachments([]);
    }
    rememberNotebook(result);
  };

  const handleNotebookAction = async (label: string) => {
    try {
      if (label === "New notebook") {
        const parent = await open({ directory: true, multiple: false });
        if (typeof parent !== "string") return;
        const name = window.prompt("Notebook name", "My Notebook")?.trim();
        if (!name) return;
        await saveAndCleanCurrentNotebook();
        const separator = parent.includes("\\") ? "\\" : "/";
        const path = `${parent}${separator}${name}`;
        const result = await createNotebook(path);
        let loaded = await listNotes(result);
        if (loaded.length === 0) {
          const id = await createNote(result, "", null);
          loaded = await listNotes(result);
          const created = loaded.find((note) => note.id === id);
          if (created) {
            setActiveNoteId(created.id);
            setNoteTitle(created.title);
            setNoteMarkdown(created.markdown);
            setNoteMetadata(created.metadata);
            focusNewNoteTitle();
          }
        }
        setNotebookPath(result);
        setNotes(loaded);
        setSelectedTreeNoteIds(new Set());
        treeSelectionAnchorRef.current = null;
        rememberNotebook(result);
        setStatusMessage(`Opened notebook: ${result}`);
      }
      if (label === "Open notebook") {
        const selected = await open({ directory: true, multiple: false });
        if (typeof selected !== "string") return;
        await switchNotebook(selected);
        setStatusMessage(`Opened notebook: ${selected}`);
      }
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.toString() : String(error));
    }
  };

  const handleExport = async () => {
    if (!notebookPath) {
      setStatusMessage("Create or open a notebook before exporting.");
      return;
    }
    const archive = await save({
      defaultPath: "XreePad Notebook.xreepad.zip",
      filters: [{ name: "XreePad notebook", extensions: ["xreepad.zip", "zip"] }],
    });
    if (typeof archive !== "string") return;
    try {
      await exportNotebook(notebookPath, archive);
      setStatusMessage(`Exported notebook to ${archive}`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.toString() : String(error));
    }
  };

  const handleRestore = async () => {
    const archive = await open({
      filters: [{ name: "XreePad archive", extensions: ["zip", "xreepad"] }],
      multiple: false,
    });
    if (typeof archive !== "string") return;
    const destination = await open({ directory: true, multiple: false });
    if (typeof destination !== "string") return;
    try {
      const replaceApproved = await confirm(
        "Replace this folder with the archived notebook?",
        { title: "Restore notebook", kind: "warning" },
      );
      const backup = await restoreNotebook(archive, destination, replaceApproved);
      await switchNotebook(destination);
      setStatusMessage(
        backup
          ? `Restored notebook. Existing data moved to ${backup}`
          : `Restored notebook: ${destination}`,
      );
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.toString() : String(error));
    }
  };

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (event.ctrlKey && !event.altKey && !event.metaKey && event.key === "0") {
        event.preventDefault();
        setEditorZoom(resetEditorZoom());
        return;
      }
      const treeNoteTarget =
        event.target instanceof Element
          ? event.target.closest(".tree-placeholder [data-note-id]")
          : null;
      if (treeNoteTarget) {
        if (
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey &&
          !event.metaKey &&
          (event.key === "ArrowUp" || event.key === "ArrowDown")
        ) {
          event.preventDefault();
          const buttons = Array.from(
            document.querySelectorAll<HTMLButtonElement>(
              ".tree-placeholder [data-note-id]",
            ),
          );
          const focusedId = treeNoteTarget.getAttribute("data-note-id");
          const currentIndex = buttons.findIndex(
            (button) => button.dataset.noteId === focusedId,
          );
          const nextButton = buttons[currentIndex + (event.key === "ArrowUp" ? -1 : 1)];
          const nextNote = notes.find(
            (note) => note.id === nextButton?.dataset.noteId,
          );
          if (nextButton && nextNote) {
            void selectNote(nextNote).then((selected) => {
              if (selected) nextButton.focus();
            });
          }
          return;
        }
        if (
          event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey &&
          !event.metaKey
        ) {
          const hierarchyKeys: Record<string, () => void> = {
            ArrowUp: () => void runHierarchyAction(
              "move note up",
              (path, id) => moveNote(path, id, -1),
            ),
            ArrowDown: () => void runHierarchyAction(
              "move note down",
              (path, id) => moveNote(path, id, 1),
            ),
            ArrowLeft: () => void runHierarchyAction(
              "outdent note",
              outdentNote,
            ),
            ArrowRight: () => void runHierarchyAction(
              "indent note",
              indentNote,
            ),
          };
          const action = hierarchyKeys[event.key];
          if (action) {
            event.preventDefault();
            action();
            return;
          }
        }
        if (
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey &&
          !event.metaKey &&
          event.key === "Insert"
        ) {
          event.preventDefault();
          void createRootOrChild(true);
          return;
        }
        if (
          event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey &&
          !event.metaKey &&
          event.key === "Enter"
        ) {
          event.preventDefault();
          void createSibling(-1);
          return;
        }
        if (
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey &&
          !event.metaKey &&
          event.key === "Enter"
        ) {
          event.preventDefault();
          void createSibling(1);
          return;
        }
      }
      if (event.ctrlKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (notebookPath && activeNoteId) {
          void persistNote(notebookPath, activeNoteId, noteTitle, noteMarkdown)
            .then(() => setStatusMessage("Note saved"))
            .catch((error) =>
              setStatusMessage(error instanceof Error ? error.toString() : String(error)),
            );
        }
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === "z") {
        const focused = document.activeElement;
        const editorFocused =
          focused === sourceEditorRef.current ||
          focused === visualEditorRef.current ||
          (focused instanceof Node && visualEditorRef.current?.contains(focused));
        if (!editorFocused) return;
        event.preventDefault();
        moveEditorHistory(-1);
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === "y") {
        const focused = document.activeElement;
        const editorFocused =
          focused === sourceEditorRef.current ||
          focused === visualEditorRef.current ||
          (focused instanceof Node && visualEditorRef.current?.contains(focused));
        if (!editorFocused) return;
        event.preventDefault();
        moveEditorHistory(1);
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === "b") {
        event.preventDefault();
        applyEditorCommand("bold");
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === "i") {
        event.preventDefault();
        applyEditorCommand("italic");
        return;
      }
      if (event.key === "Escape" && document.activeElement === searchRef.current) {
        setSearchQuery("");
        searchRef.current?.blur();
        return;
      }
      if (event.key === "ArrowDown" && document.activeElement === searchRef.current && searchResults.length) {
        const result = document.querySelector<HTMLButtonElement>(".search-result");
        result?.focus();
        return;
      }
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "a") {
        event.preventDefault();
        void handleAttach();
        return;
      }
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "v") {
        event.preventDefault();
        void createNoteFromClipboard();
        return;
      }
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        void createRootOrChild(true);
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        void createRootOrChild(false);
        return;
      }
      if (event.ctrlKey && event.key === "Delete") {
        event.preventDefault();
        void deleteActiveNote();
        return;
      }
      if (event.key === "F2" && activeNoteId) {
        event.preventDefault();
        titleRef.current?.focus();
        titleRef.current?.select();
      }
      if (event.ctrlKey && event.key === "Tab") {
        event.preventDefault();
        const focusedElement = document.activeElement;
        const treeFocused =
          focusedElement instanceof Element &&
          focusedElement.closest(".tree-placeholder [data-note-id]") !== null;
        const noteFocused =
          focusedElement === titleRef.current ||
          focusedElement === sourceEditorRef.current ||
          focusedElement === visualEditorRef.current ||
          (focusedElement instanceof Node &&
            visualEditorRef.current?.contains(focusedElement));
        if (treeFocused) {
          (markdownMode ? sourceEditorRef.current : visualEditorRef.current)?.focus();
        } else if (noteFocused) {
          const noteId = activeNoteId ?? notes[0]?.id;
          if (!noteId) {
            searchRef.current?.focus();
            return;
          }
          if (searchQuery) {
            pendingTreeFocusRef.current = noteId;
            setSearchQuery("");
          } else {
            Array.from(
              document.querySelectorAll<HTMLButtonElement>(
                ".tree-placeholder [data-note-id]",
              ),
            )
              .find((button) => button.dataset.noteId === noteId)
              ?.focus();
          }
        } else if (focusedElement === searchRef.current) {
          (markdownMode ? sourceEditorRef.current : visualEditorRef.current)?.focus();
        } else {
          (markdownMode ? sourceEditorRef.current : visualEditorRef.current)?.focus();
        }
      }
    };

    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [notebookPath, activeNoteId, noteTitle, noteMarkdown]);

  useEffect(() => {
    if (!notebookPath) {
      setSearchResults([]);
      return;
    }
    if (!searchQuery.trim()) {
      setSearchResults([]);
      return;
    }
    let cancelled = false;
    const timeout = window.setTimeout(() => {
      searchNotes(notebookPath, searchQuery)
        .then((results) => {
          if (cancelled) return;
          const currentNote = notes.find((note) => note.id === activeNoteId);
          setSearchResults(
            includeUnsavedCurrentNote(
              results,
              currentNote,
              noteTitle,
              noteMarkdown,
              searchQuery,
            ),
          );
        })
        .catch((error) =>
          cancelled
            ? undefined
            : setStatusMessage(error instanceof Error ? error.toString() : String(error)),
        );
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [notebookPath, searchQuery, activeNoteId, noteTitle, noteMarkdown, notes]);

  useEffect(() => {
    if (!notebookPath || !activeNoteId) return;
    const timeout = window.setTimeout(() => {
      persistNote(notebookPath, activeNoteId, noteTitle, noteMarkdown)
        .then(() => setStatusMessage("Note saved"))
        .catch((error) =>
          setStatusMessage(error instanceof Error ? error.toString() : String(error)),
        );
    }, 500);
    return () => window.clearTimeout(timeout);
  }, [notebookPath, activeNoteId, noteTitle, noteMarkdown]);

  useEffect(() => {
    const editor = visualEditorRef.current;
    if (!editor) return;
    editor.innerHTML = activeNoteId
      ? markdownToVisualHtml(noteMarkdown)
      : '<p class="editor-placeholder">Create or open a notebook to begin.</p>';
    const pendingSelection = pendingSourceToVisualSelectionRef.current;
    if (!activeNoteId || pendingSelection?.noteId !== activeNoteId) return;
    pendingSourceToVisualSelectionRef.current = null;
    const start = markdownSourceOffsetToTextOffset(
      noteMarkdown,
      pendingSelection.start,
    );
    const end = markdownSourceOffsetToTextOffset(
      noteMarkdown,
      pendingSelection.end,
    );
    requestAnimationFrame(() => {
      if (visualEditorRef.current !== editor) return;
      savedEditorRangeRef.current = setVisualTextSelection(editor, start, end);
    });
  }, [activeNoteId, markdownMode]);

  const copyCodeBlock = async (event: ReactMouseEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>(
      '[data-code-copy-button="true"]',
    );
    if (!button || !event.currentTarget.contains(button)) return;
    event.preventDefault();
    event.stopPropagation();

    const code = button.parentElement?.querySelector("pre code");
    if (!code) {
      setStatusMessage("Could not find code to copy.");
      return;
    }

    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard access is not available in this environment.");
      }
      await navigator.clipboard.writeText(code.textContent ?? "");
      setStatusMessage("Code copied to clipboard.");
    } catch (error) {
      setStatusMessage(
        `Could not copy code to the clipboard: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  };

  useEffect(() => {
    const editor = visualEditorRef.current;
    if (!editor || !activeNoteId || markdownMode || !notebookPath) return;
    const cleanup = renderNoteAttachments(editor, notebookPath, activeNoteId);
    inlineAttachmentCleanupRef.current = cleanup;
    return () => {
      cleanup();
      if (inlineAttachmentCleanupRef.current === cleanup) {
        inlineAttachmentCleanupRef.current = null;
      }
    };
  }, [activeNoteId, markdownMode, notebookPath, attachments]);

  useEffect(() => {
    const pending = pendingVisualAttachmentCaretRef.current;
    if (!pending) return;
    if (
      pending.notebookPath !== notebookPath ||
      pending.noteId !== activeNoteId ||
      markdownMode
    ) {
      pendingVisualAttachmentCaretRef.current = null;
      return;
    }

    const editor = visualEditorRef.current;
    if (!editor) return;
    const attachment = Array.from(
      editor.querySelectorAll<HTMLElement>("[data-stored-name]"),
    ).find((element) => element.dataset.storedName === pending.storedName);
    if (!attachment) return;

    const caretSlot = attachment.classList.contains("inline-attachment-widget")
      ? attachment.nextElementSibling
      : null;
    const range = document.createRange();
    if (caretSlot?.classList.contains("attachment-caret-slot")) {
      range.selectNodeContents(caretSlot);
      range.collapse(false);
    } else {
      range.setStartAfter(attachment);
      range.collapse(true);
    }
    editor.focus();
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    savedEditorRangeRef.current = range.cloneRange();
    pendingVisualAttachmentCaretRef.current = null;
  }, [activeNoteId, attachments, markdownMode, notebookPath]);

  useEffect(() => {
    const editor = visualEditorRef.current;
    if (!activeNoteId || markdownMode || !editor) return;
    try {
      tableWidthsRef.current = readTableWidths(noteMetadata);
      applySavedTableWidths(editor);
    } catch (error) {
      setStatusMessage(
        `Could not apply table widths: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }, [activeNoteId, markdownMode, noteMetadata]);

  const captureVisualSelection = () => {
    const editor = visualEditorRef.current;
    const selection = document.getSelection();
    savedEditorRangeRef.current =
      selection?.rangeCount &&
      editor?.contains(selection.anchorNode)
        ? selection.getRangeAt(0).cloneRange()
        : null;
  };

  const restoreVisualSelection = (editor: HTMLDivElement) => {
    const range = savedEditorRangeRef.current;
    if (!range || !editor.contains(range.startContainer)) return false;
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return true;
  };

  const replaceSourceRange = (
    start: number,
    end: number,
    replacement: string,
    selectionStart: number,
    selectionEnd = selectionStart,
  ) => {
    const source = sourceEditorRef.current;
    if (!source) return;
    const next = `${noteMarkdown.slice(0, start)}${replacement}${noteMarkdown.slice(end)}`;
    setNoteMarkdown(next);
    requestAnimationFrame(() => {
      source.focus();
      source.setSelectionRange(selectionStart, selectionEnd);
    });
  };

  const replaceSourceSelection = (before: string, after: string) => {
    const source = sourceEditorRef.current;
    if (!source) return;
    const start = source.selectionStart;
    const end = source.selectionEnd;
    const selected = noteMarkdown.slice(start, end);
    const innerStart = start + before.length;
    replaceSourceRange(
      start,
      end,
      `${before}${selected}${after}`,
      innerStart,
      selected ? innerStart + selected.length : innerStart,
    );
  };

  const prefixSourceLines = (prefix: string) => {
    const source = sourceEditorRef.current;
    if (!source) return;
    const start = source.selectionStart;
    const end = source.selectionEnd;
    const lineStart = noteMarkdown.lastIndexOf("\n", start - 1) + 1;
    const nextBreak = noteMarkdown.indexOf("\n", end);
    const lineEnd = nextBreak < 0 ? noteMarkdown.length : nextBreak;
    const lines = noteMarkdown.slice(lineStart, lineEnd).split("\n");
    const updated = lines.map((line) => `${prefix}${line}`).join("\n");
    const offsetBefore = start - lineStart;
    const selectedLength = end - start;
    const nextStart = lineStart + offsetBefore + prefix.length;
    const nextEnd = nextStart + selectedLength + prefix.length * Math.max(0, lines.length - 1);
    replaceSourceRange(lineStart, lineEnd, updated, nextStart, nextEnd);
  };

  const applySourceCommand = (command: string) => {
    const wrappers: Record<string, [string, string]> = {
      bold: ["**", "**"],
      italic: ["*", "*"],
      strikeThrough: ["~~", "~~"],
    };
    const wrapper = wrappers[command];
    if (wrapper) {
      replaceSourceSelection(...wrapper);
    } else if (command === "insertUnorderedList") {
      prefixSourceLines("- ");
    } else if (command === "insertOrderedList") {
      prefixSourceLines("1. ");
    } else if (command === "insertHorizontalRule") {
      const source = sourceEditorRef.current;
      if (!source) return;
      const start = source.selectionStart;
      const end = source.selectionEnd;
      const before = noteMarkdown.slice(0, start);
      const after = noteMarkdown.slice(end);
      const prefix = before && !before.endsWith("\n\n")
        ? before.endsWith("\n") ? "\n" : "\n\n"
        : "";
      const suffix = after && !after.startsWith("\n\n")
        ? after.startsWith("\n") ? "\n" : "\n\n"
        : "";
      const inserted = `${prefix}---${suffix}`;
      replaceSourceRange(start, end, inserted, start + inserted.length);
    }
  };

  const applyEditorCommand = (command: string, value?: string) => {
    if (markdownMode) {
      applySourceCommand(command);
      return;
    }
    const editor = visualEditorRef.current;
    if (!editor) return;
    editor.focus();
    restoreVisualSelection(editor);
    document.execCommand(command, false, value);
    setNoteMarkdown(markdownWithInlineAttachmentLinks(editor.innerHTML));
    captureVisualSelection();
  };

  const applyEditorBlock = (block: string) => {
    if (markdownMode) {
      if (block === "h1" || block === "h2" || block === "blockquote") {
        const source = sourceEditorRef.current;
        if (!source) return;
        const result = toggleMarkdownBlockFormat(
          noteMarkdown,
          source.selectionStart,
          source.selectionEnd,
          block,
        );
        setNoteMarkdown(result.markdown);
        requestAnimationFrame(() => {
          source.focus();
          source.setSelectionRange(result.selectionStart, result.selectionEnd);
        });
      } else if (block === "pre") {
        const source = sourceEditorRef.current;
        if (!source) return;
        const result = toggleFencedCodeBlock(
          noteMarkdown,
          source.selectionStart,
          source.selectionEnd,
        );
        setNoteMarkdown(result.markdown);
        requestAnimationFrame(() => {
          source.focus();
          source.setSelectionRange(result.selectionStart, result.selectionEnd);
        });
      }
      return;
    }
    if (block !== "pre") {
      const editor = visualEditorRef.current;
      if (!editor) return;
      const currentSelection = document.getSelection();
      const currentRange =
        currentSelection?.rangeCount &&
        editor.contains(currentSelection.anchorNode) &&
        editor.contains(currentSelection.focusNode)
          ? currentSelection.getRangeAt(0).cloneRange()
          : null;
      const savedRange = savedEditorRangeRef.current;
      const rangeToRestore =
        currentRange ??
        (savedRange &&
        editor.contains(savedRange.startContainer) &&
        editor.contains(savedRange.endContainer)
          ? savedRange.cloneRange()
          : null);
      if (!rangeToRestore) {
        savedEditorRangeRef.current = null;
        setStatusMessage("Place the cursor or select text in the note first.");
        return;
      }

      editor.focus();
      currentSelection?.removeAllRanges();
      currentSelection?.addRange(rangeToRestore);
      const selection = document.getSelection();
      const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
      const targetTag =
        block === "h1" ? "H1" : block === "h2" ? "H2" : "BLOCKQUOTE";
      const getFormattedBlock = (node: Node | null) => {
        const element =
          node instanceof Element ? node : node?.parentElement ?? null;
        const formattedBlock = element?.closest("h1, h2, blockquote") ?? null;
        return formattedBlock && editor.contains(formattedBlock)
          ? formattedBlock
          : null;
      };
      const startBlock = range
        ? getFormattedBlock(range.startContainer)
        : null;
      const endBlock = range ? getFormattedBlock(range.endContainer) : null;

      if (
        startBlock &&
        startBlock === endBlock &&
        startBlock.tagName === targetTag &&
        range
      ) {
        const startOffset = visualTextOffset(
          editor,
          range.startContainer,
          range.startOffset,
        );
        const endOffset = visualTextOffset(
          editor,
          range.endContainer,
          range.endOffset,
        );
        const children = Array.from(startBlock.childNodes);
        if (block === "blockquote") {
          const containsBlockChild = children.some(
            (child) =>
              child.nodeType === Node.ELEMENT_NODE &&
              /^(P|DIV|H[1-6]|BLOCKQUOTE|UL|OL|PRE|TABLE|HR)$/.test(
                (child as Element).tagName,
              ),
          );
          if (containsBlockChild) {
            startBlock.replaceWith(...children);
          } else {
            const paragraph = document.createElement("p");
            paragraph.append(...children);
            startBlock.replaceWith(paragraph);
          }
        } else {
          const paragraph = document.createElement("p");
          paragraph.append(...children);
          startBlock.replaceWith(paragraph);
        }
        const restoredRange = setVisualTextSelection(
          editor,
          startOffset,
          endOffset,
        );
        savedEditorRangeRef.current = restoredRange.cloneRange();
      } else {
        document.execCommand("formatBlock", false, block);
        captureVisualSelection();
      }
      setNoteMarkdown(markdownWithInlineAttachmentLinks(editor.innerHTML));
      return;
    }

    const editor = visualEditorRef.current;
    if (!editor) return;
    const currentSelection = document.getSelection();
    const currentRange =
      currentSelection?.rangeCount &&
      editor.contains(currentSelection.anchorNode) &&
      editor.contains(currentSelection.focusNode)
        ? currentSelection.getRangeAt(0).cloneRange()
        : null;
    const savedRange = savedEditorRangeRef.current;
    const rangeToRestore =
      currentRange ??
      (savedRange &&
      editor.contains(savedRange.startContainer) &&
      editor.contains(savedRange.endContainer)
        ? savedRange.cloneRange()
        : null);
    if (!rangeToRestore) {
      savedEditorRangeRef.current = null;
      setStatusMessage("Place the cursor or select text in the note first.");
      return;
    }

    editor.focus();
    currentSelection?.removeAllRanges();
    currentSelection?.addRange(rangeToRestore);
    savedEditorRangeRef.current = rangeToRestore.cloneRange();
    const selection = document.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    const getSelectedPre = (node: Node | null) => {
      const element =
        node instanceof Element ? node : node?.parentElement ?? null;
      return element?.closest("pre") ?? null;
    };
    const startPre = range ? getSelectedPre(range.startContainer) : null;
    const endPre = range ? getSelectedPre(range.endContainer) : null;

    if (startPre && startPre === endPre) {
      const wrapper = startPre.closest(".code-block") ?? startPre;
      const content = visualCodeBlockText(startPre).replace(/\n$/, "");
      const paragraph = document.createElement("p");
      content.split("\n").forEach((line, index) => {
        if (index > 0) paragraph.append(document.createElement("br"));
        if (line) paragraph.append(document.createTextNode(line));
      });
      wrapper.replaceWith(paragraph);
      const caret = document.createRange();
      caret.selectNodeContents(paragraph);
      caret.collapse(false);
      selection?.removeAllRanges();
      selection?.addRange(caret);
      savedEditorRangeRef.current = caret.cloneRange();
    } else {
      document.execCommand("formatBlock", false, "pre");
      decorateVisualCodeBlocks(editor);
    }

    setNoteMarkdown(markdownWithInlineAttachmentLinks(editor.innerHTML));
    captureVisualSelection();
  };

  const toggleMarkdownMode = () => {
    if (markdownMode && activeNoteId && sourceEditorRef.current) {
      pendingSourceToVisualSelectionRef.current = {
        noteId: activeNoteId,
        start: sourceEditorRef.current.selectionStart,
        end: sourceEditorRef.current.selectionEnd,
      };
    } else {
      pendingSourceToVisualSelectionRef.current = null;
    }
    setMarkdownMode((current) => !current);
  };

  const moveEditorHistory = (direction: -1 | 1) => {
    if (!noteHistoryKey) return;
    const history = noteHistoryRef.current.get(noteHistoryKey);
    if (!history) return;
    const next = stepEditorHistory(history, direction, Date.now());
    if (next === null) return;
    setNoteMarkdown(next);
    if (!markdownMode && visualEditorRef.current) {
      const editor = visualEditorRef.current;
      editor.innerHTML = markdownToVisualHtml(next);
      inlineAttachmentCleanupRef.current?.();
      if (notebookPath && activeNoteId) {
        inlineAttachmentCleanupRef.current = renderNoteAttachments(
          editor,
          notebookPath,
          activeNoteId,
        );
      }
    }
  };

  const insertLink = () => {
    if (markdownMode && sourceEditorRef.current) {
      savedSourceSelectionRef.current = {
        start: sourceEditorRef.current.selectionStart,
        end: sourceEditorRef.current.selectionEnd,
      };
    } else {
      captureVisualSelection();
    }
    const url = window.prompt("Link URL");
    if (!url?.trim()) return;
    const target = url.trim();
    if (markdownMode) {
      const source = sourceEditorRef.current;
      const saved = savedSourceSelectionRef.current;
      if (!source || !saved) return;
      const label = noteMarkdown.slice(saved.start, saved.end) || "link";
      const markdown = `[${label}](${target})`;
      const labelStart = saved.start + 1;
      replaceSourceRange(
        saved.start,
        saved.end,
        markdown,
        labelStart,
        labelStart + label.length,
      );
      savedSourceSelectionRef.current = null;
      return;
    }
    const editor = visualEditorRef.current;
    if (!editor) return;
    editor.focus();
    restoreVisualSelection(editor);
    document.execCommand("createLink", false, target);
    setNoteMarkdown(markdownWithInlineAttachmentLinks(editor.innerHTML));
    captureVisualSelection();
  };

  const currentVisualTableCell = () => {
    const selection = document.getSelection();
    const anchor = selection?.anchorNode;
    if (!anchor) return null;
    const element =
      anchor.nodeType === Node.ELEMENT_NODE
        ? (anchor as Element)
        : anchor.parentElement;
    const cell = element?.closest("td, th");
    return cell && visualEditorRef.current?.contains(cell)
      ? (cell as HTMLTableCellElement)
      : null;
  };

  const focusTableCell = (cell: HTMLTableCellElement, atEnd: boolean) => {
    const editor = visualEditorRef.current;
    if (!editor) return;
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(cell);
    range.collapse(!atEnd);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    captureVisualSelection();
  };

  const applyTableColumnWidths = (
    table: HTMLTableElement,
    widths: number[],
  ) => {
    let colgroup = Array.from(table.children).find(
      (child) => child.tagName === "COLGROUP",
    );
    if (!colgroup) {
      colgroup = document.createElement("colgroup");
      table.insertBefore(colgroup, table.firstChild);
    }
    while (colgroup.children.length < widths.length) {
      colgroup.appendChild(document.createElement("col"));
    }
    while (colgroup.children.length > widths.length) {
      colgroup.lastElementChild?.remove();
    }
    widths.forEach((width, index) => {
      const col = colgroup?.children[index] as HTMLTableColElement | undefined;
      if (col) col.style.width = `${width}px`;
    });
    table.classList.add("resized-table");
    table.style.width = `${widths.reduce((sum, width) => sum + width, 0)}px`;
  };

  const applySavedTableWidths = (editor: HTMLDivElement) => {
    Array.from(editor.querySelectorAll("table")).forEach((table, index) => {
      const widths = tableWidthsRef.current[index];
      if (!widths || widths.length !== table.rows[0]?.cells.length) return;
      applyTableColumnWidths(table, widths);
    });
  };

  const getTableColumnWidths = (table: HTMLTableElement) => {
    const cols = Array.from(table.querySelectorAll(":scope > colgroup > col"));
    if (cols.length) {
      const widths = cols.map((col) =>
        Number.parseFloat((col as HTMLTableColElement).style.width),
      );
      if (widths.every((width) => Number.isFinite(width) && width >= 48)) {
        return widths;
      }
    }
    const cells = table.rows.length ? Array.from(table.rows[0].cells) : [];
    return cells.map((cell) =>
      Math.max(48, Math.min(1200, Math.round(cell.getBoundingClientRect().width))),
    );
  };

  const saveTableWidths = async (table: HTMLTableElement, widths: number[]) => {
    if (!notebookPath || !activeNoteId) return;
    const editor = visualEditorRef.current;
    const index = editor
      ? Array.from(editor.querySelectorAll("table")).indexOf(table)
      : -1;
    if (index < 0) return;
    while (tableWidthsRef.current.length <= index) {
      tableWidthsRef.current.push(null);
    }
    tableWidthsRef.current[index] = widths;
    const path = notebookPath;
    const noteId = activeNoteId;
    const snapshot = tableWidthsRef.current.map((value) =>
      value ? [...value] : null,
    );
    try {
      await queueNoteMetadataUpdate(path, noteId, (metadata) =>
        withTableWidths(metadata, snapshot),
      );
      if (path === notebookPath && noteId === activeNoteId) {
        setStatusMessage("Table widths saved");
      }
    } catch (error) {
      setStatusMessage(
        `Could not save table widths: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  };

  const findTableResizeTarget = (event: ReactPointerEvent<HTMLDivElement>) => {
    const editor = visualEditorRef.current;
    if (!(event.target instanceof Element) || !editor) return null;
    const cell = event.target.closest("th, td") as HTMLTableCellElement | null;
    if (!cell || !editor.contains(cell)) return null;
    const rect = cell.getBoundingClientRect();
    const edgeDistance = 6;
    if (Math.abs(event.clientX - rect.right) <= edgeDistance) {
      return { table: cell.closest("table") as HTMLTableElement, columnIndex: cell.cellIndex };
    }
    if (
      cell.cellIndex > 0 &&
      Math.abs(event.clientX - rect.left) <= edgeDistance
    ) {
      return {
        table: cell.closest("table") as HTMLTableElement,
        columnIndex: cell.cellIndex - 1,
      };
    }
    return null;
  };

  const handleVisualPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = findTableResizeTarget(event);
    if (!target) return;
    const widths = getTableColumnWidths(target.table);
    event.preventDefault();
    tableResizeRef.current = {
      pointerId: event.pointerId,
      table: target.table,
      columnIndex: target.columnIndex,
      startX: event.clientX,
      startWidth: widths[target.columnIndex],
      widths,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleVisualPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const resize = tableResizeRef.current;
    if (resize) {
      if (resize.pointerId !== event.pointerId) return;
      const widths = [...resize.widths];
      widths[resize.columnIndex] = Math.max(
        48,
        Math.min(
          1200,
          Math.round(resize.startWidth + event.clientX - resize.startX),
        ),
      );
      applyTableColumnWidths(resize.table, widths);
      return;
    }
    event.currentTarget.style.cursor = findTableResizeTarget(event)
      ? "col-resize"
      : "";
  };

  const handleVisualPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const resize = tableResizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) return;
    tableResizeRef.current = null;
    event.currentTarget.style.cursor = "";
    void saveTableWidths(resize.table, getTableColumnWidths(resize.table));
  };

  const handleVisualTab = (shift: boolean) => {
    const editor = visualEditorRef.current;
    const selection = document.getSelection();
    if (!editor || !selection?.rangeCount) return;
    const cell = currentVisualTableCell();
    if (cell) {
      const table = cell.closest("table");
      if (!table) return;
      const cells = Array.from(table.querySelectorAll("th, td"));
      const nextIndex = cells.indexOf(cell) + (shift ? -1 : 1);
      if (nextIndex >= 0 && nextIndex < cells.length) {
        focusTableCell(cells[nextIndex] as HTMLTableCellElement, false);
      } else if (!shift) {
        const body = table.tBodies[0] ?? table.createTBody();
        const row = body.insertRow();
        const columnCount = table.rows[0]?.cells.length ?? 0;
        for (let index = 0; index < columnCount; index += 1) {
          row.insertCell().innerHTML = "<br>";
        }
        focusTableCell(row.cells[0], false);
        setNoteMarkdown(markdownWithInlineAttachmentLinks(editor.innerHTML));
      }
      return;
    }
    if (!shift) {
      document.execCommand("insertText", false, "\t");
    } else {
      const range = selection.getRangeAt(0);
      if (!range.collapsed) return;
      const container = range.startContainer;
      if (container.nodeType === Node.TEXT_NODE && range.startOffset > 0) {
        const text = container as Text;
        if (text.data[range.startOffset - 1] === "\t") {
          text.deleteData(range.startOffset - 1, 1);
          range.setStart(text, range.startOffset - 1);
          range.collapse(true);
          selection.removeAllRanges();
          selection.addRange(range);
        }
      } else if (
        container.nodeType === Node.ELEMENT_NODE &&
        range.startOffset > 0
      ) {
        const previous = container.childNodes[range.startOffset - 1];
        if (
          previous?.nodeType === Node.TEXT_NODE &&
          (previous as Text).data.endsWith("\t")
        ) {
          const text = previous as Text;
          text.deleteData(text.length - 1, 1);
          range.setStart(container, range.startOffset - 1);
          range.collapse(true);
          selection.removeAllRanges();
          selection.addRange(range);
        }
      }
    }
    setNoteMarkdown(markdownWithInlineAttachmentLinks(editor.innerHTML));
    captureVisualSelection();
  };

  const handleVisualEditorKeyDown = (
    event: ReactKeyboardEvent<HTMLDivElement>,
  ) => {
    if (event.key === "Tab" && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      handleVisualTab(event.shiftKey);
      return;
    }
    const cell = currentVisualTableCell();
    if (!cell) return;
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const table = cell.closest("table");
      const row = cell.closest("tr");
      if (!(row instanceof HTMLTableRowElement)) return;
      const targetRow = table?.rows[row.rowIndex + (event.key === "ArrowUp" ? -1 : 1)];
      const targetCell = targetRow?.cells[
        Math.min(cell.cellIndex, (targetRow?.cells.length ?? 1) - 1)
      ];
      if (targetCell) focusTableCell(targetCell, false);
      return;
    }
    const selection = document.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (
      (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
      range?.collapsed
    ) {
      const atStart = event.key === "ArrowLeft";
      const probe = document.createRange();
      probe.selectNodeContents(cell);
      if (atStart) {
        probe.setEnd(range.startContainer, range.startOffset);
      } else {
        probe.setStart(range.startContainer, range.startOffset);
      }
      if (probe.toString().length === 0) {
        event.preventDefault();
        const adjacent = atStart
          ? cell.previousElementSibling
          : cell.nextElementSibling;
        if (adjacent instanceof HTMLTableCellElement) {
          focusTableCell(adjacent, atStart);
        }
      }
    }
  };

  const handleSourceEditorKeyDown = (
    event: ReactKeyboardEvent<HTMLTextAreaElement>,
  ) => {
    if (event.key !== "Tab" || event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }
    event.preventDefault();
    const source = event.currentTarget;
    const start = source.selectionStart;
    const end = source.selectionEnd;
    if (!event.shiftKey) {
      replaceSourceRange(start, end, "\t", start + 1);
      return;
    }
    const lineStart = noteMarkdown.lastIndexOf("\n", start - 1) + 1;
    const tabPosition =
      start > 0 && noteMarkdown[start - 1] === "\t"
        ? start - 1
        : noteMarkdown[lineStart] === "\t"
          ? lineStart
          : -1;
    if (tabPosition < 0) return;
    replaceSourceRange(
      tabPosition,
      tabPosition + 1,
      "",
      Math.max(tabPosition, start - 1),
      Math.max(tabPosition, end - 1),
    );
  };

  const insertTable = () => {
    if (!activeNoteId) return;
    if (markdownMode && sourceEditorRef.current) {
      savedSourceSelectionRef.current = {
        start: sourceEditorRef.current.selectionStart,
        end: sourceEditorRef.current.selectionEnd,
      };
    } else {
      captureVisualSelection();
    }
    setTableColumns("3");
    setTableRows("3");
    setTableDialogOpen(true);
  };

  const closeTableDialog = () => {
    setTableDialogOpen(false);
    requestAnimationFrame(() => {
      if (markdownMode && sourceEditorRef.current) {
        sourceEditorRef.current.focus();
        const range = savedSourceSelectionRef.current;
        if (range) {
          sourceEditorRef.current.setSelectionRange(range.start, range.end);
        }
      } else if (visualEditorRef.current) {
        visualEditorRef.current.focus();
        restoreVisualSelection(visualEditorRef.current);
      }
    });
  };

  const confirmInsertTable = () => {
    const columns = Number(tableColumns);
    const rows = Number(tableRows);
    if (
      !Number.isInteger(columns) ||
      !Number.isInteger(rows) ||
      columns < 1 ||
      rows < 0 ||
      columns > 50 ||
      rows > 500
    ) {
      setStatusMessage("Use 1–50 columns and 0–500 data rows.");
      return;
    }
    const header = `| ${Array.from({ length: columns }, (_, index) => `Column ${index + 1}`).join(" | ")} |`;
    const separator = `| ${Array.from({ length: columns }, () => "---").join(" | ")} |`;
    const bodyRows = Array.from(
      { length: rows },
      () => `| ${Array.from({ length: columns }, () => "").join(" | ")} |`,
    );
    const tableMarkdown = [header, separator, ...bodyRows].join("\n");

    if (markdownMode) {
      const textarea = sourceEditorRef.current;
      if (textarea) {
        const start =
          savedSourceSelectionRef.current?.start ?? textarea.selectionStart;
        const end = savedSourceSelectionRef.current?.end ?? textarea.selectionEnd;
        const before = noteMarkdown.slice(0, start);
        const after = noteMarkdown.slice(end);
        const prefix = before && !before.endsWith("\n") ? "\n\n" : "";
        const suffix = after && !after.startsWith("\n") ? "\n\n" : "";
        const next = `${before}${prefix}${tableMarkdown}${suffix}${after}`;
        setNoteMarkdown(next);
        requestAnimationFrame(() => {
          textarea.focus();
          const caret = before.length + prefix.length + tableMarkdown.length;
          textarea.setSelectionRange(caret, caret);
        });
      } else {
        setNoteMarkdown(`${noteMarkdown ? `${noteMarkdown}\n\n` : ""}${tableMarkdown}`);
      }
    } else {
      const editor = visualEditorRef.current;
      if (editor) {
        editor.focus();
        const selection = document.getSelection();
        const range = savedEditorRangeRef.current;
        if (range && editor.contains(range.startContainer)) {
          selection?.removeAllRanges();
          selection?.addRange(range);
        } else {
          const endRange = document.createRange();
          endRange.selectNodeContents(editor);
          endRange.collapse(false);
          selection?.removeAllRanges();
          selection?.addRange(endRange);
        }
        const tableHtml = `<table><thead><tr>${Array.from({ length: columns }, (_, index) => `<th>Column ${index + 1}</th>`).join("")}</tr></thead><tbody>${Array.from({ length: rows }, () => `<tr>${Array.from({ length: columns }, () => "<td><br></td>").join("")}</tr>`).join("")}</tbody></table><p><br></p>`;
        document.execCommand("insertHTML", false, tableHtml);
        setNoteMarkdown(markdownWithInlineAttachmentLinks(editor.innerHTML));
        captureVisualSelection();
      }
    }
    savedSourceSelectionRef.current = null;
    savedEditorRangeRef.current = null;
    setTableDialogOpen(false);
  };

  const selectNote = async (note: NoteDto): Promise<boolean> => {
    if (note.id === activeNoteId) return true;
    try {
      await saveCurrentNote();
    } catch (error) {
      setStatusMessage(
        `Could not save the current note: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return false;
    }
    setActiveNoteId(note.id);
    setNoteTitle(note.title);
    setNoteMarkdown(note.markdown);
    setNoteMetadata(note.metadata);
    setAttachments([]);
    if (notebookPath) {
      listAttachments(notebookPath, note.id)
        .then(setAttachments)
        .catch((error) =>
          setStatusMessage(error instanceof Error ? error.toString() : String(error)),
        );
    }
    return true;
  };

  const createRootOrChild = async (child: boolean) => {
    if (!notebookPath) {
      setStatusMessage("Create or open a notebook before adding notes.");
      return;
    }
    try {
      await saveCurrentNote();
      const id = await createNote(
        notebookPath,
        "",
        child ? activeNoteId : null,
      );
      await refreshNotes(notebookPath);
      setActiveNoteId(id);
      setNoteTitle("");
      setNoteMarkdown("");
      setNoteMetadata({});
      setAttachments([]);
      focusNewNoteTitle();
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.toString() : String(error));
    }
  };

  const createNoteFromClipboard = async (
    placement: ClipboardNotePlacement = "sibling",
  ) => {
    if (!notebookPath) {
      setStatusMessage("Create or open a notebook before adding notes.");
      return;
    }
    if (!activeNoteId) {
      setStatusMessage("Select a note before adding a note from the clipboard.");
      return;
    }

    try {
      if (!navigator.clipboard) {
        throw new Error("Clipboard access is not available in this environment.");
      }
      const markdown = await readClipboardMarkdown(navigator.clipboard);
      if (!markdown.trim()) {
        setStatusMessage("The clipboard does not contain text to add.");
        return;
      }

      const title = titleFromFirstLine(markdown) ?? "New note";
      await saveCurrentNote();
      const id =
        placement === "sibling"
          ? await createSiblingNote(notebookPath, activeNoteId, 1)
          : await createNote(notebookPath, title, activeNoteId);
      await updateNote(notebookPath, id, title, markdown);
      await refreshNotes(notebookPath);
      setStatusMessage(
        `Added a new ${placement} note from the clipboard.`,
      );
    } catch (error) {
      setStatusMessage(
        `Could not create a note from the clipboard: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  };

  const createNoteFromTreeTextDrop = async (
    event: ReactDragEvent<HTMLDivElement>,
    parentId: string | null,
    index: number,
  ) => {
    if (!notebookPath) {
      setStatusMessage("Create or open a notebook before adding notes.");
      return;
    }

    try {
      const html = sanitizeRichHtml(event.dataTransfer.getData("text/html"));
      const plainText = event.dataTransfer.getData("text/plain");
      const markdown =
        (html ? htmlToMarkdown(html) : "") ||
        plainText ||
        readDroppedPlainText(event.dataTransfer);
      if (!markdown.trim()) {
        setStatusMessage("The dragged text is empty.");
        return;
      }

      const title = titleFromFirstLine(markdown) ?? "New note";
      await saveCurrentNote();
      const id = await createNote(notebookPath, title, parentId);
      await updateNote(notebookPath, id, title, markdown);
      await moveNotesTo(notebookPath, [id], parentId, index);
      if (parentId) {
        setCollapsedNoteIds((current) => {
          if (!current.has(parentId)) return current;
          const next = new Set(current);
          next.delete(parentId);
          return next;
        });
      }
      pendingTreeFocusRef.current = id;
      treeSelectionAnchorRef.current = id;
      setActiveNoteId(id);
      setNoteTitle(title);
      setNoteMarkdown(markdown);
      setNoteMetadata({});
      setAttachments([]);
      setSelectedTreeNoteIds(new Set([id]));
      await refreshNotes(notebookPath);
      focusNewNoteTitle();
      setStatusMessage(`Created a ${parentId ? "child" : "sibling"} note from dragged text.`);
    } catch (error) {
      setStatusMessage(
        `Could not create a note from dragged text: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  };

  const copyEditorSelection = async () => {
    if (!activeNoteId) return;
    try {
      let selectedText = "";
      if (markdownMode) {
        const source = sourceEditorRef.current;
        if (source) {
          selectedText = source.value.slice(
            source.selectionStart,
            source.selectionEnd,
          );
        }
      } else {
        const editor = visualEditorRef.current;
        const selection = document.getSelection();
        const range =
          selection?.rangeCount &&
          editor?.contains(selection.anchorNode) &&
          editor.contains(selection.focusNode)
            ? selection.getRangeAt(0)
            : savedEditorRangeRef.current;
        if (range && editor?.contains(range.startContainer)) {
          selectedText = range.toString();
        }
      }

      if (!selectedText) {
        setStatusMessage("Select text in the note before copying.");
        return;
      }
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard access is not available in this environment.");
      }
      await navigator.clipboard.writeText(selectedText);
      setStatusMessage("Text copied to clipboard.");
    } catch (error) {
      setStatusMessage(
        `Could not copy text to the clipboard: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  };

  const cutEditorSelection = async () => {
    if (!activeNoteId) return;
    try {
      let selectedText = "";
      let sourceSelection: { value: string; start: number; end: number } | null =
        null;
      let visualSelection: {
        editor: HTMLDivElement;
        html: string;
        range: Range;
      } | null = null;

      if (markdownMode) {
        const source = sourceEditorRef.current;
        if (source) {
          const start = source.selectionStart;
          const end = source.selectionEnd;
          selectedText = source.value.slice(start, end);
          sourceSelection = { value: source.value, start, end };
        }
      } else {
        const editor = visualEditorRef.current;
        const selection = document.getSelection();
        const range =
          selection?.rangeCount &&
          editor?.contains(selection.anchorNode) &&
          editor.contains(selection.focusNode)
            ? selection.getRangeAt(0)
            : savedEditorRangeRef.current;
        if (range && editor?.contains(range.startContainer)) {
          selectedText = range.toString();
          visualSelection = {
            editor,
            html: editor.innerHTML,
            range: range.cloneRange(),
          };
        }
      }

      if (!selectedText) {
        setStatusMessage("Select text in the note before cutting.");
        return;
      }
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard access is not available in this environment.");
      }
      await navigator.clipboard.writeText(selectedText);

      if (sourceSelection) {
        const source = sourceEditorRef.current;
        if (!source || source.value !== sourceSelection.value) {
          setStatusMessage("Text copied, but the note changed before it could be cut.");
          return;
        }
        const { value, start, end } = sourceSelection;
        const next = value.slice(0, start) + value.slice(end);
        setNoteMarkdown(next);
        requestAnimationFrame(() => {
          source.focus();
          source.setSelectionRange(start, start);
        });
      } else if (visualSelection) {
        const { editor, html, range } = visualSelection;
        if (editor.innerHTML !== html) {
          setStatusMessage("Text copied, but the note changed before it could be cut.");
          return;
        }
        editor.focus();
        const selection = document.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        range.deleteContents();
        range.collapse(true);
        selection?.removeAllRanges();
        selection?.addRange(range);
        setNoteMarkdown(markdownWithInlineAttachmentLinks(editor.innerHTML));
        captureVisualSelection();
      }
      setStatusMessage("Text cut to clipboard.");
    } catch (error) {
      setStatusMessage(
        `Could not cut text to the clipboard: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  };

  const pasteClipboardText = async () => {
    if (!activeNoteId) return;
    try {
      if (!navigator.clipboard?.readText) {
        throw new Error("Clipboard access is not available in this environment.");
      }

      if (markdownMode) {
        const source = sourceEditorRef.current;
        if (!source) return;
        const start = source.selectionStart;
        const end = source.selectionEnd;
        const text = await navigator.clipboard.readText();
        if (!text) return;
        const insertion = insertDroppedPlainText(
          source.value,
          start,
          end,
          text,
        );
        setNoteMarkdown(insertion.content);
        requestAnimationFrame(() => {
          source.focus();
          source.setSelectionRange(insertion.caret, insertion.caret);
        });
      } else {
        const editor = visualEditorRef.current;
        if (!editor) return;
        const selection = document.getSelection();
        const currentRange =
          selection?.rangeCount &&
          editor.contains(selection.anchorNode) &&
          editor.contains(selection.focusNode)
            ? selection.getRangeAt(0).cloneRange()
            : null;
        const savedRange = savedEditorRangeRef.current;
        const rangeToRestore =
          currentRange ??
          (savedRange && editor.contains(savedRange.startContainer)
            ? savedRange.cloneRange()
            : null);
        const text = await navigator.clipboard.readText();
        if (!text) return;

        editor.focus();
        if (rangeToRestore) {
          selection?.removeAllRanges();
          selection?.addRange(rangeToRestore);
        } else {
          const endRange = document.createRange();
          endRange.selectNodeContents(editor);
          endRange.collapse(false);
          selection?.removeAllRanges();
          selection?.addRange(endRange);
        }
        if (!document.execCommand("insertText", false, text)) {
          const range = selection?.rangeCount
            ? selection.getRangeAt(0)
            : document.createRange();
          range.deleteContents();
          const textNode = document.createTextNode(text);
          range.insertNode(textNode);
          range.setStartAfter(textNode);
          range.collapse(true);
          selection?.removeAllRanges();
          selection?.addRange(range);
        }
        setNoteMarkdown(markdownWithInlineAttachmentLinks(editor.innerHTML));
        captureVisualSelection();
      }
      setStatusMessage("Pasted clipboard text into the note.");
    } catch (error) {
      setStatusMessage(
        `Could not paste text from the clipboard: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  };

  const createSibling = async (offset: number) => {
    if (!notebookPath || !activeNoteId) {
      setStatusMessage("Select a note before adding a sibling.");
      return;
    }
    try {
      await saveCurrentNote();
      const id = await createSiblingNote(notebookPath, activeNoteId, offset);
      await updateNote(notebookPath, id, "", "");
      await refreshNotes(notebookPath);
      setActiveNoteId(id);
      setNoteTitle("");
      setNoteMarkdown("");
      setNoteMetadata({});
      setAttachments([]);
      focusNewNoteTitle();
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.toString() : String(error));
    }
  };

  const deleteActiveNote = async () => {
    if (!notebookPath || !activeNoteId) return;
    const path = notebookPath;
    const noteId = activeNoteId;
    const nextNoteId = getNoteSelectionAfterDelete(notes, noteId);
    try {
      const approved = await confirm("Delete this note and its descendants?", {
        title: "Delete note",
        kind: "warning",
      });
      if (!approved) return;
      await saveCurrentNote();
      await deleteNote(path, noteId);
    } catch (error) {
      setStatusMessage(
        `Could not delete note: ${error instanceof Error ? error.message : String(error)}`,
      );
      return;
    }

    setActiveNoteId(null);
    setNoteTitle("");
    setNoteMarkdown("");
    setNoteMetadata({});
    setAttachments([]);

    let remainingNotes: NoteDto[];
    try {
      remainingNotes = await listNotes(path);
    } catch (error) {
      setStatusMessage(
        `Note deleted, but the tree could not be refreshed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return;
    }
    setNotes(remainingNotes);
    setSelectedTreeNoteIds((current) => {
      const remainingIds = new Set(remainingNotes.map((note) => note.id));
      const next = new Set(
        Array.from(current).filter((noteId) => remainingIds.has(noteId)),
      );
      if (
        treeSelectionAnchorRef.current &&
        !remainingIds.has(treeSelectionAnchorRef.current)
      ) {
        treeSelectionAnchorRef.current = null;
      }
      return next;
    });

    const selectedNote = remainingNotes.find((note) => note.id === nextNoteId);
    if (!selectedNote) return;

    setActiveNoteId(selectedNote.id);
    setNoteTitle(selectedNote.title);
    setNoteMarkdown(selectedNote.markdown);
    try {
      setAttachments(await listAttachments(path, selectedNote.id));
    } catch (error) {
      setStatusMessage(
        `Note deleted and the next note selected, but its attachments could not be loaded: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  };

  const handleAttach = async () => {
    if (!notebookPath || !activeNoteId) {
      setStatusMessage("Select a note before attaching a file.");
      return;
    }
    const selected = await open({ multiple: false });
    if (typeof selected !== "string") return;
    try {
      const attachment = await addAttachment(notebookPath, activeNoteId, selected);
      const safeLabel = attachment.originalName
        .replace("\\", "\\\\")
        .replace("[", "\\[")
        .replace("]", "\\]");
      const attachmentLink = attachment.contentType.startsWith("image/")
        ? `![${safeLabel}](attachments/${attachment.storedName})`
        : `[${safeLabel}](attachments/${attachment.storedName})`;
      const next = noteMarkdown.trim()
        ? `${noteMarkdown.trimEnd()}\n\n${attachmentLink}`
        : attachmentLink;
      await persistNote(notebookPath, activeNoteId, noteTitle, next);
      setNoteMarkdown(next);
      if (!markdownMode && visualEditorRef.current) {
        visualEditorRef.current.innerHTML = markdownToVisualHtml(next);
      }
      const loaded = await listAttachments(notebookPath, activeNoteId);
      setAttachments(loaded);
      setStatusMessage(`Attached ${selected}`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.toString() : String(error));
    }
  };

  const openAttachmentPreview = async (attachment: AttachmentDto) => {
    if (!notebookPath || !activeNoteId) return;
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
      setPreviewObjectUrl(null);
    }
    setAttachmentPreview(null);
    setPreviewTarget({
      notebookPath,
      noteId: activeNoteId,
      attachment,
    });
    setPreviewError(null);
    setVideoPreviewFailed(false);
    setAudioPreviewFailed(false);
    setPreviewLoading(true);
    try {
      const preview = await previewAttachment(
        notebookPath,
        activeNoteId,
        attachment.storedName,
      );
      setAttachmentPreview(preview);
      if (
        preview.dataBase64 &&
        ["pdf", "video", "image", "audio"].includes(preview.kind)
      ) {
        setPreviewObjectUrl(
          base64ToBlobUrl(preview.dataBase64, preview.contentType),
        );
      }
    } catch (error) {
      setPreviewError(error instanceof Error ? error.message : String(error));
    } finally {
      setPreviewLoading(false);
    }
  };

  const closeAttachmentPreview = () => {
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
      setPreviewObjectUrl(null);
    }
    setPreviewTarget(null);
    setAttachmentPreview(null);
  };

  const openAttachment = async (attachment: AttachmentDto) => {
    if (!notebookPath || !activeNoteId) return;
    try {
      await openAttachmentExternally(
        notebookPath,
        activeNoteId,
        attachment.storedName,
      );
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.toString() : String(error));
    }
  };

  const handleFileDrop = async (
    files: File[],
    editor: HTMLElement,
    point: { x: number; y: number },
    context: DropContext,
  ) => {
    if (!context.notebookPath || !context.activeNoteId || !files.length) return;
    const path = context.notebookPath;
    const noteId = context.activeNoteId;
    const sourceEditor =
      editor instanceof HTMLTextAreaElement ? editor : null;
    const visualEditor = editor instanceof HTMLDivElement ? editor : null;
    const sourceStart = sourceEditor?.selectionStart ?? context.noteMarkdown.length;
    const sourceEnd = sourceEditor?.selectionEnd ?? sourceStart;
    let visualRange: Range | null = null;
    if (visualEditor) {
      visualRange = document.caretRangeFromPoint(point.x, point.y);
      if (!visualRange || !visualEditor.contains(visualRange.startContainer)) {
        const selection = document.getSelection();
        if (
          selection?.rangeCount &&
          visualEditor.contains(selection.anchorNode)
        ) {
          visualRange = selection.getRangeAt(0).cloneRange();
        }
      } else {
        const selection = document.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(visualRange);
      }
    }

    const added: AttachmentDto[] = [];
    const failures: string[] = [];
    for (const file of files) {
      try {
        added.push(
          await addAttachmentFromBytes(
            path,
            noteId,
            file.name,
            await fileToBase64(file),
          ),
        );
      } catch (error) {
        failures.push(
          `${file.name}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    if (!added.length) {
      setStatusMessage(failures.join(" | ") || "No files were attached.");
      return;
    }

    const links = added.map((attachment) =>
      attachmentMarkdownLink(
        attachment.originalName,
        attachment.storedName,
        attachment.contentType,
      ),
    );
    const stillActive =
      notebookPathRef.current === path && activeNoteIdRef.current === noteId;
    let nextMarkdown: string;
    let sourceCaret: number | null = null;
    let visualCaretStoredName: string | null = null;

    if (sourceEditor && stillActive && document.contains(sourceEditor)) {
      const result = insertMarkdownLinks(
        context.noteMarkdown,
        sourceStart,
        sourceEnd,
        links,
      );
      nextMarkdown = result.markdown;
      sourceCaret = result.caret;
    } else if (
      visualEditor &&
      stillActive &&
      document.contains(visualEditor) &&
      visualRange &&
      visualEditor.contains(visualRange.startContainer)
    ) {
      visualRange.deleteContents();
      let lastInserted: Node | null = null;
      added.forEach((attachment, index) => {
        if (index > 0) {
          const separator = document.createTextNode(" ");
          visualRange?.insertNode(separator);
          visualRange?.setStartAfter(separator);
        }
        const node = attachment.contentType.startsWith("image/")
          ? document.createElement("img")
          : document.createElement("a");
        node.dataset.attachmentMarkdown = "true";
        node.dataset.storedName = attachment.storedName;
        node.dataset.markdownLabel = attachment.originalName;
        node.dataset.contentType = attachment.contentType;
        if (node instanceof HTMLImageElement) {
          node.src = `attachments/${attachment.storedName}`;
          node.alt = attachment.originalName;
        } else if (node instanceof HTMLAnchorElement) {
          node.href = `attachments/${attachment.storedName}`;
          node.textContent = attachment.originalName;
        }
        visualRange?.insertNode(node);
        visualRange?.setStartAfter(node);
        lastInserted = node;
      });
      visualRange.collapse(true);
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(visualRange);
      if (lastInserted) {
        savedEditorRangeRef.current = visualRange.cloneRange();
        visualCaretStoredName = added[added.length - 1].storedName;
      }
      nextMarkdown = markdownWithInlineAttachmentLinks(visualEditor.innerHTML);
    } else {
      const result = insertMarkdownLinks(
        context.noteMarkdown,
        context.noteMarkdown.length,
        context.noteMarkdown.length,
        links,
      );
      nextMarkdown = result.markdown;
    }

    try {
      await persistNoteRef.current(path, noteId, context.noteTitle, nextMarkdown);
      if (
        notebookPathRef.current === path &&
        activeNoteIdRef.current === noteId
      ) {
        const updatedAttachments = await listAttachments(path, noteId);
        if (visualCaretStoredName) {
          pendingVisualAttachmentCaretRef.current = {
            notebookPath: path,
            noteId,
            storedName: visualCaretStoredName,
          };
        }
        setNoteMarkdown(nextMarkdown);
        setAttachments(updatedAttachments);
        if (sourceEditor && sourceCaret !== null && document.contains(sourceEditor)) {
          requestAnimationFrame(() => {
            sourceEditor.focus();
            sourceEditor.setSelectionRange(sourceCaret, sourceCaret);
          });
        }
      }
      setStatusMessage(
        failures.length
          ? `Attached ${added.length} file(s); some files failed: ${failures.join(" | ")}`
          : `Attached ${added.length} file(s) at the editor caret.`,
      );
    } catch (error) {
      setStatusMessage(
        `Files were copied, but their note links could not be saved: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  };

  const enqueueFileDrop = (
    files: File[],
    editor: HTMLElement,
    point: { x: number; y: number },
  ) => {
    setFileDragOverEditor(false);
    const context = dropContextRef.current;
    const queuedDrop = attachmentDropQueueRef.current.then(() =>
      handleFileDrop(files, editor, point, context),
    );
    attachmentDropQueueRef.current = queuedDrop.catch((error) =>
      setStatusMessage(
        `Could not finish file drop: ${
          error instanceof Error ? error.message : String(error)
        }`,
      ),
    );
  };

  const handleAttachmentResizeStart = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (event.button !== 0) return;
    event.preventDefault();
    attachmentResizeRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: attachmentPanelHeight,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleAttachmentResizeMove = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    const resize = attachmentResizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) return;
    const maxHeight = Math.round(window.innerHeight * 0.6);
    setAttachmentPanelHeight(
      Math.max(
        100,
        Math.min(maxHeight, resize.startHeight + resize.startY - event.clientY),
      ),
    );
  };

  const handleAttachmentResizeEnd = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (attachmentResizeRef.current?.pointerId !== event.pointerId) return;
    attachmentResizeRef.current = null;
  };

  const requestOllamaModelChoice = (models: string[]) =>
    new Promise<string | null>((resolve) => {
      if (pendingOllamaModelResolverRef.current) {
        resolve(null);
        return;
      }
      setOllamaModels(models);
      pendingOllamaModelResolverRef.current = resolve;
      setModelSelection("");
      setModelSelectionError("");
      setModelSelectionOpen(true);
    });

  const cancelOllamaModelChoice = () => {
    const resolve = pendingOllamaModelResolverRef.current;
    pendingOllamaModelResolverRef.current = null;
    setModelSelectionOpen(false);
    resolve?.(null);
  };

  const confirmOllamaModelChoice = () => {
    if (!ollamaModels.includes(modelSelection)) {
      setModelSelectionError("Choose one of the installed models.");
      return;
    }
    const resolve = pendingOllamaModelResolverRef.current;
    pendingOllamaModelResolverRef.current = null;
    setModelSelectionOpen(false);
    resolve?.(modelSelection);
  };

  const ensureOllamaModel = async () => {
    if (aiOperationRef.current || ollamaModelSetupRef.current) return null;
    ollamaModelSetupRef.current = true;
    setOllamaSetupBusy(true);
    setStatusMessage("Checking installed Ollama models...");
    try {
      await settingsLoadPromiseRef.current;
      const validatedUrl = await validateOllamaUrl(ollamaUrlRef.current.trim());
      const models = await listOllamaModels(validatedUrl);
      setOllamaUrl(validatedUrl);
      ollamaUrlRef.current = validatedUrl;
      setOllamaModels(models);
      const model = await resolveOllamaModel(
        ollamaModelRef.current,
        models,
        requestOllamaModelChoice,
        async (selectedModel) => {
          const existing = await getSettings();
          await saveSettings({
            ...existing,
            "ai/ollamaModel": selectedModel,
            "ai/ollamaUrl": validatedUrl,
          });
          ollamaModelRef.current = selectedModel;
          setOllamaModel(selectedModel);
        },
      );
      return model ? { model, ollamaUrl: validatedUrl } : null;
    } finally {
      ollamaModelSetupRef.current = false;
      setOllamaSetupBusy(false);
    }
  };

  const summarizeSelectedAttachment = async (
    attachment: AttachmentDto,
  ): Promise<string | null> => {
    if (!notebookPath || !activeNoteId) return null;
    const targetNotebook = notebookPath;
    const targetNoteId = activeNoteId;
    let ollama: { model: string; ollamaUrl: string } | null;
    try {
      ollama = await ensureOllamaModel();
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
      return null;
    }
    if (!ollama) {
      setStatusMessage("Summary cancelled; no Ollama model was selected.");
      return null;
    }
    if (
      notebookPathRef.current !== targetNotebook ||
      activeNoteIdRef.current !== targetNoteId
    ) {
      return null;
    }
    const operation = beginAiOperation(
      `Preparing summary for ${attachment.originalName}...`,
      targetNotebook,
      targetNoteId,
      true,
    );
    if (!operation) {
      setStatusMessage("Another AI operation is already in progress.");
      return null;
    }
    try {
      setStatusMessage(`Generating summary for ${attachment.originalName}...`);
      const summary = await summarizeAttachment(
        targetNotebook,
        attachment.storedName,
        ollama.model,
        operation.operationId,
        ollama.ollamaUrl,
        { whisperModel, whisperLanguage, ocrLanguage },
      );
      if (!isOperationTargetCurrent(operation)) return null;
      await queueNoteMetadataUpdate(
        targetNotebook,
        targetNoteId,
        (metadata) => {
          if (!isOperationTargetCurrent(operation)) {
            throw new Error("The note changed before the summary could be saved.");
          }
          return withAttachmentSummary(metadata, attachment.storedName, summary);
        },
      );
      setStatusMessage(`Summary saved for ${attachment.originalName}`);
      return summary;
    } catch (error) {
      if (isOperationTargetCurrent(operation)) {
        setStatusMessage(
          aiOperationRef.current?.cancelRequested
            ? "Summary cancelled."
            : error instanceof Error
              ? error.toString()
              : String(error),
        );
      }
      return null;
    } finally {
      finishAiOperation(operation.operationId);
    }
  };

  const askSelectedAttachment = async (attachment: AttachmentDto) => {
    openAttachmentQuestion({
      storedNames: [attachment.storedName],
      label: attachment.originalName,
    });
  };

  const askAllAttachments = () => {
    if (!attachments.length || ollamaSetupBusy) return;
    openAttachmentQuestion({
      storedNames: attachments.map((attachment) => attachment.storedName),
      label: `${attachments.length} attachments`,
    });
  };

  const submitAttachmentQuestion = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    if (!notebookPath || !activeNoteId || !attachmentQuestionScope) return;
    if (!attachmentQuestion.trim()) {
      setAttachmentQuestionError("Enter a question.");
      return;
    }
    const targetNotebook = notebookPath;
    const targetNoteId = activeNoteId;
    const question = attachmentQuestion.trim();
    const scope = attachmentQuestionScope;
    let ollama: { model: string; ollamaUrl: string } | null;
    setAttachmentQuestionError("");
    try {
      ollama = await ensureOllamaModel();
    } catch (error) {
      setAttachmentQuestionError(
        error instanceof Error ? error.message : String(error),
      );
      return;
    }
    if (!ollama) {
      setAttachmentQuestionError(
        "Question cancelled; no Ollama model was selected.",
      );
      return;
    }
    if (
      notebookPathRef.current !== targetNotebook ||
      activeNoteIdRef.current !== targetNoteId
    ) {
      return;
    }
    const operation = beginAiOperation(
      "Preparing attachment extraction...",
      targetNotebook,
      targetNoteId,
      true,
    );
    if (!operation) {
      setAttachmentQuestionError("Another AI operation is already in progress.");
      return;
    }
    setAttachmentAnswer(null);
    try {
      const answer = await askAttachments(
        targetNotebook,
        targetNoteId,
        scope.storedNames,
        ollama.model,
        question,
        operation.operationId,
        ollama.ollamaUrl,
        { whisperModel, whisperLanguage, ocrLanguage },
      );
      if (!isOperationTargetCurrent(operation)) return;
      if (aiOperationRef.current?.cancelRequested) {
        setAttachmentQuestionError("AI question cancelled.");
        return;
      }
      setAttachmentAnswer(answer);
      setStatusMessage(
        answer.warnings.length
          ? `Answer ready with ${answer.warnings.length} unreadable or limited attachment(s).`
          : "Attachment answer ready.",
      );
    } catch (error) {
      if (isOperationTargetCurrent(operation)) {
        setAttachmentQuestionError(
          aiOperationRef.current?.cancelRequested
            ? "AI question cancelled."
            : error instanceof Error
              ? error.message
              : String(error),
        );
      }
    } finally {
      finishAiOperation(operation.operationId);
    }
  };

  const discoverPreferenceOptions = async () => {
    setPreferencesError("");
    setLanguageDiscoveryMessage("Discovering installed languages...");
    const [whisperResult, tesseractResult] = await Promise.allSettled([
      listWhisperLanguages(),
      listTesseractLanguages(),
    ]);
    const messages: string[] = [];
    if (whisperResult.status === "fulfilled") {
      setWhisperLanguages(whisperResult.value.languages);
      if (!whisperResult.value.available) {
        messages.push(whisperResult.value.message);
      }
    } else {
      messages.push(
        `Whisper language discovery failed: ${String(whisperResult.reason)}`,
      );
    }
    if (tesseractResult.status === "fulfilled") {
      setTesseractLanguages(tesseractResult.value);
    } else {
      messages.push(
        `Tesseract language discovery failed: ${String(tesseractResult.reason)}`,
      );
    }
    setLanguageDiscoveryMessage(messages.join(" "));
  };

  const discoverOllamaModels = async () => {
    setPreferencesError("");
    try {
      const validatedUrl = await validateOllamaUrl(ollamaUrl.trim());
      const models = await listOllamaModels(validatedUrl);
      setOllamaUrl(validatedUrl);
      setOllamaModels(models);
      if (models.length === 0) {
        setPreferencesError("Ollama is running but has no installed models.");
      } else if (ollamaModel && !models.includes(ollamaModel)) {
        setPreferencesError(
          `Saved Ollama model "${ollamaModel}" is not installed. Choose an installed model.`,
        );
      }
    } catch (error) {
      setPreferencesError(
        error instanceof Error ? error.message : String(error),
      );
    }
  };

  const savePreferences = async () => {
    setPreferencesError("");
    setPreferencesSaving(true);
    try {
      const validatedUrl = await validateOllamaUrl(ollamaUrl.trim());
      if (!ollamaModel.trim()) {
        throw new Error("Choose an Ollama model.");
      }
      const installedModels = await listOllamaModels(validatedUrl);
      setOllamaModels(installedModels);
      if (!installedModels.length) {
        throw new Error("Ollama is running but has no installed models.");
      }
      if (!installedModels.includes(ollamaModel.trim())) {
        throw new Error(
          `Ollama model "${ollamaModel.trim()}" is not installed. Choose an installed model.`,
        );
      }
      if (!/^[A-Za-z0-9_]+(?:\+[A-Za-z0-9_]+)*$/.test(ocrLanguage.trim())) {
        throw new Error("Enter Tesseract language codes separated by '+', such as eng+ind.");
      }
      if (
        whisperLanguage.trim() !== "auto" &&
        !/^[A-Za-z0-9_]+$/.test(whisperLanguage.trim())
      ) {
        throw new Error("Enter a valid Whisper language code or 'auto'.");
      }
      const existing = await getSettings();
      await saveSettings({
        ...existing,
        recentNotebooks,
        "ai/ollamaModel": ollamaModel.trim(),
        "ai/ollamaUrl": validatedUrl,
        "ai/whisperModel": whisperModel,
        "ai/whisperLanguage": whisperLanguage.trim(),
        "ai/ocrLanguage": ocrLanguage.trim(),
      });
      ollamaModelRef.current = ollamaModel.trim();
      setOllamaModel(ollamaModel.trim());
      setOllamaUrl(validatedUrl);
      ollamaUrlRef.current = validatedUrl;
      setWhisperLanguage(whisperLanguage.trim());
      setOcrLanguage(ocrLanguage.trim());
      setPreferencesOpen(false);
      setStatusMessage("AI preferences saved.");
    } catch (error) {
      setPreferencesError(
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setPreferencesSaving(false);
    }
  };

  const transcribeSelectedAttachment = async (attachment: AttachmentDto) => {
    if (!notebookPath || !activeNoteId) return;
    const targetNotebook = notebookPath;
    const targetNoteId = activeNoteId;
    const operation = beginAiOperation(
      `Transcribing ${attachment.originalName}...`,
      targetNotebook,
      targetNoteId,
      false,
    );
    if (!operation) {
      setStatusMessage("Another AI operation is already in progress.");
      return;
    }
    try {
      setStatusMessage(`Transcribing ${attachment.originalName}...`);
      const segments = await transcribeAttachment(
        targetNotebook,
        targetNoteId,
        attachment.storedName,
        whisperModel,
        whisperLanguage,
      );
      if (!isOperationTargetCurrent(operation)) return;
      setTranscript(segments);
      setTranscriptTitle(attachment.originalName);
      setStatusMessage(`Transcription complete: ${attachment.originalName}`);
    } catch (error) {
      if (isOperationTargetCurrent(operation)) {
        setStatusMessage(error instanceof Error ? error.message : String(error));
      }
    } finally {
      finishAiOperation(operation.operationId);
    }
  };

  const showLicenseText = async () => {
    setInformationDialog("license");
    setLicenseLoading(true);
    setLicenseError("");
    try {
      const response = await fetch("/GPL-3.0.txt");
      if (!response.ok) {
        throw new Error(`License resource returned HTTP ${response.status}.`);
      }
      setLicenseText(await response.text());
    } catch (error) {
      setLicenseError(
        `Could not load the bundled GPL v3 license: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    } finally {
      setLicenseLoading(false);
    }
  };

  const openExternalUrl = async (url: string) => {
    try {
      await openUrl(url);
    } catch (error) {
      setStatusMessage(
        `Could not open link: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };

  const handleEditorZoomWheel = (event: ReactWheelEvent<HTMLElement>) => {
    if (!event.ctrlKey || !activeNoteId) return;
    event.preventDefault();
    setEditorZoom((current) => adjustEditorZoom(current, event.deltaY));
  };

  const resetZoom = () => setEditorZoom(resetEditorZoom());

  const handleMenuAction = async (item: string) => {
    setOpenMenu(null);
    if (item === "Toggle Notebook Tree") {
      setNavigationPanelVisible((visible) => !visible);
      return;
    }
    if (item === "Save Note") {
      if (notebookPath && activeNoteId) {
        await persistNote(notebookPath, activeNoteId, noteTitle, noteMarkdown)
          .then(() => setStatusMessage("Note saved"))
          .catch((error) =>
            setStatusMessage(error instanceof Error ? error.toString() : String(error)),
          );
      }
      return;
    }
    if (item === "Exit") {
      try {
        await getCurrentWindow().close();
      } catch (error) {
        setStatusMessage(
          `Could not close the application: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
      return;
    }
    if (item === "New Notebook" || item === "Open Notebook") {
      await handleNotebookAction(item);
      return;
    }
    if (item === "Export Notebook") {
      await handleExport();
      return;
    }
    if (item === "Restore Notebook") {
      await handleRestore();
      return;
    }
    if (item === "Find") {
      searchRef.current?.focus();
      searchRef.current?.select();
      return;
    }
    if (item === "Undo") {
      moveEditorHistory(-1);
      return;
    }
    if (item === "Redo") {
      moveEditorHistory(1);
      return;
    }
    if (item === "Preferences") {
      setPreferencesError("");
      setPreferencesOpen(true);
      return;
    }
    if (item === "New Note") {
      await createRootOrChild(false);
      return;
    }
    if (item === "Add Note from Clipboard") {
      await createNoteFromClipboard();
      return;
    }
    if (item === "New Child Note") {
      await createRootOrChild(true);
      return;
    }
    if (item === "New Sibling Above") {
      await createSibling(-1);
      return;
    }
    if (item === "New Sibling Below") {
      await createSibling(1);
      return;
    }
    if (item === "Move Up") {
      await runHierarchyAction("move note up", (path, id) => moveNote(path, id, -1));
      return;
    }
    if (item === "Move Down") {
      await runHierarchyAction("move note down", (path, id) => moveNote(path, id, 1));
      return;
    }
    if (item === "Indent") {
      await runHierarchyAction("indent note", indentNote);
      return;
    }
    if (item === "Outdent") {
      await runHierarchyAction("outdent note", outdentNote);
      return;
    }
    if (item === "Attach File") {
      await handleAttach();
      return;
    }
    if (item === "Delete") {
      await deleteActiveNote();
      return;
    }
    if (item === "Bold") applyEditorCommand("bold");
    if (item === "Italic") applyEditorCommand("italic");
    if (item === "Strikethrough") applyEditorCommand("strikeThrough");
    if (item === "Heading 1") applyEditorBlock("h1");
    if (item === "Heading 2") applyEditorBlock("h2");
    if (item === "Quote") applyEditorBlock("blockquote");
    if (item === "Bulleted List") applyEditorCommand("insertUnorderedList");
    if (item === "Numbered List") applyEditorCommand("insertOrderedList");
    if (item === "Code Block") applyEditorBlock("pre");
    if (item === "Link") {
      insertLink();
    }
    if (item === "Table") insertTable();
    if (item === "Horizontal Rule") applyEditorCommand("insertHorizontalRule");
    if (item === "Markdown Source Mode") toggleMarkdownMode();
    if (item === "Reset Zoom (100%)") resetZoom();
    if (item === "About XreePad") {
      setInformationDialog("about");
    }
  };

  const handleTreeNoteClick = (
    note: NoteDto,
    event: ReactMouseEvent<HTMLButtonElement>,
  ) => {
    const visibleNoteIds = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        ".tree-placeholder .tree-note[data-note-id]",
      ),
    ).map((button) => button.dataset.noteId ?? "");
    const anchorId = treeSelectionAnchorRef.current;
    if (event.shiftKey && anchorId && visibleNoteIds.includes(anchorId)) {
      setSelectedTreeNoteIds(
        new Set(getTreeSelectionRange(visibleNoteIds, anchorId, note.id)),
      );
    } else if (event.ctrlKey || event.metaKey) {
      treeSelectionAnchorRef.current = note.id;
      setSelectedTreeNoteIds((current) => {
        const next = new Set(current);
        if (next.has(note.id)) next.delete(note.id);
        else next.add(note.id);
        return next;
      });
    } else {
      treeSelectionAnchorRef.current = note.id;
      setSelectedTreeNoteIds(new Set([note.id]));
    }
    void selectNote(note);
  };

  const dropTargetsDraggedBranch = (targetId: string, noteIds: string[]) => {
    const selected = new Set(noteIds);
    const notesById = new Map(notes.map((note) => [note.id, note]));
    let currentId: string | null = targetId;
    const visited = new Set<string>();
    while (currentId && !visited.has(currentId)) {
      if (selected.has(currentId)) return true;
      visited.add(currentId);
      currentId = notesById.get(currentId)?.parentId ?? null;
    }
    return false;
  };

  const noteItems = (parentId: string | null, depth = 0): ReactNode =>
    notes
      .filter((note) => note.parentId === parentId)
      .sort((left, right) => left.sortOrder - right.sortOrder)
      .map((note) => {
        const hasChildren = notes.some((item) => item.parentId === note.id);
        const collapsed = collapsedNoteIds.has(note.id);
        const dropPlacement =
          treeDropIndicator?.type === "note" &&
          treeDropIndicator.noteId === note.id
            ? treeDropIndicator.placement
            : null;
        return (
          <div key={note.id}>
            <div
              className={`tree-row${dropPlacement ? ` drop-${dropPlacement}` : ""}`}
              style={{ marginLeft: `${depth * 16}px` }}
              onDragOver={(event) => {
                const types = Array.from(event.dataTransfer.types);
                const isNoteDrag = types.includes(TREE_NOTE_DRAG_TYPE);
                const isTextDrag = hasExternalTreeTextDrag(types);
                if (!isNoteDrag && !isTextDrag) {
                  return;
                }
                event.preventDefault();
                event.stopPropagation();
                event.dataTransfer.dropEffect = isTextDrag
                  ? "copy"
                  : event.ctrlKey || event.metaKey
                    ? "copy"
                    : "move";
                const rect = event.currentTarget.getBoundingClientRect();
                const placement = getTreeDropPlacement(
                  event.clientY,
                  rect.top,
                  rect.height,
                );
                setTreeDropIndicator((current) =>
                  current?.type === "note" &&
                  current.noteId === note.id &&
                  current.placement === placement
                    ? current
                    : { type: "note", noteId: note.id, placement },
                );
              }}
              onDragLeave={(event) => {
                if (
                  event.relatedTarget instanceof Node &&
                  event.currentTarget.contains(event.relatedTarget)
                ) {
                  return;
                }
                setTreeDropIndicator(null);
              }}
              onDrop={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setTreeDropIndicator(null);
                if (
                  hasExternalTreeTextDrag(event.dataTransfer.types) &&
                  !Array.from(event.dataTransfer.types).includes(
                    TREE_NOTE_DRAG_TYPE,
                  )
                ) {
                  if (!notebookPath) return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  const placement = getTreeDropPlacement(
                    event.clientY,
                    rect.top,
                    rect.height,
                  );
                  if (placement === "inside") {
                    const childIndex = notes.filter(
                      (item) => item.parentId === note.id,
                    ).length;
                    void createNoteFromTreeTextDrop(
                      event,
                      note.id,
                      childIndex,
                    );
                    return;
                  }
                  const siblings = notes
                    .filter((item) => item.parentId === note.parentId)
                    .sort((left, right) => left.sortOrder - right.sortOrder);
                  const targetIndex = siblings.findIndex(
                    (item) => item.id === note.id,
                  );
                  if (targetIndex < 0) return;
                  void createNoteFromTreeTextDrop(
                    event,
                    note.parentId,
                    placement === "after" ? targetIndex + 1 : targetIndex,
                  );
                  return;
                }
                const draggedNoteIds = parseTreeNoteDragData(
                  event.dataTransfer.getData(TREE_NOTE_DRAG_TYPE),
                );
                if (!draggedNoteIds) {
                  setStatusMessage("Could not read the dragged note selection.");
                  return;
                }
                const rootNoteIds = getTopLevelSelectedNoteIds(
                  notes,
                  draggedNoteIds,
                );
                if (!rootNoteIds.length || !notebookPath) return;
                if (dropTargetsDraggedBranch(note.id, rootNoteIds)) {
                  setStatusMessage("A note cannot be dropped into its own subtree.");
                  return;
                }

                const rect = event.currentTarget.getBoundingClientRect();
                const placement = getTreeDropPlacement(
                  event.clientY,
                  rect.top,
                  rect.height,
                );
                const copy = event.ctrlKey || event.metaKey;
                if (placement === "inside") {
                  setCollapsedNoteIds((current) => {
                    if (!current.has(note.id)) return current;
                    const next = new Set(current);
                    next.delete(note.id);
                    return next;
                  });
                  const children = notes
                    .filter((item) => item.parentId === note.id)
                    .filter((item) => copy || !rootNoteIds.includes(item.id))
                    .sort((left, right) => left.sortOrder - right.sortOrder);
                  void runTreeDrop(rootNoteIds, note.id, children.length, copy);
                  return;
                }

                const siblings = notes
                  .filter((item) => item.parentId === note.parentId)
                  .sort((left, right) => left.sortOrder - right.sortOrder)
                  .filter((item) => copy || !rootNoteIds.includes(item.id));
                let index = siblings.findIndex((item) => item.id === note.id);
                if (index < 0) return;
                if (placement === "after") index += 1;
                void runTreeDrop(rootNoteIds, note.parentId, index, copy);
              }}
            >
              {hasChildren ? (
                <button
                  type="button"
                  className="tree-disclosure"
                  aria-label={`${collapsed ? "Expand" : "Collapse"} ${
                    (activeNoteId === note.id ? noteTitle : note.title) || "New note"
                  }`}
                  aria-expanded={!collapsed}
                  onClick={() =>
                    setCollapsedNoteIds((current) => {
                      const next = new Set(current);
                      if (next.has(note.id)) next.delete(note.id);
                      else next.add(note.id);
                      return next;
                    })
                  }
                >
                  {collapsed ? ">" : "v"}
                </button>
              ) : (
                <span className="tree-disclosure-spacer" aria-hidden="true" />
              )}
              <button
                type="button"
                data-note-id={note.id}
                className={`tree-note search-result${activeNoteId === note.id ? " active" : ""}${selectedTreeNoteIds.has(note.id) ? " selected" : ""}`}
                onClick={(event) => handleTreeNoteClick(note, event)}
                draggable
                onDragStart={(event) => {
                  setTreeDropIndicator(null);
                  const selectedIds = selectedTreeNoteIds.has(note.id)
                    ? Array.from(selectedTreeNoteIds)
                    : [note.id];
                  if (!selectedTreeNoteIds.has(note.id)) {
                    treeSelectionAnchorRef.current = note.id;
                    setSelectedTreeNoteIds(new Set([note.id]));
                  }
                  const rootIds = getTopLevelSelectedNoteIds(notes, selectedIds);
                  event.dataTransfer.setData(
                    TREE_NOTE_DRAG_TYPE,
                    JSON.stringify(rootIds),
                  );
                  event.dataTransfer.effectAllowed = "copyMove";
                }}
                onDragEnd={() => setTreeDropIndicator(null)}
              >
                {(activeNoteId === note.id ? noteTitle : note.title) || "New note"}
              </button>
            </div>
            {hasChildren && !collapsed && noteItems(note.id, depth + 1)}
          </div>
        );
      });

  return (
    <div className="app-shell">
      <header className="menu-bar" aria-label="Application menu">
        {menuLabels.map((label) => (
          <div className="menu" key={label}>
            <button
              className="menu-button"
              type="button"
              aria-haspopup="menu"
              aria-expanded={openMenu === label}
              onClick={() => setOpenMenu((current) => current === label ? null : label)}
            >
              {label}
            </button>
            {openMenu === label ? (
              <div className="menu-popup" role="menu">
                {menuItems[label].map((item) => (
                  <button
                    type="button"
                    role="menuitem"
                    key={item}
                    onClick={() => void handleMenuAction(item)}
                  >
                    <span>{item}</span>
                    {menuShortcuts[item] ? (
                      <span className="menu-shortcut">{menuShortcuts[item]}</span>
                    ) : null}
                  </button>
                ))}
                {label === "File" ? (
                  <>
                    <div role="separator" className="menu-separator" />
                    {recentNotebooks.map((path) => (
                      <button
                        type="button"
                        role="menuitem"
                        key={path}
                        onClick={() => {
                          setOpenMenu(null);
                          void switchNotebook(path)
                            .then(() => setStatusMessage(`Opened notebook: ${path}`))
                            .catch((error) =>
                              setStatusMessage(error instanceof Error ? error.toString() : String(error)),
                            );
                        }}
                      >
                        {path.split("\\").pop()?.split("/").pop() || path}
                      </button>
                    ))}
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        ))}
      </header>

      <div
        className="toolbar"
        role="toolbar"
        aria-label="Notebook and editor tools"
        onScroll={() => setClipboardMenuOpen(false)}
      >
        {toolbarActions.map((action) => (
          <Fragment key={action.label}>
            {action.label === "New note" ? (
              <span className="toolbar-separator" aria-hidden="true" />
            ) : null}
            {action.label === "Sibling above" ? (
              <span className="toolbar-separator" aria-hidden="true" />
            ) : null}
            {action.label === "Add note from clipboard" ? (
              <div className="toolbar-split-button" ref={clipboardComboRef}>
                <button
                  className="toolbar-button toolbar-split-main"
                  type="button"
                  title={`Paste as new ${clipboardNotePlacement} (Ctrl+Shift+V)`}
                  aria-label={`Paste as new ${clipboardNotePlacement}`}
                  disabled={!activeNoteId}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => void createNoteFromClipboard(clipboardNotePlacement)}
                >
                  <img className="toolbar-icon" src={`/icons/${action.icon}`} alt="" />
                  <span className="sr-only">
                    Paste as new {clipboardNotePlacement}
                  </span>
                </button>
                <button
                  className="toolbar-button toolbar-split-toggle"
                  type="button"
                  title="Choose paste destination"
                  aria-label="Choose paste destination"
                  aria-haspopup="menu"
                  aria-expanded={clipboardMenuOpen}
                  disabled={!activeNoteId}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={(event) => {
                    if (clipboardMenuOpen) {
                      setClipboardMenuOpen(false);
                      return;
                    }
                    const bounds = event.currentTarget.getBoundingClientRect();
                    const menuWidth = 230;
                    setClipboardMenuPosition({
                      top: bounds.bottom + 2,
                      left: Math.max(
                        8,
                        Math.min(bounds.left, window.innerWidth - menuWidth - 8),
                      ),
                    });
                    setClipboardMenuOpen(true);
                  }}
                >
                  <span className="toolbar-dropdown-chevron" aria-hidden="true" />
                </button>
                {clipboardMenuOpen ? (
                  <div
                    className="toolbar-dropdown-menu"
                    role="menu"
                    aria-label="Paste as new note"
                    style={{
                      top: clipboardMenuPosition.top,
                      left: clipboardMenuPosition.left,
                    }}
                  >
                    {(["sibling", "child"] as const).map((placement) => (
                      <button
                        key={placement}
                        type="button"
                        role="menuitemradio"
                        aria-checked={clipboardNotePlacement === placement}
                        onClick={() => {
                          setClipboardNotePlacement(placement);
                          setClipboardMenuOpen(false);
                          void createNoteFromClipboard(placement);
                        }}
                      >
                        <span>Paste as new {placement}</span>
                        {clipboardNotePlacement === placement ? (
                          <span aria-hidden="true">✓</span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : (
              <button
                className="toolbar-button"
                type="button"
                title={
                  action.shortcut
                    ? `${action.label} (${action.shortcut})`
                    : action.label
                }
                disabled={action.disabled}
                onClick={() => {
                  if (
                    action.label === "New notebook" ||
                    action.label === "Open notebook"
                  ) {
                    void handleNotebookAction(action.label);
                  }
                  if (action.label === "New note") {
                    void createRootOrChild(false);
                  }
                  if (action.label === "New child") {
                    void createRootOrChild(true);
                  }
                  if (action.label === "Sibling above") {
                    void createSibling(-1);
                  }
                  if (action.label === "Sibling below") {
                    void createSibling(1);
                  }
                  if (action.label === "Move up") {
                    void runHierarchyAction("move note up", (path, id) =>
                      moveNote(path, id, -1),
                    );
                  }
                  if (action.label === "Move down") {
                    void runHierarchyAction("move note down", (path, id) =>
                      moveNote(path, id, 1),
                    );
                  }
                  if (action.label === "Indent") {
                    void runHierarchyAction("indent note", indentNote);
                  }
                  if (action.label === "Outdent") {
                    void runHierarchyAction("outdent note", outdentNote);
                  }
                  if (action.label === "Delete") {
                    void deleteActiveNote();
                  }
                  if (action.label === "Export notebook") {
                    void handleExport();
                  }
                  if (action.label === "Restore notebook") {
                    void handleRestore();
                  }
                  if (action.label === "Attach") {
                    void handleAttach();
                  }
                }}
              >
                <img className="toolbar-icon" src={`/icons/${action.icon}`} alt="" />
                <span className="sr-only">{action.label}</span>
              </button>
            )}
          </Fragment>
        ))}
        {activeNoteId ? (
          <>
            <span className="toolbar-separator" aria-hidden="true" />
            <button
              type="button"
              className="toolbar-button"
              title="Cut selected text"
              aria-label="Cut selected text"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void cutEditorSelection()}
            >
              <img className="toolbar-icon" src="/icons/cut.svg" alt="" />
            </button>
            <button
              type="button"
              className="toolbar-button"
              title="Copy selected text"
              aria-label="Copy selected text"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void copyEditorSelection()}
            >
              <img className="toolbar-icon" src="/icons/copy.svg" alt="" />
            </button>
            <button
              type="button"
              className="toolbar-button"
              title="Paste text from clipboard"
              aria-label="Paste text from clipboard"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void pasteClipboardText()}
            >
              <img className="toolbar-icon" src="/icons/paste.svg" alt="" />
            </button>
            <button type="button" className="toolbar-button" title="Undo (Ctrl+Z)" aria-label="Undo" onMouseDown={(event) => event.preventDefault()} onClick={() => moveEditorHistory(-1)}><img className="toolbar-icon" src="/icons/undo.svg" alt="" /></button>
            <button type="button" className="toolbar-button" title="Redo (Ctrl+Y)" aria-label="Redo" onMouseDown={(event) => event.preventDefault()} onClick={() => moveEditorHistory(1)}><img className="toolbar-icon" src="/icons/redo.svg" alt="" /></button>
            <span className="toolbar-separator" aria-hidden="true" />
            <button type="button" className="toolbar-button" title="Bold (Ctrl+B)" aria-label="Bold" onMouseDown={(event) => event.preventDefault()} onClick={() => applyEditorCommand("bold")}><img className="toolbar-icon" src="/icons/bold.svg" alt="" /></button>
            <button type="button" className="toolbar-button" title="Italic (Ctrl+I)" aria-label="Italic" onMouseDown={(event) => event.preventDefault()} onClick={() => applyEditorCommand("italic")}><img className="toolbar-icon" src="/icons/italic.svg" alt="" /></button>
            <button type="button" className="toolbar-button" title="Strikethrough" aria-label="Strikethrough" onMouseDown={(event) => event.preventDefault()} onClick={() => applyEditorCommand("strikeThrough")}><img className="toolbar-icon" src="/icons/strikethrough.svg" alt="" /></button>
            <button type="button" className="toolbar-button" title="Heading 1" aria-label="Heading 1" onMouseDown={(event) => { captureVisualSelection(); event.preventDefault(); }} onClick={() => applyEditorBlock("h1")}><img className="toolbar-icon" src="/icons/heading-1.svg" alt="" /></button>
            <button type="button" className="toolbar-button" title="Heading 2" aria-label="Heading 2" onMouseDown={(event) => { captureVisualSelection(); event.preventDefault(); }} onClick={() => applyEditorBlock("h2")}><img className="toolbar-icon" src="/icons/heading-2.svg" alt="" /></button>
            <button type="button" className="toolbar-button" title="Quote" aria-label="Quote" onMouseDown={(event) => { captureVisualSelection(); event.preventDefault(); }} onClick={() => applyEditorBlock("blockquote")}><img className="toolbar-icon" src="/icons/quote.svg" alt="" /></button>
            <button type="button" className="toolbar-button" title="Bulleted list" aria-label="Bulleted list" onMouseDown={(event) => event.preventDefault()} onClick={() => applyEditorCommand("insertUnorderedList")}><img className="toolbar-icon" src="/icons/bulleted-list.svg" alt="" /></button>
            <button type="button" className="toolbar-button" title="Numbered list" aria-label="Numbered list" onMouseDown={(event) => event.preventDefault()} onClick={() => applyEditorCommand("insertOrderedList")}><img className="toolbar-icon" src="/icons/numbered-list.svg" alt="" /></button>
            <button type="button" className="toolbar-button" title="Code block" aria-label="Code block" onMouseDown={(event) => { captureVisualSelection(); event.preventDefault(); }} onClick={() => applyEditorBlock("pre")}><img className="toolbar-icon" src="/icons/code-block.svg" alt="" /></button>
            <button type="button" className="toolbar-button" title="Insert table" aria-label="Insert table" onMouseDown={(event) => event.preventDefault()} onClick={insertTable}><img className="toolbar-icon" src="/icons/table.svg" alt="" /></button>
            <button type="button" className="toolbar-button" title="Horizontal rule" aria-label="Horizontal rule" onMouseDown={(event) => event.preventDefault()} onClick={() => applyEditorCommand("insertHorizontalRule")}><img className="toolbar-icon" src="/icons/horizontal-rule.svg" alt="" /></button>
          </>
        ) : null}
        <span className="toolbar-separator" aria-hidden="true" />
        <button
          className="toolbar-button"
          type="button"
          title={navigationPanelVisible ? "Hide notebook tree" : "Show notebook tree"}
          aria-label={navigationPanelVisible ? "Hide notebook tree" : "Show notebook tree"}
          aria-pressed={navigationPanelVisible}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setNavigationPanelVisible((visible) => !visible)}
        >
          <img className="toolbar-icon" src="/icons/tree-toggle.svg" alt="" />
        </button>
        <button
          className="toolbar-button"
          type="button"
          title="Reset zoom to 100% (Ctrl+0)"
          aria-label="Reset zoom to 100%"
          onClick={resetZoom}
        >
          <img className="toolbar-icon" src="/icons/zoom-reset.svg" alt="" />
        </button>
        <button
          className="toolbar-button"
          type="button"
          aria-pressed={markdownMode}
          title={
            markdownMode
              ? "Switch to visual editor"
              : "Switch to Markdown source"
          }
          aria-label={
            markdownMode
              ? "Switch to visual editor"
              : "Switch to Markdown source"
          }
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggleMarkdownMode}
        >
          <img
            className="toolbar-icon"
            src="/icons/markdown-source.svg"
            alt=""
          />
        </button>
      </div>

      <main
        ref={workspaceRef}
        className="workspace"
        style={{
          gridTemplateColumns: navigationPanelVisible
            ? `${navigationPanelWidth}px ${NAVIGATION_RESIZER_WIDTH}px minmax(${MIN_DOCUMENT_PANEL_WIDTH}px, 1fr)`
            : "minmax(0, 1fr)",
        }}
      >
        {navigationPanelVisible ? (
          <>
        <aside className="navigation-panel" aria-label="Notebook navigation">
          <input
            ref={searchRef}
            className="search-input"
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.currentTarget.value)}
            placeholder="Search notes..."
            aria-label="Search notes"
            spellCheck={false}
            autoComplete="off"
          />
          <div
            className="tree-placeholder"
            onDragOver={(event) => {
              const types = Array.from(event.dataTransfer.types);
              const isNoteDrag = types.includes(TREE_NOTE_DRAG_TYPE);
              const isTextDrag = hasExternalTreeTextDrag(types);
              if (!isNoteDrag && !isTextDrag) {
                return;
              }
              event.preventDefault();
              event.dataTransfer.dropEffect = isTextDrag
                ? "copy"
                : event.ctrlKey || event.metaKey
                  ? "copy"
                  : "move";
              setTreeDropIndicator((current) =>
                current?.type === "root-end"
                  ? current
                  : { type: "root-end" },
              );
            }}
            onDragLeave={(event) => {
              if (
                event.relatedTarget instanceof Node &&
                event.currentTarget.contains(event.relatedTarget)
              ) {
                return;
              }
              setTreeDropIndicator(null);
            }}
            onDrop={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setTreeDropIndicator(null);
              if (
                hasExternalTreeTextDrag(event.dataTransfer.types) &&
                !Array.from(event.dataTransfer.types).includes(
                  TREE_NOTE_DRAG_TYPE,
                )
              ) {
                const rootIndex = notes.filter(
                  (item) => item.parentId === null,
                ).length;
                void createNoteFromTreeTextDrop(event, null, rootIndex);
                return;
              }
              const draggedNoteIds = parseTreeNoteDragData(
                event.dataTransfer.getData(TREE_NOTE_DRAG_TYPE),
              );
              if (!draggedNoteIds) {
                setStatusMessage("Could not read the dragged note selection.");
                return;
              }
              const rootNoteIds = getTopLevelSelectedNoteIds(
                notes,
                draggedNoteIds,
              );
              if (!rootNoteIds.length || !notebookPath) return;
              const copy = event.ctrlKey || event.metaKey;
              const index = notes.filter(
                (item) =>
                  item.parentId === null &&
                  (copy || !rootNoteIds.includes(item.id)),
              ).length;
              void runTreeDrop(rootNoteIds, null, index, copy);
            }}
          >
            {searchQuery ? (
              searchResults.length ? (
                searchResults.map((note) => (
                  <button
                    type="button"
                    className={`tree-note search-result ${activeNoteId === note.id ? "active" : ""}`}
                    key={note.id}
                    onClick={() => selectNote(note)}
                  >
                    {note.title || "New note"}
                  </button>
                ))
              ) : (
                <p>No matches</p>
              )
            ) : (
              notes.length ? noteItems(null) : <p>No notebook opened</p>
            )}
            {treeDropIndicator?.type === "root-end" ? (
              <div className="tree-root-drop-indicator" aria-hidden="true" />
            ) : null}
          </div>
        </aside>
        <div
          className="navigation-resizer"
          role="separator"
          aria-label="Resize notebook navigation panel"
          aria-orientation="vertical"
          aria-valuemin={MIN_NAVIGATION_PANEL_WIDTH}
          aria-valuemax={getMaximumNavigationPanelWidth()}
          aria-valuenow={navigationPanelWidth}
          tabIndex={0}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
            const workspace = workspaceRef.current;
            if (!workspace) return;
            resizeNavigationPanel(
              event.clientX - workspace.getBoundingClientRect().left,
            );
          }}
          onKeyDown={(event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            resizeNavigationPanel(
              navigationPanelWidth + (event.key === "ArrowRight" ? 16 : -16),
            );
          }}
        />
          </>
        ) : null}

        <section className="document-panel" aria-label="Active note">
          <input
            ref={titleRef}
            className="title-input"
            type="text"
            placeholder={activeNoteId ? "New note" : "Note title"}
            aria-label="Note title"
            value={noteTitle}
            onChange={(event) => setNoteTitle(event.currentTarget.value)}
            onBlur={saveCurrentNoteOnBlur}
            disabled={!activeNoteId}
            spellCheck={false}
            autoComplete="off"
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                visualEditorRef.current?.focus();
              }
              if (event.key === "Tab") {
                event.preventDefault();
                if (event.shiftKey) {
                  document.querySelector<HTMLButtonElement>(".tree-note.active")?.focus();
                } else {
                  visualEditorRef.current?.focus();
                }
              }
            }}
          />

          <div className="editor-shell">
            {markdownMode ? (
              <textarea
                ref={sourceEditorRef}
                className="source-editor"
                style={{ zoom: editorZoom }}
                placeholder="Markdown source"
                aria-label="Markdown source"
                value={noteMarkdown}
                onChange={(event) => setNoteMarkdown(event.currentTarget.value)}
                onBlur={saveCurrentNoteOnBlur}
                onKeyDown={handleSourceEditorKeyDown}
                onWheel={handleEditorZoomWheel}
                onDragEnter={() => setFileDragOverEditor(true)}
                onDragLeave={(event) => {
                  if (
                    event.relatedTarget instanceof Node &&
                    event.currentTarget.contains(event.relatedTarget)
                  ) {
                    return;
                  }
                  setFileDragOverEditor(false);
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "copy";
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  setFileDragOverEditor(false);
                  const source = event.currentTarget;
                  const files = Array.from(event.dataTransfer.files);
                  if (hasFileDrop(event.dataTransfer.types) || files.length > 0) {
                    if (files.length === 0) {
                      setStatusMessage("The dropped files could not be read.");
                      return;
                    }
                    enqueueFileDrop(files, source, {
                      x: event.clientX,
                      y: event.clientY,
                    });
                    return;
                  }
                  if (!canAcceptTextDrop(event.dataTransfer.types)) return;
                  const richHtml = sanitizeRichHtml(
                    event.dataTransfer.getData("text/html"),
                  );
                  const text = richHtml
                    ? htmlToMarkdown(richHtml)
                    : readDroppedPlainText(event.dataTransfer);
                  if (text === "") {
                    setStatusMessage("The dropped item did not contain readable text.");
                    return;
                  }
                  const start = source.selectionStart;
                  const end = source.selectionEnd;
                  const insertion = insertDroppedPlainText(
                    noteMarkdown,
                    start,
                    end,
                    text,
                  );
                  setNoteMarkdown(insertion.content);
                  requestAnimationFrame(() => {
                    source.focus();
                    source.setSelectionRange(insertion.caret, insertion.caret);
                  });
                }}
                onPaste={(event) => {
                  const html = sanitizeRichHtml(
                    event.clipboardData.getData("text/html"),
                  );
                  const plainText = event.clipboardData.getData("text/plain");
                  const markdown = (html ? htmlToMarkdown(html) : "") || plainText;
                  if (!markdown) return;
                  event.preventDefault();
                  if (!noteMarkdown.trim()) {
                    const title = titleFromFirstLine(markdown);
                    if (title) setNoteTitle(title);
                  }
                  const source = event.currentTarget;
                  const insertion = insertDroppedPlainText(
                    noteMarkdown,
                    source.selectionStart,
                    source.selectionEnd,
                    markdown,
                  );
                  setNoteMarkdown(insertion.content);
                  requestAnimationFrame(() => {
                    source.focus();
                    source.setSelectionRange(insertion.caret, insertion.caret);
                  });
                }}
                disabled={!activeNoteId}
                spellCheck={false}
                autoComplete="off"
              />
            ) : (
              <div
                ref={visualEditorRef}
                className="visual-editor"
                style={{ zoom: editorZoom }}
                contentEditable={Boolean(activeNoteId)}
                aria-label="Note editor"
                suppressContentEditableWarning
                onBlur={saveCurrentNoteOnBlur}
                onClick={copyCodeBlock}
                onKeyDown={handleVisualEditorKeyDown}
                onWheel={handleEditorZoomWheel}
                onKeyUp={captureVisualSelection}
                onMouseUp={captureVisualSelection}
                onPointerDown={handleVisualPointerDown}
                onPointerMove={handleVisualPointerMove}
                onPointerUp={handleVisualPointerUp}
                onPointerCancel={handleVisualPointerUp}
                onDragEnter={() => setFileDragOverEditor(true)}
                onDragLeave={(event) => {
                  if (
                    event.relatedTarget instanceof Node &&
                    event.currentTarget.contains(event.relatedTarget)
                  ) {
                    return;
                  }
                  setFileDragOverEditor(false);
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "copy";
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  setFileDragOverEditor(false);
                  const editor = event.currentTarget;
                  const files = Array.from(event.dataTransfer.files);
                  if (hasFileDrop(event.dataTransfer.types) || files.length > 0) {
                    if (files.length === 0) {
                      setStatusMessage("The dropped files could not be read.");
                      return;
                    }
                    enqueueFileDrop(files, editor, {
                      x: event.clientX,
                      y: event.clientY,
                    });
                    return;
                  }
                  if (!canAcceptTextDrop(event.dataTransfer.types)) return;
                  const richHtml = sanitizeRichHtml(
                    event.dataTransfer.getData("text/html"),
                  );
                  const text = richHtml ? "" : readDroppedPlainText(event.dataTransfer);
                  if (!richHtml && text === "") {
                    setStatusMessage("The dropped item did not contain readable text.");
                    return;
                  }
                  const range = document.caretRangeFromPoint(event.clientX, event.clientY);
                  const selection = document.getSelection();
                  const dropRange =
                    range && editor.contains(range.startContainer)
                      ? range
                      : selection?.rangeCount &&
                          editor.contains(selection.anchorNode)
                        ? selection.getRangeAt(0).cloneRange()
                        : null;
                  if (!dropRange) {
                    setStatusMessage("Could not place dropped text at the editor caret.");
                    return;
                  }
                  dropRange.deleteContents();
                  editor.focus();
                  selection?.removeAllRanges();
                  selection?.addRange(dropRange);
                  if (richHtml) {
                    document.execCommand("insertHTML", false, richHtml);
                  } else {
                    const textNode = document.createTextNode(text);
                    dropRange.insertNode(textNode);
                    dropRange.setStartAfter(textNode);
                    dropRange.collapse(true);
                    selection?.removeAllRanges();
                    selection?.addRange(dropRange);
                  }
                  setNoteMarkdown(markdownWithInlineAttachmentLinks(editor.innerHTML));
                  captureVisualSelection();
                }}
                spellCheck={false}
                autoCapitalize="off"
                onPaste={(event) => {
                  event.preventDefault();
                  const html = sanitizeRichHtml(
                    event.clipboardData.getData("text/html"),
                  );
                  const text = event.clipboardData.getData("text/plain");
                  const pastedContent = (html ? htmlToMarkdown(html) : "") || text;
                  if (!html && !text) return;
                  if (!noteMarkdown.trim()) {
                    const title = titleFromFirstLine(pastedContent);
                    if (title) setNoteTitle(title);
                  }

                  visualEditorRef.current?.focus();
                  if (html) {
                    document.execCommand("insertHTML", false, html);
                  } else if (text) {
                    document.execCommand("insertText", false, text);
                  } else {
                    return;
                  }
                  if (visualEditorRef.current) {
                    setNoteMarkdown(
                      markdownWithInlineAttachmentLinks(visualEditorRef.current.innerHTML),
                    );
                  }
                }}
                onInput={(event) => {
                  setNoteMarkdown(
                    markdownWithInlineAttachmentLinks(event.currentTarget.innerHTML),
                  );
                  captureVisualSelection();
                }}
              />
            )}

            {fileDragOverEditor ? (
              <div
                className="editor-drop-overlay"
                style={{
                  bottom: attachmentsExpanded ? attachmentPanelHeight + 6 : 0,
                }}
                aria-live="polite"
              >
                  Drop files or text here
              </div>
            ) : null}

            {attachmentsExpanded ? (
              <>
              <div
                className="attachment-resizer"
                role="separator"
                aria-label="Resize attachments panel"
                aria-orientation="horizontal"
                aria-valuemin={100}
                aria-valuemax={Math.round(window.innerHeight * 0.6)}
                aria-valuenow={attachmentPanelHeight}
                tabIndex={0}
                onPointerDown={handleAttachmentResizeStart}
                onPointerMove={handleAttachmentResizeMove}
                onPointerUp={handleAttachmentResizeEnd}
                onPointerCancel={handleAttachmentResizeEnd}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                  event.preventDefault();
                  const direction = event.key === "ArrowUp" ? 1 : -1;
                  setAttachmentPanelHeight((height) =>
                    Math.max(
                      100,
                      Math.min(
                        Math.round(window.innerHeight * 0.6),
                        height + direction * 20,
                      ),
                    ),
                  );
                }}
              />
              <section
                className="attachment-panel"
                aria-label="Current note attachments"
                style={{ height: attachmentPanelHeight, flexBasis: attachmentPanelHeight }}
              >
                <div className="attachment-header">
                  <span>Current note attachments</span>
                  <button
                    type="button"
                    disabled={
                      !attachments.length ||
                      Boolean(aiOperation) ||
                      ollamaSetupBusy
                    }
                    onClick={askAllAttachments}
                  >
                    Ask all
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    title="Minimize attachments panel"
                    aria-label="Minimize attachments panel"
                    onClick={() => setAttachmentsExpanded(false)}
                  >
                    <img src="/icons/horizontal-rule.svg" alt="" />
                  </button>
                </div>
                <div className="attachment-list">
                  {attachments.length ? (
                    attachments.map((attachment) => {
                      const summaries = isRecord(noteMetadata.attachment_summaries)
                        ? noteMetadata.attachment_summaries
                        : {};
                      const savedSummary = summaries[attachment.storedName];
                      return (
                      <div className="attachment-entry" key={attachment.id}>
                        <div className="attachment-row">
                        <button
                          type="button"
                          className="attachment-item"
                          title={`Preview ${attachment.originalName}`}
                          aria-label={`Preview ${attachment.originalName}`}
                          onClick={() => void openAttachmentPreview(attachment)}
                        >
                          <img src="/icons/attach.svg" alt="" />
                          <span>{attachment.originalName}</span>
                        </button>
                        <button
                          type="button"
                          className="icon-button"
                          title={`Open ${attachment.originalName} externally`}
                          aria-label={`Open ${attachment.originalName} externally`}
                          onClick={() => void openAttachment(attachment)}
                        >
                          <img src="/icons/notebook-open.svg" alt="" />
                        </button>
                        <button type="button" className="icon-button" disabled={Boolean(aiOperation) || ollamaSetupBusy} title={`Summarize ${attachment.originalName}`} aria-label={`Summarize ${attachment.originalName}`} onClick={() => void summarizeSelectedAttachment(attachment)}>
                          <img src="/icons/markdown-source.svg" alt="" />
                        </button>
                        <button type="button" className="icon-button" disabled={Boolean(aiOperation) || ollamaSetupBusy} title={`Ask about ${attachment.originalName}`} aria-label={`Ask about ${attachment.originalName}`} onClick={() => void askSelectedAttachment(attachment)}>
                          <img src="/icons/attach.svg" alt="" />
                        </button>
                        <button
                          type="button"
                          className="icon-button"
                          disabled={Boolean(aiOperation) || ollamaSetupBusy}
                          title={`Transcribe ${attachment.originalName}`}
                          aria-label={`Transcribe ${attachment.originalName}`}
                          onClick={() => void transcribeSelectedAttachment(attachment)}
                        >
                          <img src="/icons/markdown-source.svg" alt="" />
                        </button>
                        </div>
                        {typeof savedSummary === "string" && savedSummary ? (
                          <p className="attachment-summary">
                            <strong>Summary — {attachment.originalName}:</strong>{" "}
                            {savedSummary}
                          </p>
                        ) : null}
                      </div>
                      );
                    })
                  ) : (
                    <span>No attachments</span>
                  )}
                </div>
              </section>
              </>
            ) : (
              <button
                className="restore-attachments"
                type="button"
                title="Restore attachments panel"
                aria-label="Restore attachments panel"
                onClick={() => setAttachmentsExpanded(true)}
              >
                <img src="/icons/attach.svg" alt="" />
              </button>
            )}
          </div>

        </section>
      </main>

      <footer className="status-bar" role="status" aria-live="polite">
        <span className="status-message">
          {aiOperation?.progressMessage ?? statusMessage}
        </span>
        {aiOperation?.progressStage === "generating" &&
        aiOperation.total > 0 ? (
          <progress
            value={aiOperation.completed}
            max={aiOperation.total}
            aria-label="AI operation progress"
          />
        ) : null}
        {aiOperation?.canCancel && !attachmentQuestionOpen ? (
          <button
            className="status-cancel"
            type="button"
            disabled={aiOperation.cancelRequested}
            onClick={() => void requestAiCancellation()}
          >
            {aiOperation.cancelRequested ? "Cancelling..." : "Cancel"}
          </button>
        ) : null}
      </footer>
      {previewTarget ? (
        <div
          className="dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeAttachmentPreview();
            }
          }}
        >
          <section
            className="attachment-preview-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="attachment-preview-title"
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                closeAttachmentPreview();
              }
            }}
          >
            <header className="attachment-preview-header">
              <h2 id="attachment-preview-title">
                {previewTarget.attachment.originalName}
              </h2>
              <button
                type="button"
                className="icon-button"
                title="Close preview"
                aria-label="Close preview"
                autoFocus
                onClick={() => {
                  closeAttachmentPreview();
                }}
              >
                <img src="/icons/delete.svg" alt="" />
              </button>
            </header>
            <div className="attachment-preview-content">
              {previewLoading ? <p>Loading preview...</p> : null}
              {previewError ? (
                <p className="attachment-preview-error" role="alert">
                  Preview unavailable: {previewError}
                </p>
              ) : null}
              {attachmentPreview?.kind === "text" ? (
                <pre className="text-preview">{attachmentPreview.text}</pre>
              ) : null}
              {attachmentPreview?.kind === "markdown" ? (
                <article
                  className="markdown-preview"
                  dangerouslySetInnerHTML={{
                    __html: markdownToHtml(attachmentPreview.text ?? ""),
                  }}
                />
              ) : null}
              {attachmentPreview?.kind === "csv" ? (
                <div className="csv-preview">
                  <table>
                    <thead>
                      <tr>
                        {(attachmentPreview.rows?.[0] ?? []).map((value, index) => (
                          <th key={`header-${index}`}>{value}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {(attachmentPreview.rows ?? []).slice(1).map((row, rowIndex) => (
                        <tr key={`row-${rowIndex}`}>
                          {row.map((value, columnIndex) => (
                            <td key={`cell-${rowIndex}-${columnIndex}`}>{value}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!attachmentPreview.rows?.length ? <p>CSV file is empty.</p> : null}
                </div>
              ) : null}
              {attachmentPreview?.kind === "pdf" &&
              attachmentPreview.dataBase64 ? (
                <iframe
                  className="pdf-preview"
                  title={`PDF preview: ${previewTarget.attachment.originalName}`}
                  src={previewObjectUrl ?? undefined}
                />
              ) : null}
              {attachmentPreview?.kind === "image" &&
              attachmentPreview.dataBase64 ? (
                <img
                  className="attachment-image-preview"
                  alt={previewTarget.attachment.originalName}
                  src={previewObjectUrl ?? undefined}
                />
              ) : null}
              {attachmentPreview?.kind === "audio" &&
              attachmentPreview.dataBase64 ? (
                <>
                  {audioPreviewFailed ? (
                    <p className="attachment-preview-error" role="alert">
                      This audio format could not be played here. Open it with the system app instead.
                    </p>
                  ) : null}
                  <audio
                    className="audio-preview"
                    controls
                    preload="metadata"
                    onError={() => setAudioPreviewFailed(true)}
                    src={previewObjectUrl ?? undefined}
                  />
                </>
              ) : null}
              {attachmentPreview?.kind === "video" &&
              attachmentPreview.dataBase64 ? (
                <>
                  {videoPreviewFailed ? (
                    <p className="attachment-preview-error" role="alert">
                      This video could not be played here. Open it externally instead.
                    </p>
                  ) : null}
                  <video
                    className="video-preview"
                    controls
                    onError={() => setVideoPreviewFailed(true)}
                    src={previewObjectUrl ?? undefined}
                  />
                </>
              ) : null}
              {attachmentPreview?.truncated ? (
                <p className="preview-truncated" role="status">
                  {attachmentPreview.kind === "csv"
                    ? "CSV preview is limited to 100 rows, 50 columns, and 4096 characters per field."
                    : "Text and Markdown previews are limited to 50,000 characters."}
                </p>
              ) : null}
            </div>
            <div className="dialog-actions">
              <button
                type="button"
                onClick={() => {
                  const target = previewTarget;
                  void openAttachmentExternally(
                    target.notebookPath,
                    target.noteId,
                    target.attachment.storedName,
                  )
                    .catch((error) =>
                      setStatusMessage(
                        error instanceof Error ? error.toString() : String(error),
                      ),
                    );
                }}
              >
                Open externally
              </button>
              <button
                type="button"
                onClick={() => {
                  closeAttachmentPreview();
                }}
              >
                Close
              </button>
            </div>
          </section>
        </div>
      ) : null}
      {attachmentQuestionOpen ? (
        <div
          className="dialog-backdrop"
          onMouseDown={(event) => {
            if (
              event.target === event.currentTarget &&
              !aiOperation &&
              !ollamaSetupBusy
            ) {
              setAttachmentQuestionOpen(false);
            }
          }}
        >
          <form
            className="ai-question-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="attachment-question-title"
            onSubmit={(event) => void submitAttachmentQuestion(event)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !aiOperation && !ollamaSetupBusy) {
                setAttachmentQuestionOpen(false);
              }
            }}
          >
            <h2 id="attachment-question-title">
              Ask {attachmentQuestionScope?.label ?? "attachments"}
            </h2>
            <label>
              Question
              <textarea
                autoFocus
                required
                rows={3}
                value={attachmentQuestion}
                disabled={Boolean(aiOperation) || ollamaSetupBusy}
                onChange={(event) =>
                  setAttachmentQuestion(event.currentTarget.value)
                }
              />
            </label>
            {aiOperation ? (
              <div className="ai-operation-progress" role="status">
                <span>{aiOperation.progressMessage}</span>
                {aiOperation.progressStage === "extracting" &&
                aiOperation.total > 0 ? (
                  <progress
                    value={aiOperation.completed}
                    max={aiOperation.total}
                  />
                ) : aiOperation.progressStage === "generating" ? (
                  <progress />
                ) : null}
              </div>
            ) : null}
            {attachmentQuestionError ? (
              <p className="attachment-preview-error" role="alert">
                {attachmentQuestionError}
              </p>
            ) : null}
            {attachmentAnswer ? (
              <div className="ai-answer-result">
                <p>{attachmentAnswer.answer}</p>
                {attachmentAnswer.sources.length ? (
                  <div>
                    <strong>Sources</strong>
                    <ul>
                      {attachmentAnswer.sources.map((source) => (
                        <li key={source.attachmentName}>
                          {source.attachmentName}: {source.locations.join(", ")}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {attachmentAnswer.warnings.length ? (
                  <div className="ai-answer-warnings" role="status">
                    <strong>Some attachments were not fully available:</strong>
                    <ul>
                      {attachmentAnswer.warnings.map((warning, index) => (
                        <li key={`${warning.attachmentName}-${index}`}>
                          {warning.attachmentName}: {warning.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="dialog-actions">
              {aiOperation?.canCancel ? (
                <button
                  type="button"
                  disabled={aiOperation.cancelRequested}
                  onClick={() => void requestAiCancellation()}
                >
                  {aiOperation.cancelRequested ? "Cancelling..." : "Cancel work"}
                </button>
              ) : null}
              <button
                type="button"
                disabled={Boolean(aiOperation) || ollamaSetupBusy}
                onClick={() => setAttachmentQuestionOpen(false)}
              >
                Close
              </button>
              <button
                type="submit"
                disabled={Boolean(aiOperation) || ollamaSetupBusy}
              >
                {aiOperation
                  ? "Working..."
                  : ollamaSetupBusy
                    ? "Checking model..."
                    : "Ask"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
      {tableDialogOpen ? (
        <div
          className="dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeTableDialog();
          }}
        >
          <form
            className="table-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="table-dialog-title"
            onSubmit={(event) => {
              event.preventDefault();
              confirmInsertTable();
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") closeTableDialog();
            }}
          >
            <h2 id="table-dialog-title">Insert table</h2>
            <label>
              Columns
              <input
                type="number"
                min="1"
                max="50"
                required
                autoFocus
                value={tableColumns}
                onChange={(event) => setTableColumns(event.currentTarget.value)}
              />
            </label>
            <label>
              Data rows
              <input
                type="number"
                min="0"
                max="500"
                required
                value={tableRows}
                onChange={(event) => setTableRows(event.currentTarget.value)}
              />
            </label>
            <div className="dialog-actions">
              <button type="button" onClick={closeTableDialog}>
                Cancel
              </button>
              <button type="submit">Insert</button>
            </div>
          </form>
        </div>
      ) : null}
      {informationDialog ? (
        <div
          className="dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setInformationDialog(null);
            }
          }}
        >
          <section
            className="information-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="information-dialog-title"
          >
            {informationDialog === "about" ? (
              <>
                <h2 id="information-dialog-title">About XreePad</h2>
                <p className="about-title">XreePad {packageInfo.version}</p>
                <p>Copyright © Aksan</p>
                <p>
                  Licensed under the GNU General Public License, version 3
                  (GPL-3.0-only).
                </p>
                <p>
                  This program comes with ABSOLUTELY NO WARRANTY. This is free
                  software, and you may redistribute it under the terms of
                  GPLv3.
                </p>
                <div className="dialog-actions">
                  <button type="button" onClick={() => void showLicenseText()}>
                    View License
                  </button>
                  <button
                    type="button"
                    onClick={() => setInformationDialog("third-party")}
                  >
                    Third-Party Licenses
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void openExternalUrl(
                        "https://github.com/aksan-kurdin/xreepad",
                      )
                    }
                  >
                    Source Code
                  </button>
                  <button type="button" onClick={() => setInformationDialog(null)}>
                    Close
                  </button>
                </div>
              </>
            ) : informationDialog === "license" ? (
              <>
                <h2 id="information-dialog-title">
                  GNU General Public License v3
                </h2>
                {licenseLoading ? <p role="status">Loading license...</p> : null}
                {licenseError ? (
                  <p className="attachment-preview-error" role="alert">
                    {licenseError}
                  </p>
                ) : null}
                <pre className="license-text">{licenseText}</pre>
                <div className="dialog-actions">
                  <button type="button" onClick={() => setInformationDialog("about")}>
                    Back
                  </button>
                  <button type="button" onClick={() => setInformationDialog(null)}>
                    Close
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2 id="information-dialog-title">Third-Party Licenses</h2>
                <p>License information for direct dependencies:</p>
                <ul className="third-party-license-list">
                  {[
                    ["Tauri APIs and plugins (MIT / Apache-2.0)", "https://github.com/tauri-apps/tauri/blob/dev/LICENSE_MIT"],
                    ["React and React DOM (MIT)", "https://github.com/facebook/react/blob/main/LICENSE"],
                    ["Markdown-it (MIT)", "https://github.com/markdown-it/markdown-it/blob/master/LICENSE"],
                    ["Turndown (MIT)", "https://github.com/mixmark-io/turndown/blob/master/LICENSE"],
                  ].map(([name, url]) => (
                    <li key={name}>
                      <button
                        type="button"
                        className="text-link-button"
                        onClick={() => void openExternalUrl(url)}
                      >
                        {name}
                      </button>
                    </li>
                  ))}
                </ul>
                <p>Transitive dependencies may include additional notices.</p>
                <div className="dialog-actions">
                  <button type="button" onClick={() => setInformationDialog("about")}>
                    Back
                  </button>
                  <button type="button" onClick={() => setInformationDialog(null)}>
                    Close
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      ) : null}
      {preferencesOpen ? (
        <div
          className="dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !preferencesSaving) {
              setPreferencesOpen(false);
            }
          }}
        >
          <form
            className="preferences-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="preferences-dialog-title"
            onSubmit={(event) => {
              event.preventDefault();
              void savePreferences();
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !preferencesSaving) {
                setPreferencesOpen(false);
              }
            }}
          >
            <h2 id="preferences-dialog-title">AI preferences</h2>
            <label>
              Ollama URL (HTTP loopback URL with port)
              <input
                type="url"
                required
                autoFocus
                value={ollamaUrl}
                onChange={(event) => setOllamaUrl(event.currentTarget.value)}
              />
            </label>
            <label>
              Ollama model
              <select
                required
                value={ollamaModel}
                onChange={(event) => setOllamaModel(event.currentTarget.value)}
              >
                <option value="">Select an installed model</option>
                {ollamaModels.map((model) => (
                  <option key={model} value={model}>{model}</option>
                ))}
              </select>
            </label>
            <button type="button" onClick={() => void discoverOllamaModels()}>
              Discover installed Ollama models
            </button>
            <label>
              Whisper model
              <select
                value={whisperModel}
                onChange={(event) => setWhisperModel(event.currentTarget.value)}
              >
                {["tiny", "base", "small", "medium", "large-v3"].map((model) => (
                  <option key={model} value={model}>{model}</option>
                ))}
              </select>
            </label>
            <label>
              Whisper language (auto or language code)
              <input
                list="whisper-language-list"
                required
                value={whisperLanguage}
                onChange={(event) => setWhisperLanguage(event.currentTarget.value)}
              />
              <datalist id="whisper-language-list">
                <option value="auto" />
                {whisperLanguages.map((language) => (
                  <option key={language} value={language} />
                ))}
              </datalist>
            </label>
            <label>
              OCR language code(s), joined with '+'
              <input
                list="tesseract-language-list"
                required
                value={ocrLanguage}
                onChange={(event) => setOcrLanguage(event.currentTarget.value)}
              />
              <datalist id="tesseract-language-list">
                {tesseractLanguages.map((language) => (
                  <option key={language} value={language} />
                ))}
              </datalist>
            </label>
            <button type="button" onClick={() => void discoverPreferenceOptions()}>
              Discover OCR and Whisper languages
            </button>
            {languageDiscoveryMessage ? (
              <p className="preferences-help" role="status">{languageDiscoveryMessage}</p>
            ) : null}
            {preferencesError ? (
              <p className="attachment-preview-error" role="alert">{preferencesError}</p>
            ) : null}
            <div className="dialog-actions">
              <button
                type="button"
                disabled={preferencesSaving}
                onClick={() => setPreferencesOpen(false)}
              >
                Cancel
              </button>
              <button type="submit" disabled={preferencesSaving}>
                {preferencesSaving ? "Saving..." : "Save"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
      {modelSelectionOpen ? (
        <div
          className="dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) cancelOllamaModelChoice();
          }}
        >
          <form
            className="model-selection-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="model-selection-title"
            onSubmit={(event) => {
              event.preventDefault();
              confirmOllamaModelChoice();
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") cancelOllamaModelChoice();
            }}
          >
            <h2 id="model-selection-title">Choose an Ollama model</h2>
            <p>Select an installed local model to use for this AI action.</p>
            <label>
              Installed model
              <select
                autoFocus
                required
                value={modelSelection}
                onChange={(event) => setModelSelection(event.currentTarget.value)}
              >
                <option value="">Choose a model</option>
                {ollamaModels.map((model) => (
                  <option key={model} value={model}>{model}</option>
                ))}
              </select>
            </label>
            {modelSelectionError ? (
              <p className="attachment-preview-error" role="alert">
                {modelSelectionError}
              </p>
            ) : null}
            <div className="dialog-actions">
              <button type="button" onClick={cancelOllamaModelChoice}>
                Cancel
              </button>
              <button type="submit" disabled={!modelSelection}>
                Use model
              </button>
            </div>
          </form>
        </div>
      ) : null}
      {transcript ? (
        <div
          className="dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setTranscript(null);
          }}
        >
          <section
            className="attachment-preview-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="transcript-dialog-title"
          >
            <header className="attachment-preview-header">
              <h2 id="transcript-dialog-title">Transcript: {transcriptTitle}</h2>
              <button
                type="button"
                className="icon-button"
                aria-label="Close transcript"
                onClick={() => setTranscript(null)}
              >
                <img src="/icons/delete.svg" alt="" />
              </button>
            </header>
            <div className="attachment-preview-content transcript-content">
              {transcript.map((segment, index) => (
                <p key={`${segment.start}-${index}`}>
                  <time>{segment.start}-{segment.end}</time> {segment.text}
                </p>
              ))}
            </div>
            <div className="dialog-actions">
              <button type="button" onClick={() => setTranscript(null)}>Close</button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}

export default App;
