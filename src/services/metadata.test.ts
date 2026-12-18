import { describe, expect, it } from "vitest";
import {
  withAttachmentDisplayMode,
  withAttachmentImageWidth,
  readTableWidths,
  withAttachmentSummary,
  withTableWidths,
} from "./metadata";

describe("note metadata", () => {
  it("adds a summary without dropping existing metadata", () => {
    const metadata = {
      table_widths: [[120, 240]],
      custom: { keep: true },
      attachment_summaries: { "old.txt": "Old summary" },
    };

    expect(withAttachmentSummary(metadata, "new.txt", "New summary")).toEqual({
      table_widths: [[120, 240]],
      custom: { keep: true },
      attachment_summaries: {
        "old.txt": "Old summary",
        "new.txt": "New summary",
      },
    });
  });

  it("rejects malformed existing summary metadata", () => {
    expect(() =>
      withAttachmentSummary(
        { attachment_summaries: ["invalid"] },
        "new.txt",
        "Summary",
      ),
    ).toThrow("Attachment summary metadata must be a JSON object.");
  });

  it("preserves unrelated metadata while saving per-attachment display and image size", () => {
    const metadata = {
      custom: "keep",
      attachment_summaries: { "report.txt": "Saved summary" },
    };
    const updated = withAttachmentDisplayMode(
      withAttachmentImageWidth(metadata, "photo.png", 640),
      "photo.png",
      "hidden",
    );

    expect(updated).toEqual({
      custom: "keep",
      attachment_summaries: { "report.txt": "Saved summary" },
      image_widths: { "photo.png": 640 },
      attachment_display_modes: { "photo.png": "hidden" },
    });
    expect(
      withAttachmentDisplayMode(updated, "photo.png", "inline")
        .attachment_display_modes,
    ).toEqual({ "photo.png": "inline" });
  });

  it("rejects malformed attachment display and image metadata", () => {
    expect(() =>
      withAttachmentImageWidth({ image_widths: ["invalid"] }, "photo.png", 640),
    ).toThrow("Attachment image width metadata must be a JSON object.");
    expect(() =>
      withAttachmentDisplayMode(
        { attachment_display_modes: { "photo.png": "external" } },
        "photo.png",
        "inline",
      ),
    ).toThrow("Attachment display mode metadata contains an invalid mode.");
    expect(() =>
      withAttachmentImageWidth({}, "photo.png", 47),
    ).toThrow("Attachment image width must be between 48 and 10000 pixels.");
  });

  it("preserves other note metadata when saving table widths", () => {
    const metadata = { custom: "keep", table_widths: [null] };
    const widths = [[120, 240]];

    expect(withTableWidths(metadata, widths)).toEqual({
      custom: "keep",
      table_widths: widths,
    });
    expect(readTableWidths(withTableWidths(metadata, widths))).toEqual(widths);
  });

  it("rejects invalid table width metadata", () => {
    expect(() => readTableWidths({ table_widths: [[24]] })).toThrow(
      "Table widths must be between 48 and 1200 pixels.",
    );
  });
});
