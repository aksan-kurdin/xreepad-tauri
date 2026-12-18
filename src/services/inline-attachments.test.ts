// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./tauri", () => ({
  openAttachmentExternally: vi.fn().mockResolvedValue(undefined),
  previewAttachment: vi.fn(),
}));

import {
  openAttachmentExternally,
  previewAttachment,
  type AttachmentDto,
  type AttachmentPreviewDto,
} from "./tauri";
import {
  markdownWithInlineAttachmentLinks,
  renderInlineAttachmentPreviews,
  supportsAttachmentSummary,
  supportsInlinePreview,
} from "./inline-attachments";

const attachment: AttachmentDto = {
  id: "attachment-id",
  noteId: "note-id",
  storedName: "photo.png",
  originalName: "Photo.png",
  contentType: "image/png",
  fileSize: 10,
  addedAt: "now",
};

const preview = (
  kind: AttachmentPreviewDto["kind"],
): AttachmentPreviewDto => ({
  kind,
  contentType:
    kind === "image"
      ? "image/png"
      : kind === "audio"
        ? "audio/mpeg"
        : kind === "pdf"
          ? "application/pdf"
        : kind === "video"
          ? "video/mp4"
          : "text/plain",
  text: kind === "text" ? "Preview text" : null,
  rows: null,
  dataBase64:
    kind === "image" ||
    kind === "audio" ||
    kind === "video" ||
    kind === "pdf"
      ? "aGVsbG8="
      : null,
  truncated: false,
});

function render(
  node: string,
  media: AttachmentDto,
  mediaPreview: AttachmentPreviewDto,
  metadata: Record<string, unknown> = {},
) {
  const editor = document.createElement("div");
  editor.innerHTML = node;
  vi.mocked(previewAttachment).mockResolvedValue(mediaPreview);
  const onDisplayModeChange = vi.fn().mockResolvedValue(undefined);
  const onImageWidthChange = vi.fn().mockResolvedValue(undefined);
  const onGenerateSummary = vi.fn().mockResolvedValue("A short summary.");
  const cleanup = renderInlineAttachmentPreviews(
    editor,
    "notebook",
    "note-id",
    [media],
    {
      metadata,
      onDisplayModeChange,
      onImageWidthChange,
      onGenerateSummary,
      onError: vi.fn(),
    },
  );
  return {
    editor,
    cleanup,
    onDisplayModeChange,
    onImageWidthChange,
    onGenerateSummary,
  };
}

async function settleDom(): Promise<void> {
  await new Promise((resolve) => window.setTimeout(resolve, 0));
}

