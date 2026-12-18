import { describe, expect, it } from "vitest";
import {
  createEditorHistory,
  recordEditorChange,
  stepEditorHistory,
} from "./editor-history";

describe("editor history", () => {
  it("groups nearby edits and supports undo/redo", () => {
    const history = createEditorHistory("");
    recordEditorChange(history, "a", 1000);
    recordEditorChange(history, "ab", 1200);
    recordEditorChange(history, "abc", 2100);

    expect(stepEditorHistory(history, -1, 2200)).toBe("ab");
    expect(stepEditorHistory(history, 1, 2300)).toBe("abc");
  });

  it("clears redo history when a new edit follows undo", () => {
    const history = createEditorHistory("start");
    recordEditorChange(history, "middle", 1000);
    recordEditorChange(history, "end", 2000);

    expect(stepEditorHistory(history, -1, 2100)).toBe("middle");
    recordEditorChange(history, "replacement", 3000);
    expect(stepEditorHistory(history, 1, 3100)).toBeNull();
  });
});
