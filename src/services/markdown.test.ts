// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  htmlToMarkdown,
  markdownToHtml,
  markdownSourceOffsetToTextOffset,
  markdownToVisualHtml,
  sanitizeRichHtml,
  visualCodeBlockText,
} from "./markdown";
import { toggleMarkdownBlockFormat } from "./markdown-block";

describe("Markdown service", () => {
  it("renders GFM tables and strikethrough", () => {
    const html = markdownToHtml("| A | B |\n|---|---|\n| 1 | ~~2~~ |");
    expect(html).toContain("<table>");
    expect(html).toContain("<s>2</s>");
  });

  it("adds a copy control to visual code blocks without saving the control as Markdown", () => {
    const html = markdownToVisualHtml("```ts\nconst answer = 42;\n```");

    expect(html).toContain('class="code-block"');
    expect(html).toContain('data-code-copy-button="true"');
    expect(htmlToMarkdown(html)).toBe("```ts\nconst answer = 42;\n```");
    expect(htmlToMarkdown(html)).not.toContain("Copy");
  });

  it("strips code copy controls even when their data attribute is missing", () => {
    expect(
      htmlToMarkdown(
        '<div class="code-block"><pre><code>const answer = 42;</code></pre><button class="code-copy-button">Copy</button></div>',
      ),
    ).not.toContain("Copy");
  });

  it("serializes a visual-editor pre block as a fenced block", () => {
    expect(
      htmlToMarkdown(
        '<div class="code-block"><pre>selected text</pre><button class="code-copy-button">Copy</button></div>',
      ),
    ).toBe("```\nselected text\n```");
  });

  it("preserves line breaks from visual-editor code blocks", () => {
    expect(
      htmlToMarkdown(
        '<div class="code-block"><pre><div>first line</div><div>second line</div></pre></div>',
      ),
    ).toBe("```\nfirst line\nsecond line\n```");
    expect(
      htmlToMarkdown(
        '<div class="code-block"><pre>first line<br>second line</pre></div>',
      ),
    ).toBe("```\nfirst line\nsecond line\n```");
  });

  it("reads visual code block lines when toggling back to normal text", () => {
    const pre = document.createElement("pre");
    pre.innerHTML = "<div>first line</div><div>second line</div>";

    expect(visualCodeBlockText(pre)).toBe("first line\nsecond line");
  });

  it("toggles selected Markdown headings and quotes back to plain text", () => {
    const markdown = "first line\nsecond line";
    const start = markdown.indexOf("first");
    const end = markdown.length;
    const heading = toggleMarkdownBlockFormat(markdown, start, end, "h1");
    expect(heading.markdown).toBe("# first line\n# second line");

    const plain = toggleMarkdownBlockFormat(
      heading.markdown,
      heading.selectionStart,
      heading.selectionEnd,
      "h1",
    );
    expect(plain.markdown).toBe(markdown);

    const quote = toggleMarkdownBlockFormat(markdown, start, end, "blockquote");
    expect(quote.markdown).toBe("> first line\n> second line");
    expect(
      toggleMarkdownBlockFormat(
        quote.markdown,
        quote.selectionStart,
        quote.selectionEnd,
        "blockquote",
      ).markdown,
    ).toBe(markdown);
  });

  it("switches source heading levels instead of nesting heading markers", () => {
    const markdown = "## Heading";
    expect(toggleMarkdownBlockFormat(markdown, 3, 10, "h1").markdown).toBe(
      "# Heading",
    );
  });

  it("adds an editable paragraph after a trailing visual code block", () => {
    const markdown = "```\nfirst line\nsecond line\n```";
    const html = markdownToVisualHtml(markdown);

    expect(html).toMatch(/<\/div>\s*<p><br><\/p>$/);
    expect(htmlToMarkdown(html)).toBe(markdown);
  });

  it("maps Markdown source cursor offsets through headings and inline formatting", () => {
    const markdown = "## Heading\n\nA **bold** word";
    const offset = markdown.indexOf("word") + 2;

    expect(markdownSourceOffsetToTextOffset(markdown, offset)).toBe(
      "Heading\nA bold wo".length,
    );
  });

  it("maps source cursor offsets inside fenced code without counting fences", () => {
    const markdown = "```ts\nconst answer = 42;\n```";
    const offset = markdown.indexOf("answer") + 3;

    expect(markdownSourceOffsetToTextOffset(markdown, offset)).toBe(
      "const ans".length,
    );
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
