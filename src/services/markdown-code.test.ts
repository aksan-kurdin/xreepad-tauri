import { describe, expect, it } from "vitest";
import { toggleFencedCodeBlock } from "./markdown-code";

describe("Markdown code block toggle", () => {
  it("wraps the selected line range in a fenced block", () => {
    const markdown = "before\nconst value = 1;\nafter";
    const start = markdown.indexOf("const");
    const result = toggleFencedCodeBlock(
      markdown,
      start,
      start + "const value = 1;".length,
    );

    expect(result.markdown).toBe(
      "before\n```\nconst value = 1;\n```\nafter",
    );
    expect(result.markdown.slice(result.selectionStart, result.selectionEnd)).toBe(
      "const value = 1;",
    );
  });

  it("unwraps an existing fenced block when the caret is inside it", () => {
    const markdown = "before\n\n```\nconst value = 1;\n```\n\nafter";
    const cursor = markdown.indexOf("value");
    const result = toggleFencedCodeBlock(markdown, cursor, cursor);

    expect(result.markdown).toBe("before\n\nconst value = 1;\n\nafter");
    expect(result.markdown.slice(result.selectionStart, result.selectionEnd)).toBe(
      "",
    );
    expect(result.selectionStart).toBe(result.selectionEnd);
  });

  it("wraps the current line when the selection is collapsed", () => {
    const result = toggleFencedCodeBlock("first\nsecond\nthird", 8, 8);

    expect(result.markdown).toBe("first\n```\nsecond\n```\nthird");
    expect(result.selectionStart).toBe(result.selectionEnd);
  });

  it("preserves Windows line endings while toggling a code block", () => {
    const markdown = "first\r\nsecond\r\nthird";
    const first = toggleFencedCodeBlock(markdown, 8, 8);
    const second = toggleFencedCodeBlock(
      first.markdown,
      first.selectionStart,
      first.selectionEnd,
    );

    expect(first.markdown).toBe("first\r\n```\r\nsecond\r\n```\r\nthird");
    expect(second.markdown).toBe(markdown);
  });
});
