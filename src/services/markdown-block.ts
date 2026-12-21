export type MarkdownBlockFormat = "h1" | "h2" | "blockquote";

export type MarkdownBlockFormatResult = {
  markdown: string;
  selectionStart: number;
  selectionEnd: number;
};

const formatPrefix: Record<MarkdownBlockFormat, string> = {
  h1: "# ",
  h2: "## ",
  blockquote: "> ",
};

const targetPattern: Record<MarkdownBlockFormat, RegExp> = {
  h1: /^( {0,3})(#(?!#)[ \t]+)/,
  h2: /^( {0,3})(##(?!#)[ \t]+)/,
  blockquote: /^( {0,3})(>[ \t]?)/,
};

const existingBlockPattern = /^( {0,3})(#{1,6}[ \t]+|>[ \t]?)/;

export function toggleMarkdownBlockFormat(
  markdown: string,
  selectionStart: number,
  selectionEnd: number,
  format: MarkdownBlockFormat,
): MarkdownBlockFormatResult {
  const start = Math.max(0, Math.min(selectionStart, selectionEnd, markdown.length));
  const end = Math.max(start, Math.min(Math.max(selectionStart, selectionEnd), markdown.length));
  const lineStart = markdown.lastIndexOf("\n", start - 1) + 1;
  const endAnchor = end > start ? end - 1 : end;
  const nextBreak = markdown.indexOf("\n", endAnchor);
  const lineEnd = nextBreak < 0 ? markdown.length : nextBreak;
  const lines = markdown.slice(lineStart, lineEnd).split("\n");
  const removeTargetFormat = lines.every((line) => targetPattern[format].test(line));

  const nextLines = lines.map((line) => {
    const match = line.match(
      removeTargetFormat ? targetPattern[format] : existingBlockPattern,
    );
    const indentation = match?.[1] ?? "";
    const content = line.slice(match?.[0].length ?? 0);
    return removeTargetFormat
      ? `${indentation}${content}`
      : `${formatPrefix[format]}${indentation}${content}`;
  });

  const mapOffset = (offset: number): number => {
    let oldLineStart = lineStart;
    let newLineStart = lineStart;

    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const nextLine = nextLines[index];
      if (offset <= oldLineStart + line.length || index === lines.length - 1) {
        const relativeOffset = Math.max(
          0,
          Math.min(offset - oldLineStart, line.length),
        );
        const match = line.match(
          removeTargetFormat ? targetPattern[format] : existingBlockPattern,
        );
        const oldContentStart = match?.[0].length ?? 0;
        const newContentStart = removeTargetFormat
          ? match?.[1].length ?? 0
          : formatPrefix[format].length + (match?.[1].length ?? 0);
        const mappedOffset =
          relativeOffset <= oldContentStart
            ? newContentStart
            : newContentStart + relativeOffset - oldContentStart;
        return newLineStart + Math.min(mappedOffset, nextLine.length);
      }

      oldLineStart += line.length + 1;
      newLineStart += nextLine.length + 1;
    }

    return newLineStart;
  };

  return {
    markdown:
      markdown.slice(0, lineStart) +
      nextLines.join("\n") +
      markdown.slice(lineEnd),
    selectionStart: mapOffset(start),
    selectionEnd: mapOffset(end),
  };
}
