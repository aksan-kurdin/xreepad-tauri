export type AiTarget = {
  notebookPath: string;
  noteId: string;
};

export class AiOperationGate {
  private activeOperationId: string | null = null;

  start(operationId: string): boolean {
    if (this.activeOperationId !== null) return false;
    this.activeOperationId = operationId;
    return true;
  }

  finish(operationId: string): void {
    if (this.activeOperationId === operationId) {
      this.activeOperationId = null;
    }
  }
}

export function isAiTargetCurrent(
  target: AiTarget,
  active: AiTarget | null,
): boolean {
  return (
    active !== null &&
    target.notebookPath === active.notebookPath &&
    target.noteId === active.noteId
  );
}
