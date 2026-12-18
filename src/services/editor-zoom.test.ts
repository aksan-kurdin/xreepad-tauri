import { describe, expect, it } from "vitest";
import {
  adjustEditorZoom,
  DEFAULT_EDITOR_ZOOM,
  MAX_EDITOR_ZOOM,
  MIN_EDITOR_ZOOM,
  resetEditorZoom,
} from "./editor-zoom";

describe("editor zoom", () => {
  it("resets zoom to 100 percent", () => {
    expect(DEFAULT_EDITOR_ZOOM).toBe(1);
    expect(resetEditorZoom()).toBe(1);
  });

  it("adjusts zoom with the wheel and respects bounds", () => {
    expect(adjustEditorZoom(1, -1)).toBe(1.1);
    expect(adjustEditorZoom(1, 1)).toBe(0.9);
    expect(adjustEditorZoom(MAX_EDITOR_ZOOM, -1)).toBe(MAX_EDITOR_ZOOM);
    expect(adjustEditorZoom(MIN_EDITOR_ZOOM, 1)).toBe(MIN_EDITOR_ZOOM);
  });
});
