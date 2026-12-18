export function canAcceptTextDrop(types: ArrayLike<string>): boolean {
  return !Array.from(types).some((type) => type.toLowerCase() === "files");
}

export function hasFileDrop(types: ArrayLike<string>): boolean {
  return Array.from(types).some((type) => type.toLowerCase() === "files");
}

export function readDroppedPlainText(
  dataTransfer: Pick<DataTransfer, "getData">,
): string {
  const plainText = dataTransfer.getData("text/plain");
  if (plainText !== "") return plainText;

  const html = dataTransfer.getData("text/html");
  if (html === "") return "";

  const parsed = new DOMParser().parseFromString(html, "text/html");
  parsed.querySelectorAll("script,style").forEach((node) => node.remove());
  const body = parsed.body;
  return body.innerText ?? body.textContent ?? "";
}

export async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

export function insertDroppedPlainText(
  content: string,
  start: number,
  end: number,
  text: string,
): { content: string; caret: number } {
  const selectionStart = Math.max(0, Math.min(start, end, content.length));
  const selectionEnd = Math.max(
    selectionStart,
    Math.min(Math.max(start, end), content.length),
  );
  return {
    content:
      content.slice(0, selectionStart) + text + content.slice(selectionEnd),
    caret: selectionStart + text.length,
  };
}
