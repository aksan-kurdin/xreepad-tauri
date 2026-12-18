// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  canAcceptTextDrop,
  fileToBase64,
  hasFileDrop,
  insertDroppedPlainText,
  readDroppedPlainText,
} from "./text-drop";

describe("plain-text drag and drop", () => {
  it("accepts external text payloads that do not advertise text/plain", () => {
    expect(canAcceptTextDrop(["text/html"])).toBe(true);
    expect(canAcceptTextDrop([])).toBe(true);
  });

  it("distinguishes file payloads from external text payloads", () => {
    expect(canAcceptTextDrop(["Files", "text/plain"])).toBe(false);
    expect(hasFileDrop(["Files"])).toBe(true);
    expect(hasFileDrop(["text/html"])).toBe(false);
  });

  it("encodes dropped file content for the Rust attachment command", async () => {
    expect(await fileToBase64(new File(["sample bytes"], "sample.txt"))).toBe(
      "c2FtcGxlIGJ5dGVz",
    );
  });

  it("reads plain text first and falls back to text extracted from HTML", () => {
    expect(
      readDroppedPlainText({
        getData: (type) => (type === "text/plain" ? "Selected text" : ""),
      }),
    ).toBe("Selected text");
    expect(
      readDroppedPlainText({
        getData: (type) =>
          type === "text/html"
            ? "<p>Selected <strong>text</strong></p><script>noise</script>"
            : "",
      }),
    ).toBe("Selected text");
  });

  it("replaces the source selection with text only and returns the new caret", () => {
    expect(insertDroppedPlainText("before old after", 7, 10, "new\ntext")).toEqual({
      content: "before new\ntext after",
      caret: 15,
    });
  });

  it("clamps drop selections to the available content", () => {
    expect(insertDroppedPlainText("note", -4, 30, "text")).toEqual({
      content: "text",
      caret: 4,
    });
  });
});
