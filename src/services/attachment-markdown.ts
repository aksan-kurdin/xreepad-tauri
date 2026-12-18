export function attachmentMarkdownLink(
  originalName: string,
  storedName: string,
  contentType: string,
): string {
  const label = originalName.replace(/[\\[\]]/g, "\\$&");
  const path = `attachments/${storedName}`;
  return contentType.startsWith("image/")
    ? `![${label}](${path})`
    : `[${label}](${path})`;
}

export function insertMarkdownLinks(
  markdown: string,
  start: number,
  end: number,
  links: string[],
): { markdown: string; caret: number } {
  const selectionStart = Math.max(0, Math.min(start, end, markdown.length));
  const selectionEnd = Math.max(
    selectionStart,
    Math.min(Math.max(start, end), markdown.length),
  );
  const before = markdown.slice(0, selectionStart);
  const after = markdown.slice(selectionEnd);
  const prefix = before && !before.endsWith("\n") ? "\n\n" : "";
  const suffix = after && !after.startsWith("\n") ? "\n\n" : "";
  const inserted = links.join("\n");
  return {
    markdown: `${before}${prefix}${inserted}${suffix}${after}`,
    caret: before.length + prefix.length + inserted.length,
  };
}
