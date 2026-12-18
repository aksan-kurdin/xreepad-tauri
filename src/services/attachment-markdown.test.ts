import { describe, expect, it } from "vitest";
import {
  attachmentMarkdownLink,
  insertMarkdownLinks,
} from "./attachment-markdown";

describe("attachment Markdown helpers", () => {
  it("escapes image labels and uses the notebook-relative attachment path", () => {
    expect(
      attachmentMarkdownLink("screen[1].png", "id.png", "image/png"),
    ).toBe("![screen\\[1\\].png](attachments/id.png)");
  });

  it("inserts links at a selection and returns the caret after the inserted links", () => {
    const inserted = "[one](attachments/1.txt)\n[two](attachments/2.txt)";
    const result = insertMarkdownLinks(
      "before old after",
      7,
      10,
      inserted.split("\n"),
    );

    expect(result.markdown).toBe(
      `before \n\n${inserted}\n\n after`,
    );
    expect(result.caret).toBe("before \n\n".length + inserted.length);
  });
});