describe("inline attachment previews", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn().mockReturnValue("blob:test-preview"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });
  });

  it("renders image, audio, video, and document previews with ordered actions", async () => {
    const cases: Array<{
      attachment: AttachmentDto;
      kind: AttachmentPreviewDto["kind"];
      selector: string;
    }> = [
      { attachment, kind: "image", selector: "img.inline-image-preview" },
      {
        attachment: { ...attachment, storedName: "voice.mp3", contentType: "audio/mpeg" },
        kind: "audio",
        selector: "audio.inline-audio-preview",
      },
      {
        attachment: { ...attachment, storedName: "clip.mp4", contentType: "video/mp4" },
        kind: "video",
        selector: "video.inline-video-preview",
      },
      {
        attachment: { ...attachment, storedName: "report.pdf", contentType: "application/pdf" },
        kind: "pdf",
        selector: "iframe.inline-pdf-preview",
      },
      {
        attachment: { ...attachment, storedName: "notes.txt", contentType: "text/plain" },
        kind: "text",
        selector: "pre",
      },
    ];

    for (const testCase of cases) {
      const source = testCase.attachment.contentType.startsWith("image/")
        ? `<p><img src="attachments/${testCase.attachment.storedName}" alt="Label"></p>`
        : `<p><a href="attachments/${testCase.attachment.storedName}">Label</a></p>`;
      const { editor, cleanup } = render(
        source,
        testCase.attachment,
        preview(testCase.kind),
      );
      await settleDom();

      expect(editor.querySelector(testCase.selector)).not.toBeNull();
      const actions = Array.from(
        editor.querySelector(".attachment-preview-actions")?.children ?? [],
      ).map((button) => button.textContent);
      expect(actions).toEqual([
        "Open with system app",
        ...(supportsAttachmentSummary(testCase.attachment)
          ? ["Generate summary"]
          : []),
        "Hide",
      ]);
      expect(openAttachmentExternally).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it("saves hide/show state and displays the hidden filename as plain text", async () => {
    const { editor, onDisplayModeChange } = render(
      '<p><img src="attachments/photo.png" alt="Photo"></p>',
      attachment,
      preview("image"),
    );
    await settleDom();

    const hide = Array.from(editor.querySelectorAll("button")).find(
      (button) => button.textContent === "Hide",
    );
    hide?.click();
    await settleDom();

    const hidden = editor.querySelector(".hidden-inline-attachment");
    expect(onDisplayModeChange).toHaveBeenCalledWith("photo.png", "hidden");
    expect(hidden?.querySelector(".hidden-attachment-name")?.textContent).toBe(
      "Photo.png",
    );
    expect(hidden?.querySelector(".hidden-attachment-name")?.closest("a")).toBeNull();
    expect(hidden?.querySelector('[aria-label="Show inline preview"]')).not.toBeNull();

    hidden?.querySelector<HTMLButtonElement>('[aria-label="Show inline preview"]')?.click();
    await settleDom();
    expect(onDisplayModeChange).toHaveBeenLastCalledWith("photo.png", "inline");
    expect(editor.querySelector(".inline-attachment-widget")).not.toBeNull();
  });

  it("round-trips normalized hidden preview DOM as one Markdown image", async () => {
    const { editor } = render(
      '<p><img src="attachments/photo.png" alt="Photo"></p>',
      attachment,
      preview("image"),
      { attachment_display_modes: { "photo.png": "hidden" } },
    );

    expect(editor.querySelector(".hidden-inline-attachment")).not.toBeNull();
    const status = document.createElement("span");
    status.className = "attachment-preview-status";
    status.setAttribute("hidden", "");
    status.textContent = "status";
    editor.querySelector(".hidden-inline-attachment")?.append(status);
    const markdown = markdownWithInlineAttachmentLinks(editor.innerHTML);
    expect(markdown).toBe("![Photo](attachments/photo.png)");
    expect(markdown).not.toContain("Photo.png");
    expect(markdown).not.toContain("status");
  });

  it("does not offer inline controls for unsupported attachment types", () => {
    const unsupported = {
      ...attachment,
      storedName: "archive.zip",
      contentType: "application/zip",
    };
    const { editor } = render(
      '<p><a href="attachments/archive.zip">archive.zip</a></p>',
      unsupported,
      preview("text"),
    );

    expect(supportsInlinePreview(unsupported)).toBe(false);
    expect(editor.querySelector(".inline-attachment-widget")).toBeNull();
    expect(editor.querySelector(".hidden-inline-attachment")).toBeNull();
  });

  it("supports every requested audio extension", () => {
    for (const extension of [
      "aac",
      "flac",
      "m4a",
      "mp3",
      "oga",
      "ogg",
      "opus",
      "wav",
      "wma",
    ]) {
      expect(
        supportsInlinePreview({
          ...attachment,
          storedName: `voice.${extension}`,
          contentType: "audio/octet-stream",
        }),
      ).toBe(true);
    }
  });

  it("applies and persists image width without changing the Markdown image", async () => {
    const { editor, onImageWidthChange } = render(
      '<p><img src="attachments/photo.png" alt="Photo"></p>',
      attachment,
      preview("image"),
      { image_widths: { "photo.png": 360 } },
    );
    await settleDom();

    const image = editor.querySelector<HTMLImageElement>("img.inline-image-preview");
    const slider = editor.querySelector<HTMLInputElement>(
      ".attachment-image-resize input",
    );
    expect(image?.style.width).toBe("360px");
    expect(slider?.value).toBe("360");
    if (!slider) throw new Error("Image resize control was not rendered.");
    slider.value = "448";
    slider.dispatchEvent(new Event("input"));
    slider.dispatchEvent(new Event("change"));
    await settleDom();

    expect(image?.style.width).toBe("448px");
    expect(onImageWidthChange).toHaveBeenCalledWith("photo.png", 448);
    expect(markdownWithInlineAttachmentLinks(editor.innerHTML)).toBe(
      "![Photo](attachments/photo.png)",
    );
  });

  it("generates a preview summary without serializing its UI", async () => {
    const { editor, onGenerateSummary } = render(
      '<p><a href="attachments/notes.txt">Notes</a></p>',
      { ...attachment, storedName: "notes.txt", contentType: "text/plain" },
      preview("text"),
    );
    await settleDom();
    const summaryButton = Array.from(editor.querySelectorAll("button")).find(
      (button) => button.textContent === "Generate summary",
    );
    summaryButton?.click();
    await settleDom();

    expect(onGenerateSummary).toHaveBeenCalledOnce();
    expect(editor.querySelector(".attachment-summary")?.textContent).toBe(
      "A short summary.",
    );
    expect(markdownWithInlineAttachmentLinks(editor.innerHTML)).toBe(
      "[Notes](attachments/notes.txt)",
    );
  });

  it("shows a playback fallback and opens audio only after an explicit click", async () => {
    const audioAttachment = {
      ...attachment,
      storedName: "voice.mp3",
      contentType: "audio/mpeg",
    };
    const { editor } = render(
      '<p><a href="attachments/voice.mp3">Voice</a></p>',
      audioAttachment,
      preview("audio"),
    );
    await settleDom();
    expect(openAttachmentExternally).not.toHaveBeenCalled();

    editor.querySelector("audio")?.dispatchEvent(new Event("error"));
    expect(editor.textContent).toContain(
      "This audio format cannot be played here.",
    );
    editor
      .querySelector<HTMLButtonElement>(".attachment-preview-actions button")
      ?.click();
    await settleDom();
    expect(openAttachmentExternally).toHaveBeenCalledWith(
      "notebook",
      "note-id",
      "voice.mp3",
    );
  });
});
