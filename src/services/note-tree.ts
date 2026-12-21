import type { NoteDto } from "./tauri";

type NoteTreeEntry = Pick<NoteDto, "id" | "parentId" | "sortOrder">;

export type TreeDropPlacement = "before" | "inside" | "after";

export function getTreeDropPlacement(
  clientY: number,
  top: number,
  height: number,
): TreeDropPlacement {
  if (height <= 0) return "inside";
  const relative = (clientY - top) / height;
  if (relative <= 0.25) return "before";
  if (relative >= 0.75) return "after";
  return "inside";
}

export function getNoteSelectionAfterDelete(
  notes: readonly NoteTreeEntry[],
  deletedNoteId: string,
): string | null {
  const notesById = new Map(notes.map((note) => [note.id, note]));
  const childrenByParent = new Map<string | null, NoteTreeEntry[]>();

  for (const note of notes) {
    const siblings = childrenByParent.get(note.parentId) ?? [];
    siblings.push(note);
    childrenByParent.set(note.parentId, siblings);
  }

  for (const siblings of childrenByParent.values()) {
    siblings.sort((left, right) => left.sortOrder - right.sortOrder);
  }

  const orderedNotes: NoteTreeEntry[] = [];
  const appendBranch = (note: NoteTreeEntry) => {
    orderedNotes.push(note);
    for (const child of childrenByParent.get(note.id) ?? []) {
      appendBranch(child);
    }
  };

  for (const root of childrenByParent.get(null) ?? []) {
    appendBranch(root);
  }

  const deletedIndex = orderedNotes.findIndex(
    (note) => note.id === deletedNoteId,
  );
  if (deletedIndex < 0) return null;

  const isDescendantOfDeletedNote = (note: NoteTreeEntry): boolean => {
    let parentId = note.parentId;
    const visited = new Set<string>();
    while (parentId && !visited.has(parentId)) {
      if (parentId === deletedNoteId) return true;
      visited.add(parentId);
      parentId = notesById.get(parentId)?.parentId ?? null;
    }
    return false;
  };

  let nextIndex = deletedIndex + 1;
  while (
    nextIndex < orderedNotes.length &&
    isDescendantOfDeletedNote(orderedNotes[nextIndex])
  ) {
    nextIndex += 1;
  }
  if (nextIndex < orderedNotes.length) return orderedNotes[nextIndex].id;
  if (deletedIndex > 0) return orderedNotes[deletedIndex - 1].id;
  return notesById.get(deletedNoteId)?.parentId ?? null;
}
