import type { Drawing } from './types.js';

/** One drawing's state before and after a change (null = did not exist). */
export interface DrawingChange {
  readonly id: string;
  readonly before: Drawing | null;
  readonly after: Drawing | null;
}

/** Undo/redo stack of change sets. Drawings are immutable, so entries just keep object references. */
export class DrawingHistory {
  private undoStack: DrawingChange[][] = [];
  private redoStack: DrawingChange[][] = [];
  /** Merge key and time of the last entry (see `push`). */
  private last: { key: string; time: number } | null = null;

  constructor(private readonly limit = 200) {}

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /**
   * Records changes as one entry. With a `mergeKey`, changes pushed with the same key within `mergeWindow` ms
   * of the previous ones join that entry (each drawing keeps its first `before`), so a run of key presses is
   * one undo step.
   */
  push(
    changes: readonly DrawingChange[],
    mergeKey?: string,
    now = Date.now(),
    mergeWindow = 1000,
  ): void {
    const effective = changes.filter((c) => c.before !== c.after);
    if (!effective.length) return;
    const last = this.last;
    const previous = this.undoStack[this.undoStack.length - 1];
    this.last = mergeKey ? { key: mergeKey, time: now } : null;
    this.redoStack = [];
    if (mergeKey && last && previous && last.key === mergeKey && now - last.time <= mergeWindow) {
      const merged = new Map(previous.map((c) => [c.id, c]));
      for (const c of effective) {
        const earlier = merged.get(c.id);
        merged.set(c.id, earlier ? { id: c.id, before: earlier.before, after: c.after } : c);
      }
      this.undoStack[this.undoStack.length - 1] = [...merged.values()];
      return;
    }
    this.undoStack.push([...effective]);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
  }

  /** Returns the changes to apply to undo the last entry (already inverted). */
  undo(): DrawingChange[] | null {
    this.last = null;
    const entry = this.undoStack.pop();
    if (!entry) return null;
    this.redoStack.push(entry);
    return entry.map((c) => ({ id: c.id, before: c.after, after: c.before })).reverse();
  }

  redo(): DrawingChange[] | null {
    this.last = null;
    const entry = this.redoStack.pop();
    if (!entry) return null;
    this.undoStack.push(entry);
    return entry;
  }

  clear(): void {
    this.last = null;
    this.undoStack = [];
    this.redoStack = [];
  }
}
