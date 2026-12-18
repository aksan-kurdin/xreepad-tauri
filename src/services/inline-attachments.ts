import {
  openAttachmentExternally,
  previewAttachment,
  type AttachmentDto,
  type AttachmentPreviewDto,
} from "./tauri";
import { htmlToMarkdown, markdownToHtml } from "./markdown";
import { isRecord, type AttachmentDisplayMode } from "./metadata";

const INLINE_EXTENSIONS = new Set([
  "pdf",
  "txt",
  "csv",
  "md",
  "markdown",
  "mp4",
  "m4v",
  "webm",
  "ogv",
  "mov",
  "mkv",
  "avi",
  "aac",
  "flac",
  "m4a",
  "mp3",
  "oga",
  "ogg",
  "opus",
  "wav",
  "wma",
]);

const SUMMARY_EXTENSIONS = new Set([
  ...INLINE_EXTENSIONS,
]);

type InlineAttachmentOptions = {
  metadata: Record<string, unknown>;
  onDisplayModeChange: (
    storedName: string,
    mode: AttachmentDisplayMode,
  ) => Promise<void>;
  onImageWidthChange: (storedName: string, width: number) => Promise<void>;
  onGenerateSummary: (attachment: AttachmentDto) => Promise<string | null>;
  onError: (message: string) => void;
};

function extensionOf(name: string): string {
  return name.split(".").pop()?.toLowerCase() ?? "";
}

export function supportsInlinePreview(attachment: AttachmentDto): boolean {
  return (
    attachment.contentType.startsWith("image/") ||
    attachment.contentType.startsWith("audio/") ||
    INLINE_EXTENSIONS.has(extensionOf(attachment.storedName))
  );
}

export function supportsAttachmentSummary(attachment: AttachmentDto): boolean {
  return (
    SUMMARY_EXTENSIONS.has(extensionOf(attachment.storedName)) ||
    attachment.contentType.startsWith("audio/")
  );
}

