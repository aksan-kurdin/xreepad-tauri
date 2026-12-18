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

export function htmlToMarkdown(html: string): string {
  let tabToken = "\uE000";
  while (html.includes(tabToken)) tabToken += "\uE000";
  return htmlConverter.turndown(html.replace(/\t/g, tabToken)).split(tabToken).join("\t").trim();
}
