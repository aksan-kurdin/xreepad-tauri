export function getRecentNotebookPaths(
  settings: Record<string, unknown>,
): string[] {
  const recent = settings.recentNotebooks;
  return Array.isArray(recent)
    ? recent.filter(
        (path): path is string =>
          typeof path === "string" && path.trim().length > 0,
      )
    : [];
}

export function getLastOpenedNotebookPath(
  settings: Record<string, unknown>,
): string | null {
  return getRecentNotebookPaths(settings)[0] ?? null;
}