export function base64ToBlobUrl(dataBase64: string, contentType: string): string {
  const binary = atob(dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return URL.createObjectURL(new Blob([bytes], { type: contentType }));
}

function makePreviewContent(
  preview: AttachmentPreviewDto,
  attachment: AttachmentDto,
  registerObjectUrl: (url: string) => void,
): HTMLElement {
  const content = document.createElement("div");
  content.className = "inline-attachment-preview-content";
  if (preview.kind === "text") {
    const text = document.createElement("pre");
    text.textContent = preview.text ?? "";
    content.append(text);
  } else if (preview.kind === "markdown") {
    const markdown = document.createElement("div");
    markdown.className = "markdown-inline-preview";
    markdown.innerHTML = markdownToHtml(preview.text ?? "");
    content.append(markdown);
  } else if (preview.kind === "csv") {
    const rows = preview.rows ?? [];
    if (!rows.length) {
      content.textContent = "Empty CSV file.";
    } else {
      const wrapper = document.createElement("div");
      wrapper.className = "csv-inline-preview";
      const table = document.createElement("table");
      const header = document.createElement("thead");
      const headerRow = document.createElement("tr");
      rows[0].forEach((value) => {
        const cell = document.createElement("th");
        cell.textContent = value;
        headerRow.append(cell);
      });
      header.append(headerRow);
      table.append(header);
      const body = document.createElement("tbody");
      rows.slice(1).forEach((row) => {
        const tableRow = document.createElement("tr");
        row.forEach((value) => {
          const cell = document.createElement("td");
          cell.textContent = value;
          tableRow.append(cell);
        });
        body.append(tableRow);
      });
      table.append(body);
      wrapper.append(table);
      content.append(wrapper);
    }
  } else if (preview.dataBase64) {
    const url = base64ToBlobUrl(preview.dataBase64, preview.contentType);
    registerObjectUrl(url);
    if (preview.kind === "image") {
      const image = document.createElement("img");
      image.className = "inline-image-preview";
      image.alt = attachment.originalName;
      image.src = url;
      content.append(image);
    } else if (preview.kind === "pdf") {
      const frame = document.createElement("iframe");
      frame.className = "inline-pdf-preview";
      frame.title = "PDF attachment preview";
      frame.src = url;
      content.append(frame);
    } else if (preview.kind === "video") {
      const video = document.createElement("video");
      video.className = "inline-video-preview";
      video.controls = true;
      video.preload = "metadata";
      video.src = url;
      content.append(video);
    } else if (preview.kind === "audio") {
      const audio = document.createElement("audio");
      audio.className = "inline-audio-preview";
      audio.controls = true;
      audio.preload = "metadata";
      audio.src = url;
      audio.addEventListener("error", () => {
        content.dataset.playbackFailed = "true";
        const message = document.createElement("p");
        message.className = "attachment-preview-error";
        message.textContent =
          "This audio format cannot be played here. Use Open with system app.";
        content.append(message);
      });
      content.append(audio);
    }
  }
  if (preview.truncated) {
    const limit = document.createElement("p");
    limit.className = "attachment-preview-limit";
    limit.textContent =
      preview.kind === "csv"
        ? "CSV preview is limited to 100 rows, 50 columns, and 4096 characters per field."
        : "Text and Markdown previews are limited to 50,000 characters.";
    content.append(limit);
  }
  return content;
}

function metadataValue(
  metadata: Record<string, unknown>,
  key: string,
  storedName: string,
): unknown {
  const values = metadata[key];
  if (values === undefined) return undefined;
  if (!isRecord(values)) {
    throw new Error(`${key} attachment metadata must be a JSON object.`);
  }
  return values[storedName];
}

function markdownNode(
  storedName: string,
  label: string,
  contentType: string,
  isImage: boolean,
): HTMLElement {
  const node = document.createElement(isImage ? "img" : "a");
  node.setAttribute("data-attachment-markdown", "true");
  node.setAttribute("data-stored-name", storedName);
  node.setAttribute("data-markdown-label", label);
  node.setAttribute("data-content-type", contentType);
  node.setAttribute("data-markdown-image", String(isImage));
  if (node instanceof HTMLImageElement) {
    node.src = `attachments/${storedName}`;
    node.alt = label;
  } else if (node instanceof HTMLAnchorElement) {
    node.href = `attachments/${storedName}`;
    node.textContent = label;
  }
  return node;
}

function restoreMarkdownNodes(editor: HTMLDivElement): void {
  editor
    .querySelectorAll<HTMLElement>(
      ".inline-attachment-widget, .hidden-inline-attachment",
    )
    .forEach((widget) => {
      const storedName = widget.dataset.storedName;
      const label = widget.dataset.markdownLabel;
      const contentType = widget.dataset.contentType;
      if (!storedName || label === undefined || !contentType) {
        widget.remove();
        return;
      }
      for (const slot of [widget.previousElementSibling, widget.nextElementSibling]) {
        if (
          slot instanceof HTMLElement &&
          slot.classList.contains("attachment-caret-slot") &&
          slot.textContent?.replace(/\u200b/g, "").trim() === ""
        ) {
          slot.remove();
        }
      }
      widget.replaceWith(
        markdownNode(
          storedName,
          label,
          contentType,
          widget.dataset.markdownImage === "true",
        ),
      );
    });
}

export function markdownWithInlineAttachmentLinks(html: string): string {
  const container = document.createElement("div");
  container.innerHTML = html;
  container
    .querySelectorAll<HTMLElement>(
      ".inline-attachment-widget, .hidden-inline-attachment, [data-attachment-markdown]",
    )
    .forEach((node) => {
      const storedName = node.getAttribute("data-stored-name");
      const label = node.getAttribute("data-markdown-label");
      const contentType = node.getAttribute("data-content-type");
      if (!storedName || label === null || !contentType) {
        node.remove();
        return;
      }
      const isImage =
        node.getAttribute("data-markdown-image") === "true" ||
        (node.getAttribute("data-markdown-image") === null &&
          contentType.startsWith("image/"));
      node.replaceWith(markdownNode(storedName, label, contentType, isImage));
    });
  container.querySelectorAll(".attachment-caret-slot").forEach((slot) => {
    const walker = document.createTreeWalker(slot, NodeFilter.SHOW_TEXT);
    let textNode: Node | null;
    while ((textNode = walker.nextNode())) {
      textNode.textContent = textNode.textContent?.replace(/\u200b/g, "") ?? "";
    }
    if (!slot.textContent && !slot.querySelector("br, div, p")) {
      slot.remove();
      return;
    }
    slot.classList.remove("attachment-caret-slot");
    slot.removeAttribute("contenteditable");
  });
  container
    .querySelectorAll(
      ".attachment-preview-name, .attachment-preview-actions, .inline-attachment-preview-content, .attachment-preview-status, .hidden-attachment-name, [data-attachment-ui]",
    )
    .forEach((node) => node.remove());
  return htmlToMarkdown(container.innerHTML);
}

export function renderInlineAttachmentPreviews(
  editor: HTMLDivElement,
  notebookPath: string,
  noteId: string,
  attachments: AttachmentDto[],
  options: InlineAttachmentOptions,
): () => void {
  let cancelled = false;
  const objectUrls = new Set<string>();
  const registerObjectUrl = (url: string) => objectUrls.add(url);
  const byStoredName = new Map(
    attachments.map((attachment) => [attachment.storedName, attachment]),
  );
  restoreMarkdownNodes(editor);
  const markdownNodes = Array.from(
    editor.querySelectorAll<HTMLElement>("a[href], img[src]"),
  );

  markdownNodes.forEach((markdownElement) => {
    const isImage = markdownElement instanceof HTMLImageElement;
    const relativePath =
      markdownElement.getAttribute(isImage ? "src" : "href") ?? "";
    const prefix = "attachments/";
    if (!relativePath.startsWith(prefix)) return;
    const storedName = relativePath.slice(prefix.length);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(storedName)) return;
    const attachment = byStoredName.get(storedName);
    if (!attachment || !supportsInlinePreview(attachment)) return;

    const label = isImage
      ? markdownElement.getAttribute("alt") ?? attachment.originalName
      : markdownElement.textContent ?? attachment.originalName;
    let displayMode: AttachmentDisplayMode = "inline";
    let imageWidth: number | undefined;
    try {
      const savedMode = metadataValue(
        options.metadata,
        "attachment_display_modes",
        storedName,
      );
      if (savedMode !== undefined) {
        if (savedMode !== "hidden" && savedMode !== "inline") {
          throw new Error(`Invalid display mode for ${attachment.originalName}.`);
        }
        displayMode = savedMode;
      }
      const savedWidth = metadataValue(options.metadata, "image_widths", storedName);
      if (savedWidth !== undefined) {
        if (
          typeof savedWidth !== "number" ||
          !Number.isInteger(savedWidth) ||
          savedWidth < 48 ||
          savedWidth > 10_000
        ) {
          throw new Error(`Invalid saved image width for ${attachment.originalName}.`);
        }
        imageWidth = savedWidth;
      }
    } catch (error) {
      options.onError(error instanceof Error ? error.message : String(error));
    }
    const savedSummaries = isRecord(options.metadata.attachment_summaries)
      ? options.metadata.attachment_summaries
      : {};
    let attachmentSummary =
      typeof savedSummaries[storedName] === "string"
        ? savedSummaries[storedName]
        : undefined;

    const parent = markdownElement.parentElement;
    const isStandaloneParagraph =
      parent?.tagName === "P" &&
      Array.from(parent.childNodes).every(
        (child) =>
          child === markdownElement ||
          (child.nodeType === Node.TEXT_NODE && !child.textContent?.trim()),
      );
    const makeCaretSlot = (block: boolean) => {
      const slot = document.createElement(block ? "p" : "span");
      slot.className = "attachment-caret-slot";
      slot.contentEditable = "true";
      slot.textContent = "\u200b";
      return slot;
    };
    const before = makeCaretSlot(isStandaloneParagraph);
    const after = makeCaretSlot(isStandaloneParagraph);
    const replaceMarkdownNode = (replacement: HTMLElement) => {
      if (isStandaloneParagraph && parent) {
        parent.replaceWith(before, replacement, after);
      } else {
        markdownElement.replaceWith(before, replacement, after);
      }
    };

    const createHiddenWidget = (): HTMLElement => {
      const hidden = document.createElement("span");
      hidden.className = "hidden-inline-attachment";
      hidden.contentEditable = "false";
      hidden.dataset.attachmentMarkdown = "true";
      hidden.dataset.storedName = storedName;
      hidden.dataset.markdownLabel = label;
      hidden.dataset.contentType = attachment.contentType;
      hidden.dataset.markdownImage = String(isImage);

      const openButton = document.createElement("button");
      openButton.type = "button";
      openButton.className = "hidden-attachment-open";
      openButton.title = `Open ${attachment.originalName} with system app`;
      openButton.setAttribute("aria-label", openButton.title);
      openButton.dataset.attachmentUi = "true";
      const clipIcon = document.createElement("img");
      clipIcon.src = "/icons/attach.svg";
      clipIcon.alt = "";
      openButton.append(clipIcon);
      openButton.addEventListener("click", () => {
        void openAttachmentExternally(notebookPath, noteId, storedName).catch(
          (error) =>
            options.onError(
              `Could not open ${attachment.originalName}: ${
                error instanceof Error ? error.message : String(error)
              }`,
            ),
        );
      });

      const name = document.createElement("span");
      name.className = "hidden-attachment-name";
      name.textContent = attachment.originalName;
      name.dataset.attachmentUi = "true";
      hidden.append(openButton, name);

      const showButton = document.createElement("button");
      showButton.type = "button";
      showButton.className = "attachment-show-inline";
      showButton.title = "Show inline preview";
      showButton.setAttribute("aria-label", "Show inline preview");
      showButton.dataset.attachmentUi = "true";
      const eyeIcon = document.createElement("img");
      eyeIcon.src = "/icons/eye.svg";
      eyeIcon.alt = "";
      showButton.append(eyeIcon);
      showButton.addEventListener("click", () => {
        void options
          .onDisplayModeChange(storedName, "inline")
          .then(() => {
            if (!editor.contains(hidden)) return;
            hidden.replaceWith(createInlineWidget());
          })
          .catch((error) =>
            options.onError(
              `Could not show ${attachment.originalName}: ${
                error instanceof Error ? error.message : String(error)
              }`,
            ),
          );
      });
      hidden.append(showButton);
      return hidden;
    };

    const createInlineWidget = (): HTMLElement => {
      const widget = document.createElement("span");
      widget.className = "inline-attachment-widget";
      widget.contentEditable = "false";
      widget.dataset.attachmentMarkdown = "true";
      widget.dataset.storedName = storedName;
      widget.dataset.markdownLabel = label;
      widget.dataset.contentType = attachment.contentType;
      widget.dataset.markdownImage = String(isImage);

      const name = document.createElement("span");
      name.className = "attachment-preview-name";
      name.textContent = attachment.originalName;
      name.dataset.attachmentUi = "true";
      const preview = document.createElement("div");
      preview.className = "inline-attachment-preview-content";
      preview.textContent = "Loading preview...";
      preview.dataset.attachmentUi = "true";
      let previewContent: HTMLElement = preview;

      const actions = document.createElement("div");
      actions.className = "attachment-preview-actions";
      actions.dataset.attachmentUi = "true";
      const openButton = document.createElement("button");
      openButton.type = "button";
      openButton.textContent = "Open with system app";
      openButton.addEventListener("click", () => {
        void openAttachmentExternally(notebookPath, noteId, storedName).catch(
          (error) =>
            options.onError(
              `Could not open ${attachment.originalName}: ${
                error instanceof Error ? error.message : String(error)
              }`,
            ),
        );
      });
      actions.append(openButton);

      if (supportsAttachmentSummary(attachment)) {
        const summaryButton = document.createElement("button");
        summaryButton.type = "button";
        let hasSummary = attachmentSummary !== undefined;
        summaryButton.textContent = hasSummary
          ? "Regenerate summary"
          : "Generate summary";
        summaryButton.addEventListener("click", () => {
          summaryButton.disabled = true;
          summaryButton.textContent = "Generating...";
          void options
            .onGenerateSummary(attachment)
            .then((summary) => {
              if (!summary || !editor.contains(widget)) return;
              let summaryElement = widget.querySelector<HTMLElement>(
                ".attachment-summary",
              );
              if (!summaryElement) {
                summaryElement = document.createElement("p");
                summaryElement.className = "attachment-summary";
                widget.append(summaryElement);
              }
              summaryElement.textContent = summary;
              attachmentSummary = summary;
              hasSummary = true;
            })
            .catch((error) =>
              options.onError(
                `Could not generate summary for ${attachment.originalName}: ${
                  error instanceof Error ? error.message : String(error)
                }`,
              ),
            )
            .finally(() => {
              summaryButton.disabled = false;
              summaryButton.textContent =
                hasSummary
                  ? "Regenerate summary"
                  : "Generate summary";
            });
        });
        actions.append(summaryButton);
      }

      const hideButton = document.createElement("button");
      hideButton.type = "button";
      hideButton.textContent = "Hide";
      hideButton.addEventListener("click", () => {
        void options
          .onDisplayModeChange(storedName, "hidden")
          .then(() => {
            if (editor.contains(widget)) widget.replaceWith(createHiddenWidget());
          })
          .catch((error) =>
            options.onError(
              `Could not hide ${attachment.originalName}: ${
                error instanceof Error ? error.message : String(error)
              }`,
            ),
          );
      });
      actions.append(hideButton);

      widget.append(name, actions, preview);
      let imageResize: HTMLInputElement | null = null;
      if (isImage) {
        const resize = document.createElement("label");
        resize.className = "attachment-image-resize";
        resize.dataset.attachmentUi = "true";
        resize.textContent = "Image width";
        const slider = document.createElement("input");
        imageResize = slider;
        slider.type = "range";
        slider.min = "48";
        slider.max = "1200";
        slider.step = "8";
        slider.value = String(imageWidth ?? 640);
        slider.setAttribute(
          "aria-label",
          `Resize ${attachment.originalName}`,
        );
        slider.addEventListener("input", () => {
          const image = previewContent.querySelector<HTMLImageElement>(
            "img.inline-image-preview",
          );
          if (image) image.style.width = `${slider.value}px`;
        });
        slider.addEventListener("change", () => {
          const width = Number(slider.value);
          imageWidth = width;
          void options
            .onImageWidthChange(storedName, width)
            .catch((error) =>
              options.onError(
                `Could not save image size for ${attachment.originalName}: ${
                  error instanceof Error ? error.message : String(error)
                }`,
              ),
            );
        });
        resize.append(slider);
        widget.append(resize);
      }

      if (attachmentSummary !== undefined) {
        const summary = document.createElement("p");
        summary.className = "attachment-summary";
        summary.textContent = attachmentSummary;
        widget.append(summary);
      }

      const loadPreview = () => {
        void previewAttachment(notebookPath, noteId, storedName)
          .then((result) => {
            if (cancelled || !editor.contains(widget)) return;
            const content = makePreviewContent(
              result,
              attachment,
              registerObjectUrl,
            );
            const image = content.querySelector<HTMLImageElement>(
              "img.inline-image-preview",
            );
            const resize = imageResize;
            if (image && resize) {
              if (imageWidth !== undefined) {
                image.style.width = `${imageWidth}px`;
              } else {
                image.addEventListener(
                  "load",
                  () => {
                    resize.value = String(
                      Math.max(48, Math.min(1200, image.naturalWidth)),
                    );
                  },
                  { once: true },
                );
              }
            }
            previewContent = content;
            preview.replaceWith(content);
          })
          .catch((error) => {
            if (cancelled || !editor.contains(widget)) return;
            preview.classList.add("attachment-preview-error");
            preview.textContent = `Could not preview attachment: ${
              error instanceof Error ? error.message : String(error)
            }`;
            options.onError(`Could not preview ${attachment.originalName}.`);
          });
      };
      loadPreview();
      return widget;
    };

    replaceMarkdownNode(
      displayMode === "hidden" ? createHiddenWidget() : createInlineWidget(),
    );
  });

  return () => {
    cancelled = true;
    objectUrls.forEach((url) => URL.revokeObjectURL(url));
    objectUrls.clear();
  };
}
