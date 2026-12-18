import type { NoteDto } from "./tauri";

export function includeUnsavedCurrentNote(
  results: NoteDto[],
  currentNote: NoteDto | undefined,
  title: string,
  markdown: string,
  query: string,
): NoteDto[] {
  if (!currentNote) return results;

  const liveNote = { ...currentNote, title, markdown };
  const remaining = results.filter((note) => note.id !== currentNote.id);
  const term = query.trim().toLocaleLowerCase();
  if (
    !term ||
    (!title.toLocaleLowerCase().includes(term) &&
      !markdown.toLocaleLowerCase().includes(term))
  ) {
    return remaining;
  }

  return [...remaining, liveNote].sort((left, right) => {
    const leftTitleMatch = left.title.toLocaleLowerCase().includes(term);
    const rightTitleMatch = right.title.toLocaleLowerCase().includes(term);
    if (leftTitleMatch !== rightTitleMatch) return leftTitleMatch ? -1 : 1;
    return left.title.localeCompare(right.title);
  });
}
