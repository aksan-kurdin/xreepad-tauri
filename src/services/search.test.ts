import { describe, expect, it } from "vitest";
import type { NoteDto } from "./tauri";
import { includeUnsavedCurrentNote } from "./search";

const note = (id: string, title: string, markdown = ""): NoteDto => ({
  id,
  parentId: null,
  title,
  markdown,
  sortOrder: 0,
  createdAt: "",
  updatedAt: "",
  metadata: {},
});

describe("note search", () => {
  it("uses unsaved title and body for the active note", () => {
    const saved = note("active", "Old title", "Old body");
    const other = note("other", "Other title");

    expect(
      includeUnsavedCurrentNote(
        [saved, other],
        saved,
        "Current draft",
        "needle in current draft",
        "needle",
      ),
    ).toEqual([
      { ...saved, title: "Current draft", markdown: "needle in current draft" },
      other,
    ]);
  });

  it("removes the saved active-note match when its draft no longer matches", () => {
    const saved = note("active", "needle in saved title");

    expect(
      includeUnsavedCurrentNote(
        [saved],
        saved,
        "New title",
        "New body",
        "needle",
      ),
    ).toEqual([]);
  });
});
