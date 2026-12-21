const MAX_NOTE_TITLE_LENGTH = 80;

export function titleFromFirstLine(content: string): string | null {
  const firstLine = content
    .split(/\r\n?|\n/)
    .find((line) => line.trim().length > 0);
  if (!firstLine) return null;

  const title = firstLine.trim().replace(/^#{1,6}\s+/, "").trim();
  if (!title) return null;

  const characters = Array.from(title);
  if (characters.length <= MAX_NOTE_TITLE_LENGTH) return title;
  return `${characters.slice(0, MAX_NOTE_TITLE_LENGTH - 3).join("").trimEnd()}...`;
}
