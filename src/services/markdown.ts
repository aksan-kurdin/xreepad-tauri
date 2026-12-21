import MarkdownIt from "markdown-it";
import TurndownService from "turndown";

const markdownParser = new MarkdownIt("commonmark", {
  html: false,
  linkify: true,
  typographer: false,
})
  .enable("strikethrough")
  .enable("table");

const htmlConverter = new TurndownService({
  headingStyle: "atx",
  bulletListMarker: "-",
  codeBlockStyle: "fenced",
  emDelimiter: "*",
  strongDelimiter: "**",
});

const allowedHtmlTags = new Set([
  "a",
  "b",
  "blockquote",
  "br",
  "caption",
  "code",
  "del",
  "div",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "li",
  "ol",
  "p",
  "pre",
  "s",
  "span",
  "strong",
  "sub",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
]);

const blockedHtmlTags = new Set([
  "embed",
  "form",
  "iframe",
  "input",
  "link",
  "meta",
  "object",
  "script",
  "style",
  "svg",
]);

function isSafeLink(value: string): boolean {
  return /^(https?:\/\/|mailto:|#)/i.test(value.trim());
}

export function sanitizeRichHtml(html: string): string {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  parsed.body.querySelectorAll("*").forEach((element) => {
    const tag = element.tagName.toLowerCase();
    if (blockedHtmlTags.has(tag)) {
      element.remove();
      return;
    }
    if (!allowedHtmlTags.has(tag)) {
      element.replaceWith(...Array.from(element.childNodes));
      return;
    }

    for (const attribute of Array.from(element.attributes)) {
      if (tag === "a" && attribute.name === "href" && isSafeLink(attribute.value)) {
        continue;
      }
      if (
        (tag === "td" || tag === "th") &&
        (attribute.name === "colspan" || attribute.name === "rowspan") &&
        /^\d{1,3}$/.test(attribute.value)
      ) {
        continue;
      }
      if (attribute.name === "title") continue;
      element.removeAttribute(attribute.name);
    }
  });
  return parsed.body.innerHTML;
}

function escapeTableCell(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
}

htmlConverter.addRule("markdownTable", {
  filter: "table",
  replacement: (_content, node) => {
    const element = node as HTMLTableElement;
    const rows = Array.from(element.rows);
    if (!rows.length) return "";

    const convertedRows = rows.map((row) =>
      Array.from(row.cells).map((cell) => escapeTableCell(cell.textContent ?? ""))
    );
    const columnCount = Math.max(...convertedRows.map((row) => row.length));
    if (!columnCount) return "";

    const normalized = convertedRows.map((row) => {
      const copy = [...row];
      while (copy.length < columnCount) copy.push("");
      return copy;
    });

    const header = normalized[0];
    const body = normalized.slice(1);
    const lines = [
      `| ${header.join(" | ")} |`,
      `| ${header.map(() => "---").join(" | ")} |`,
      ...body.map((row) => `| ${row.join(" | ")} |`),
    ];
    return `\n\n${lines.join("\n")}\n\n`;
  },
});

export function markdownToHtml(markdown: string): string {
  return markdownParser.render(markdown);
}

export function decorateVisualCodeBlocks(root: ParentNode): void {
  const ownerDocument = root instanceof Document ? root : root.ownerDocument;
  if (!ownerDocument) return;

  root.querySelectorAll("pre").forEach((pre) => {
    if (pre.parentElement?.closest(".code-block")) return;
    const wrapper = ownerDocument.createElement("div");
    wrapper.className = "code-block";
    pre.replaceWith(wrapper);
    wrapper.append(pre);

    const copyButton = ownerDocument.createElement("button");
    copyButton.type = "button";
    copyButton.className = "code-copy-button";
    copyButton.dataset.codeCopyButton = "true";
    copyButton.contentEditable = "false";
    copyButton.setAttribute("aria-label", "Copy code to clipboard");
    copyButton.textContent = "Copy";
    wrapper.append(copyButton);
  });

  if (root.lastElementChild?.classList.contains("code-block")) {
    const paragraph = ownerDocument.createElement("p");
    paragraph.append(ownerDocument.createElement("br"));
    root.append(paragraph);
  }
}

export function markdownToVisualHtml(markdown: string): string {
  const parsed = new DOMParser().parseFromString(markdownToHtml(markdown), "text/html");
  decorateVisualCodeBlocks(parsed.body);
  return parsed.body.innerHTML;
}

function codeTextFromNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (node.nodeType !== Node.ELEMENT_NODE) return "";

  const element = node as Element;
  if (element.tagName === "BR") return "\n";

  let text = "";
  Array.from(element.childNodes).forEach((child) => {
    const isBlock =
      child.nodeType === Node.ELEMENT_NODE &&
      ["DIV", "P"].includes((child as Element).tagName);
    if (isBlock && text && !text.endsWith("\n")) text += "\n";
    text += codeTextFromNode(child);
  });
  return text;
}

export function visualCodeBlockText(pre: HTMLPreElement): string {
  return codeTextFromNode(pre);
}

function markdownPrefixForCaret(markdown: string): string {
  let fence: { marker: string; length: number } | null = null;
  return markdown
    .split("\n")
    .map((line) => {
      const match = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
      if (fence) {
        if (
          match &&
          match[1][0] === fence.marker &&
          match[1].length >= fence.length &&
          match[2].trim() === ""
        ) {
          fence = null;
          return "";
        }
        return line;
      }
      if (match) {
        fence = { marker: match[1][0], length: match[1].length };
        return "";
      }

      return line
        .replace(/^ {0,3}#{1,6}[ \t]+/, "")
        .replace(/^ {0,3}>[ \t]?/, "")
        .replace(/^ {0,3}(?:[-+*]|\d+[.)])[ \t]+/, "")
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, "")
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/\]\([^)]*$/, "")
        .replace(/(?:\*\*|__|~~|`+)/g, "")
        .replace(/(^|[\s([{])([*_])(?=\S)/g, "$1")
        .replace(/(\S)([*_])(?=$|[\s)\].,!?:;])/g, "$1");
    })
    .join("\n");
}

export function markdownSourceOffsetToTextOffset(
  markdown: string,
  sourceOffset: number,
): number {
  const offset = Math.max(0, Math.min(sourceOffset, markdown.length));
  const prefix = markdownPrefixForCaret(markdown.slice(0, offset));
  const rendered = new DOMParser().parseFromString(
    markdownToHtml(prefix),
    "text/html",
  );
  const text = rendered.body.textContent ?? "";
  return text.endsWith("\n") ? text.length - 1 : text.length;
}

export function htmlToMarkdown(html: string): string {
  let tabToken = "\uE000";
  while (html.includes(tabToken)) tabToken += "\uE000";
  const parsed = new DOMParser().parseFromString(
    html.replace(/\t/g, tabToken),
    "text/html",
  );
  parsed.body
    .querySelectorAll(".code-copy-button, [data-code-copy-button]")
    .forEach((control) => control.remove());
  parsed.body.querySelectorAll("pre").forEach((pre) => {
    const code =
      pre.children.length === 1 &&
      pre.firstElementChild?.tagName === "CODE"
        ? pre.firstElementChild
        : parsed.createElement("code");
    code.textContent = visualCodeBlockText(pre);
    if (code.parentElement !== pre) pre.replaceChildren(code);
  });
  return htmlConverter
    .turndown(parsed.body.innerHTML)
    .split(tabToken)
    .join("\t")
    .trim();
}
