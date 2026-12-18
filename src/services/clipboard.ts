import { htmlToMarkdown, sanitizeRichHtml } from "./markdown";

type ClipboardItemReader = Pick<ClipboardItem, "types" | "getType">;

export type ClipboardReader = {
  read?: () => Promise<ClipboardItemReader[]>;
  readText?: () => Promise<string>;
};

export async function readClipboardMarkdown(
  clipboard: ClipboardReader,
): Promise<string> {
  if (clipboard.read) {
    const items = await clipboard.read();
    let html = "";
    let text = "";

    for (const item of items) {
      if (!html && item.types.includes("text/html")) {
        html = await (await item.getType("text/html")).text();
      }
      if (!text && item.types.includes("text/plain")) {
        text = await (await item.getType("text/plain")).text();
      }
    }

    const safeHtml = sanitizeRichHtml(html);
    if (safeHtml) {
      const markdown = htmlToMarkdown(safeHtml);
      if (markdown) return markdown;
    }
    if (text) return text;
  }

  if (clipboard.readText) {
    return clipboard.readText();
  }

  throw new Error("Clipboard text access is not available in this environment.");
}
