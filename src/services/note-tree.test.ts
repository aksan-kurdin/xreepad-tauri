import { describe, expect, it } from "vitest";
import type { NoteDto } from "./tauri";
import {
  getNoteSelectionAfterDelete,
  getTopLevelSelectedNoteIds,
  getTreeDropPlacement,
  getTreeSelectionRange,
} from "./note-tree";

const note = (
  id: string,
  parentId: string | null,
  sortOrder: number,
): NoteDto => ({
  id,
  parentId,
  title: id,
  markdown: "",
  sortOrder,
  createdAt: "",
  updatedAt: "",
  metadata: {},
});

describe("note selection after deletion", () => {
  it("selects the next tree item after the deleted note and its subtree", () => {
    const notes = [
      note("first", null, 0),
      note("first-child", "first", 0),
      note("deleted", null, 1),
      note("deleted-child", "deleted", 0),
      note("deleted-grandchild", "deleted-child", 0),
      note("next", null, 2),
    ];

    expect(getNoteSelectionAfterDelete(notes, "deleted")).toBe("next");
  });

  it("falls back to the previous tree item when there is no next item", () => {
    const notes = [
      note("previous", null, 0),
      note("deleted", null, 1),
      note("deleted-child", "deleted", 0),
    ];

    expect(getNoteSelectionAfterDelete(notes, "deleted")).toBe("previous");
  });

  it("selects the parent when the deleted child is the last tree item", () => {
    const notes = [note("parent", null, 0), note("deleted", "parent", 0)];

    expect(getNoteSelectionAfterDelete(notes, "deleted")).toBe("parent");
  });

  it("returns no selection when deleting the only root note", () => {
    expect(getNoteSelectionAfterDelete([note("only", null, 0)], "only")).toBe(
      null,
    );
  });
});

describe("tree drop placement", () => {
  it("uses the top and bottom quarters for sibling positions", () => {
    expect(getTreeDropPlacement(102, 100, 40)).toBe("before");
    expect(getTreeDropPlacement(138, 100, 40)).toBe("after");
  });

  it("uses the middle of a row for child placement", () => {
    expect(getTreeDropPlacement(120, 100, 40)).toBe("inside");
  });

  it("falls back to child placement for a zero-height target", () => {
    expect(getTreeDropPlacement(100, 100, 0)).toBe("inside");
  });
});

describe("tree multi-selection", () => {
  it("selects the visible range between the anchor and clicked note", () => {
    expect(
      getTreeSelectionRange(["first", "child", "last"], "first", "last"),
    ).toEqual(["first", "child", "last"]);
    expect(
      getTreeSelectionRange(["first", "child", "last"], "last", "first"),
    ).toEqual(["first", "child", "last"]);
  });

  it("keeps disjoint selected branches ordered and omits selected descendants", () => {
    const notes = [
      note("first", null, 0),
      note("child", "first", 0),
      note("second", null, 1),
      note("third", null, 2),
    ];

    expect(
      getTopLevelSelectedNoteIds(notes, ["third", "child", "first", "second"]),
    ).toEqual(["first", "second", "third"]);
  });
});
