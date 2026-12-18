export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function withAttachmentSummary(
  metadata: Record<string, unknown>,
  storedName: string,
  summary: string,
): Record<string, unknown> {
  const existing = metadata.attachment_summaries;
  if (existing !== undefined && !isRecord(existing)) {
    throw new Error("Attachment summary metadata must be a JSON object.");
  }
  return {
    ...metadata,
    attachment_summaries: {
      ...(isRecord(existing) ? existing : {}),
      [storedName]: summary,
    },
  };
}

export type AttachmentDisplayMode = "hidden" | "inline";

function readMetadataRecord(
  metadata: Record<string, unknown>,
  key: string,
  message: string,
): Record<string, unknown> {
  const value = metadata[key];
  if (value === undefined) return {};
  if (!isRecord(value)) throw new Error(message);
  return value;
}

export function withAttachmentImageWidth(
  metadata: Record<string, unknown>,
  storedName: string,
  width: number,
): Record<string, unknown> {
  if (!Number.isInteger(width) || width < 48 || width > 10_000) {
    throw new Error("Attachment image width must be between 48 and 10000 pixels.");
  }
  const existing = readMetadataRecord(
    metadata,
    "image_widths",
    "Attachment image width metadata must be a JSON object.",
  );
  if (
    Object.values(existing).some(
      (value) =>
        typeof value !== "number" ||
        !Number.isInteger(value) ||
        value < 48 ||
        value > 10_000,
    )
  ) {
    throw new Error("Attachment image width metadata contains an invalid width.");
  }
  return {
    ...metadata,
    image_widths: { ...existing, [storedName]: width },
  };
}

export function withAttachmentDisplayMode(
  metadata: Record<string, unknown>,
  storedName: string,
  mode: AttachmentDisplayMode,
): Record<string, unknown> {
  const existing = readMetadataRecord(
    metadata,
    "attachment_display_modes",
    "Attachment display mode metadata must be a JSON object.",
  );
  if (
    Object.values(existing).some(
      (value) => value !== "hidden" && value !== "inline",
    )
  ) {
    throw new Error("Attachment display mode metadata contains an invalid mode.");
  }
  return {
    ...metadata,
    attachment_display_modes: { ...existing, [storedName]: mode },
  };
}

export type TableWidths = Array<number[] | null>;

export function readTableWidths(metadata: Record<string, unknown>): TableWidths {
  const value = metadata.table_widths;
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new Error("Table width metadata must be an array.");
  }
  return value.map((widths) => {
    if (widths === null) return null;
    if (
      !Array.isArray(widths) ||
      !widths.every(
        (width) =>
          typeof width === "number" &&
          Number.isFinite(width) &&
          width >= 48 &&
          width <= 1200,
      )
    ) {
      throw new Error("Table widths must be between 48 and 1200 pixels.");
    }
    return widths;
  });
}

export function withTableWidths(
  metadata: Record<string, unknown>,
  widths: TableWidths,
): Record<string, unknown> {
  const validated = widths.map((tableWidths) => {
    if (tableWidths === null) return null;
    if (
      !tableWidths.every(
        (width) =>
          Number.isFinite(width) && width >= 48 && width <= 1200,
      )
    ) {
      throw new Error("Table widths must be between 48 and 1200 pixels.");
    }
    return [...tableWidths];
  });
  return { ...metadata, table_widths: validated };
}
