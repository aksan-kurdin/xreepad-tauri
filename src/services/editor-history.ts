export type EditorHistory = {
  undo: string[];
  redo: string[];
  current: string;
  lastRecordedAt: number;
};

const HISTORY_LIMIT = 100;
const HISTORY_GROUP_WINDOW_MS = 750;

export function createEditorHistory(markdown: string): EditorHistory {
  return {
    undo: [],
    redo: [],
    current: markdown,
    lastRecordedAt: 0,
  };
}

export function recordEditorChange(
  history: EditorHistory,
  markdown: string,
  now: number,
): void {
  if (history.current === markdown) return;
  if (now - history.lastRecordedAt > HISTORY_GROUP_WINDOW_MS) {
    history.undo.push(history.current);
    if (history.undo.length > HISTORY_LIMIT) history.undo.shift();
  }
  history.redo = [];
  history.current = markdown;
  history.lastRecordedAt = now;
}

export function stepEditorHistory(
  history: EditorHistory,
  direction: -1 | 1,
  now: number,
): string | null {
  const source = direction < 0 ? history.undo : history.redo;
  if (!source.length) return null;
  const next = source.pop()!;
  if (direction < 0) history.redo.push(history.current);
  else history.undo.push(history.current);
  history.current = next;
  history.lastRecordedAt = now;
  return next;
}
