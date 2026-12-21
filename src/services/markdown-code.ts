export type MarkdownCodeBlockToggle = {
  markdown: string;
  selectionStart: number;
  selectionEnd: number;
};

type FencedBlock = {
  start: number;
  contentStart: number;
  contentEnd: number;
  end: number;
  lineEnding: string;
};

function findFencedBlocks(markdown: string): FencedBlock[] {
  const blocks: FencedBlock[] = [];
  let opening:
    | { start: number; contentStart: number; marker: string; length: number }
    | null = null;
  let lineStart = 0;

  while (lineStart <= markdown.length) {
    const newline = markdown.indexOf("\n", lineStart);
    const lineEnd = newline < 0 ? markdown.length : newline;
    const line = markdown.slice(lineStart, lineEnd).replace(/\r$/, "");
    const fence = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);

    if (!opening && fence) {
      opening = {
        start: lineStart,
        contentStart: newline < 0 ? lineEnd : newline + 1,
        marker: fence[1][0],
        length: fence[1].length,
      };
    } else if (
      opening &&
      fence &&
      fence[1][0] === opening.marker &&
      fence[1].length >= opening.length &&
      fence[2].trim() === ""
    ) {
      blocks.push({
        start: opening.start,
        contentStart: opening.contentStart,
        contentEnd: lineStart,
        end: newline < 0 ? lineEnd : newline + 1,
        lineEnding:
          newline < 0
            ? ""
            : markdown.slice(
                markdown[newline - 1] === "\r" ? newline - 1 : newline,
                newline + 1,
              ),
      });
      opening = null;
    }

    if (newline < 0) break;
    lineStart = newline + 1;
  }

  if (opening) {
    blocks.push({
      start: opening.start,
      contentStart: opening.contentStart,
      contentEnd: markdown.length,
      end: markdown.length,
      lineEnding: "",
    });
  }
  return blocks;
}

export function toggleFencedCodeBlock(
  markdown: string,
  selectionStart: number,
  selectionEnd: number,
): MarkdownCodeBlockToggle {
  const start = Math.max(0, Math.min(selectionStart, selectionEnd, markdown.length));
  const end = Math.max(start, Math.min(Math.max(selectionStart, selectionEnd), markdown.length));
  const block = findFencedBlocks(markdown).find(
    (candidate) =>
      start >= candidate.start &&
      (end <= candidate.end || (start === end && start <= candidate.end)),
  );

  if (block) {
    const content = markdown
      .slice(block.contentStart, block.contentEnd)
      .replace(/\r?\n$/, "");
    const unwrappedContent = `${content}${block.lineEnding}`;
    const nextMarkdown =
      markdown.slice(0, block.start) +
      unwrappedContent +
      markdown.slice(block.end);
    const mapOffset = (offset: number) =>
      block.start +
      Math.max(0, Math.min(offset - block.contentStart, unwrappedContent.length));
    return {
      markdown: nextMarkdown,
      selectionStart: mapOffset(start),
      selectionEnd: mapOffset(end),
    };
  }

  const targetStart = markdown.lastIndexOf("\n", start - 1) + 1;
  const endAnchor = end > start ? end - 1 : end;
  const nextLineBreak = markdown.indexOf("\n", endAnchor);
  const rawTargetEnd = nextLineBreak < 0 ? markdown.length : nextLineBreak;
  const targetEnd =
    rawTargetEnd > 0 && markdown[rawTargetEnd - 1] === "\r"
      ? rawTargetEnd - 1
      : rawTargetEnd;
  const before = markdown.slice(0, targetStart);
  const selected = markdown.slice(targetStart, targetEnd);
  const after = markdown.slice(targetEnd);
  const lineEnding = markdown.includes("\r\n") ? "\r\n" : "\n";
  const prefix =
    before && !before.endsWith("\n")
      ? lineEnding
      : "";
  const suffix =
    after && !after.startsWith("\n") && !after.startsWith("\r\n")
      ? lineEnding
      : "";
  const contentStart = targetStart + prefix.length + 3 + lineEnding.length;
  const fencedContent = `\`\`\`${lineEnding}${selected}${
    selected.endsWith("\n") ? "" : lineEnding
  }\`\`\``;

  return {
    markdown: `${before}${prefix}${fencedContent}${suffix}${after}`,
    selectionStart: contentStart + start - targetStart,
    selectionEnd: contentStart + end - targetStart,
  };
}
