// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  htmlToMarkdown,
  markdownToHtml,
  sanitizeRichHtml,
} from "./markdown";

describe("Markdown service", () => {
  it("renders GFM tables and strikethrough", () => {
    const html = markdownToHtml("| A | B |\n|---|---|\n| 1 | ~~2~~ |");
    expect(html).toContain("<table>");
    expect(html).toContain("<s>2</s>");
  });

  it("converts visual HTML back to Markdown", () => {
    expect(htmlToMarkdown("<h1>Title</h1><p><strong>Bold</strong></p>")).toBe(
      "# Title\n\n**Bold**",
    );
  });

  it("converts pasted HTML tables to pipe-table Markdown", () => {
    expect(
      htmlToMarkdown(
        "<table><thead><tr><th>Name</th><th>Value</th></tr></thead><tbody><tr><td>Alpha</td><td>1</td></tr></tbody></table>",
      ),
    ).toBe("| Name | Value |\n| --- | --- |\n| Alpha | 1 |");
  });

  it("preserves safe rich formatting and strips active or unsafe HTML", () => {
    const html = sanitizeRichHtml(
      '<p onclick="run()">A <strong>bold</strong> <a href="javascript:run()">unsafe</a> <a href="https://example.com">safe</a><script>noise</script></p>',
    );

    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain('href="https://example.com"');
    expect(html).not.toContain("onclick");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("<script");
    const markdown = htmlToMarkdown(html);
    expect(markdown).toContain("**bold**");
    expect(markdown).toContain("[safe](https://example.com)");
    expect(markdown).not.toContain("noise");
  });

  it("preserves literal tabs in visual editor text", () => {
    expect(htmlToMarkdown("<p>left\tright</p>")).toBe("left\tright");
  });

  it("does not render raw HTML", () => {
    expect(markdownToHtml("<script>alert(1)</script>")).not.toContain("<script>");
  });
});
