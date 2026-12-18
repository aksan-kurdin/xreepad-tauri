// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { readClipboardMarkdown, type ClipboardReader } from "./clipboard";

function createClipboardItem(
  values: Record<string, string>,
): Pick<ClipboardItem, "types" | "getType"> {
  return {
    types: Object.keys(values),
    getType: vi.fn(async (type: string) => new Blob([values[type]])),
  };
}

describe("clipboard service", () => {
  it("converts rich clipboard HTML to formatted Markdown", async () => {
    const clipboard: ClipboardReader = {
      read: async () => [
        createClipboardItem({
          "text/html": "<p><strong>Important</strong> text</p>",
          "text/plain": "Important text",
        }),
      ],
    };

    await expect(readClipboardMarkdown(clipboard)).resolves.toBe(
      "**Important** text",
    );
  });

  it("falls back to plain clipboard text when rich HTML is absent", async () => {
    const clipboard: ClipboardReader = {
      read: async () => [
        createClipboardItem({ "text/plain": "Plain text\nsecond line" }),
      ],
    };

    await expect(readClipboardMarkdown(clipboard)).resolves.toBe(
      "Plain text\nsecond line",
    );
  });

  it("uses readText when rich clipboard reads are unavailable", async () => {
    const clipboard: ClipboardReader = {
      readText: vi.fn(async () => "Text only"),
    };

    await expect(readClipboardMarkdown(clipboard)).resolves.toBe("Text only");
  });
});
