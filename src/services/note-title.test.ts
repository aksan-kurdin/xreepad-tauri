import { describe, expect, it } from "vitest";
import { titleFromFirstLine } from "./note-title";

describe("note title helper", () => {
  it("uses the first non-empty line and removes Markdown heading markers", () => {
    expect(titleFromFirstLine("\n  ## First heading  \nSecond line")).toBe(
      "First heading",
    );
  });

  it("truncates long titles to 80 characters", () => {
    expect(titleFromFirstLine("a".repeat(100))).toBe(`${"a".repeat(77)}...`);
  });

  it("returns null when the content has no non-empty line", () => {
    expect(titleFromFirstLine(" \n\t\n")).toBeNull();
  });
});
