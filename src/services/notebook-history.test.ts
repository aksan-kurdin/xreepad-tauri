import { describe, expect, it } from "vitest";
import {
  getLastOpenedNotebookPath,
  getRecentNotebookPaths,
} from "./notebook-history";

describe("notebook history", () => {
  it("uses the first recent path as the notebook opened last", () => {
    const settings = {
      recentNotebooks: ["C:\\notes\\latest", "C:\\notes\\older"],
    };

    expect(getLastOpenedNotebookPath(settings)).toBe("C:\\notes\\latest");
    expect(getRecentNotebookPaths(settings)).toEqual([
      "C:\\notes\\latest",
      "C:\\notes\\older",
    ]);
  });

  it("ignores invalid recent notebook paths", () => {
    const settings = {
      recentNotebooks: ["", 42, "  ", "C:\\notes\\valid"],
    };

    expect(getLastOpenedNotebookPath(settings)).toBe("C:\\notes\\valid");
  });
});
