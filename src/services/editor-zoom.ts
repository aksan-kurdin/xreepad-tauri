export const DEFAULT_EDITOR_ZOOM = 1;
export const MIN_EDITOR_ZOOM = 0.5;
export const MAX_EDITOR_ZOOM = 2;
export const EDITOR_ZOOM_STEP = 0.1;

export function resetEditorZoom(): number {
  return DEFAULT_EDITOR_ZOOM;
}

export function adjustEditorZoom(current: number, wheelDelta: number): number {
  const direction = wheelDelta < 0 ? 1 : -1;
  const next = current + direction * EDITOR_ZOOM_STEP;
  return Math.min(
    MAX_EDITOR_ZOOM,
    Math.max(MIN_EDITOR_ZOOM, Math.round(next * 100) / 100),
  );
}
