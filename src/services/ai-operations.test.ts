import { describe, expect, it } from "vitest";
import { AiOperationGate, isAiTargetCurrent } from "./ai-operations";

describe("AI operation targets", () => {
  it("allows only one active AI operation at a time", () => {
    const gate = new AiOperationGate();

    expect(gate.start("first")).toBe(true);
    expect(gate.start("overlap")).toBe(false);
    gate.finish("overlap");
    expect(gate.start("still-busy")).toBe(false);
    gate.finish("first");
    expect(gate.start("next")).toBe(true);
  });

  it("rejects results after the active note or notebook changes", () => {
    const target = { notebookPath: "notebook-a", noteId: "note-a" };

    expect(isAiTargetCurrent(target, target)).toBe(true);
    expect(
      isAiTargetCurrent(target, {
        notebookPath: "notebook-a",
        noteId: "note-b",
      }),
    ).toBe(false);
    expect(
      isAiTargetCurrent(target, {
        notebookPath: "notebook-b",
        noteId: "note-a",
      }),
    ).toBe(false);
    expect(isAiTargetCurrent(target, null)).toBe(false);
  });
});
