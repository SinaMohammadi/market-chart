import type { Unsubscribe } from '@market-chart/core';
import type { DrawingManager } from './manager.js';
import type { Drawing } from './types.js';

export interface LinkDrawingsOptions {
  /** Which drawings are shared (default: all). */
  readonly filter?: (drawing: Drawing) => boolean;
  /**
   * The series of `target` a shared drawing attaches to; undefined uses the target chart's main series
   * (default).
   */
  readonly seriesFor?: (drawing: Drawing, target: DrawingManager) => string | undefined;
  /** Called when a drawing could not be shared to a chart (for example an unknown tool there). */
  readonly onError?: (error: unknown, drawing: Drawing, target: DrawingManager) => void;
}

/**
 * Shares drawings between charts, for example the charts of a layout that show the same symbol on different
 * intervals: adding, editing, moving or removing a drawing on one chart does the same on the others. Drawings
 * keep their id on every chart, and their anchors are times and prices, so they line up on any interval.
 * Drawings that already exist are shared when linking. Selection is not shared. Returns `unlink`.
 */
export function linkDrawings(
  managers: readonly DrawingManager[],
  options: LinkDrawingsOptions = {},
): Unsubscribe {
  const filter = options.filter ?? (() => true);
  /** What each manager's shared drawings were after the last sync, to tell what changed. */
  const known = new Map<DrawingManager, Map<string, Drawing>>();
  let syncing = false;

  const snapshot = (m: DrawingManager): Map<string, Drawing> =>
    new Map(
      m
        .list()
        .filter(filter)
        .map((d) => [d.id, d]),
    );

  const copyTo = (target: DrawingManager, d: Drawing): void => {
    const seriesId = options.seriesFor?.(d, target);
    const existing = target.get(d.id);
    try {
      if (existing)
        target.update(d.id, {
          points: d.points,
          style: d.style,
          text: d.text,
          locked: d.locked,
          visible: d.visible,
          zIndex: d.zIndex,
          groupId: d.groupId,
          ...(seriesId !== undefined ? { seriesId } : {}),
        });
      else
        target.add({
          id: d.id,
          type: d.type,
          points: d.points,
          style: d.style,
          text: d.text,
          locked: d.locked,
          visible: d.visible,
          zIndex: d.zIndex,
          groupId: d.groupId,
          ...(seriesId !== undefined ? { seriesId } : {}),
        });
    } catch (error) {
      options.onError?.(error, d, target);
    }
  };

  const propagate = (source: DrawingManager): void => {
    if (syncing) return;
    const current = snapshot(source);
    const previous = known.get(source) ?? new Map<string, Drawing>();
    known.set(source, current);
    const changed = [...current.values()].filter((d) => previous.get(d.id) !== d);
    const removed = [...previous.keys()].filter((id) => !current.has(id));
    if (!changed.length && !removed.length) return;
    syncing = true;
    try {
      for (const target of managers) {
        if (target === source) continue;
        for (const d of changed) copyTo(target, d);
        const gone = removed.filter((id) => target.get(id));
        if (gone.length) {
          try {
            target.remove(gone);
          } catch (error) {
            options.onError?.(error, previous.get(gone[0]!)!, target);
          }
        }
        known.set(target, snapshot(target));
      }
    } finally {
      syncing = false;
    }
  };

  // Share what exists already: each chart gets the drawings it does not have yet. Then follow changes.
  syncing = true;
  try {
    const existing = managers.map((m) => [...snapshot(m).values()]);
    managers.forEach((target) => {
      existing.forEach((drawings, i) => {
        if (managers[i] === target) return;
        for (const d of drawings) if (!target.get(d.id)) copyTo(target, d);
      });
    });
  } finally {
    syncing = false;
  }
  for (const m of managers) known.set(m, snapshot(m));
  const offs = managers.map((m) => m.on('change', () => propagate(m)));
  return () => {
    for (const off of offs.splice(0)) off();
  };
}
