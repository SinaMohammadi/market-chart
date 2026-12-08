import { useEffect, useState } from 'react';
import { CandlestickSeries, Chart } from '@market-chart/react';
import type { ChartApi } from '@market-chart/core';
import {
  ALIGN_EDGES,
  ERASER_TOOL,
  RULER_TOOL,
  getDrawingManager,
} from '@market-chart/drawing-tools';
import type {
  AlignEdge,
  DrawingManager,
  DrawingsSnapshot,
  MagnetMode,
} from '@market-chart/drawing-tools';
import { useDrawingToolbar } from '@market-chart/drawing-tools/react';
import { syntheticBars } from '../data';

const CATEGORY_LABELS: Record<string, string> = {
  lines: 'Lines',
  shapes: 'Shapes',
  freehand: 'Freehand',
  annotations: 'Text',
  measure: 'Measure',
  fibonacci: 'Fibonacci',
  gann: 'Gann',
  patterns: 'Patterns',
};

/** A toolbar rendered by the app from the headless `useDrawingToolbar` state. */
function Toolbar({ chart }: { chart: ChartApi | null }) {
  const state = useDrawingToolbar(chart);
  const m = state.manager;
  if (!m) return null;
  const selected = state.selection.length > 0;
  const nameOf = (type: string) =>
    m.tools().find((t) => t.type === type)?.name ??
    (type === ERASER_TOOL ? 'Eraser' : type === RULER_TOOL ? 'Ruler' : type);
  const favorite = state.activeTool !== null && state.favorites.includes(state.activeTool);
  return (
    <div className="toolbar" style={{ alignItems: 'stretch' }}>
      <button aria-pressed={state.activeTool === null} onClick={() => m.setActiveTool(null)}>
        Cursor
      </button>
      {state.favorites.map((type) => (
        <button
          key={type}
          aria-pressed={state.activeTool === type}
          title="Favorite tool"
          onClick={() => m.setActiveTool(state.activeTool === type ? null : type)}
        >
          ★ {nameOf(type)}
        </button>
      ))}
      {state.groups.map((group) => {
        const active = group.tools.find((t) => t.type === state.activeTool);
        return (
          <select
            key={group.category}
            value={active?.type ?? ''}
            aria-label={CATEGORY_LABELS[group.category]}
            style={active ? { borderColor: 'var(--accent)', color: '#fff' } : undefined}
            onChange={(e) => m.setActiveTool(e.target.value || null)}
          >
            <option value="">{CATEGORY_LABELS[group.category]}</option>
            {group.tools.map((t) => (
              <option key={t.type} value={t.type}>
                {t.name}
              </option>
            ))}
          </select>
        );
      })}
      <button
        aria-pressed={state.activeTool === ERASER_TOOL}
        onClick={() => m.setActiveTool(state.activeTool === ERASER_TOOL ? null : ERASER_TOOL)}
      >
        Eraser
      </button>
      <button
        aria-pressed={state.activeTool === RULER_TOOL}
        title="Or Shift+drag on the chart"
        onClick={() => m.setActiveTool(state.activeTool === RULER_TOOL ? null : RULER_TOOL)}
      >
        Ruler
      </button>
      <select
        value={state.magnet}
        aria-label="Magnet"
        onChange={(e) => m.setMagnet(e.target.value as MagnetMode)}
      >
        <option value="off">Magnet: off</option>
        <option value="weak">Magnet: weak</option>
        <option value="strong">Magnet: strong</option>
      </select>
      <button disabled={!state.canUndo} onClick={() => m.undo()}>
        Undo
      </button>
      <button disabled={!state.canRedo} onClick={() => m.redo()}>
        Redo
      </button>
      <button disabled={!selected} onClick={() => m.deleteSelected()}>
        Delete
      </button>
      <button
        disabled={!selected}
        onClick={() => m.setLocked(!state.selection.every((id) => m.get(id)?.locked))}
      >
        Lock
      </button>
      <button disabled={state.selection.length < 2} onClick={() => m.group()}>
        Group
      </button>
      <button disabled={!selected} onClick={() => m.bringToFront()}>
        Front
      </button>
      <button disabled={!selected} onClick={() => m.sendToBack()}>
        Back
      </button>
      <button disabled={!selected} title="Or Alt+drag a drawing" onClick={() => m.duplicate()}>
        Duplicate
      </button>
      <select
        value=""
        aria-label="Align"
        disabled={state.selection.length < 2}
        onChange={(e) => e.target.value && m.align(e.target.value as AlignEdge)}
      >
        <option value="">Align…</option>
        {ALIGN_EDGES.map((edge) => (
          <option key={edge} value={edge}>
            {edge}
          </option>
        ))}
      </select>
      <button
        aria-pressed={state.drawingsLocked}
        onClick={() => m.setDrawingsLocked(!state.drawingsLocked)}
      >
        Lock all
      </button>
      <button
        aria-pressed={state.drawingsHidden}
        onClick={() => m.setDrawingsHidden(!state.drawingsHidden)}
      >
        Hide all
      </button>
      <button
        disabled={state.activeTool === null}
        aria-pressed={favorite}
        title="Add the active tool to the favorites, or remove it"
        onClick={() => state.activeTool && m.setFavoriteTool(state.activeTool, !favorite)}
      >
        {favorite ? '★ Unfavorite' : '☆ Favorite'}
      </button>
    </div>
  );
}

/** Inline editor shown when a text tool asks for text (`textEdit` event). */
function TextEditor({ manager }: { manager: DrawingManager | null }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [value, setValue] = useState('');
  useEffect(() => {
    if (!manager) return;
    return manager.on('textEdit', ({ id }) => {
      setEditing(id);
      setValue(manager.get(id)?.text ?? '');
    });
  }, [manager]);
  if (!manager || !editing) return null;
  const apply = () => {
    if (manager.get(editing)) manager.setText(editing, value);
    setEditing(null);
  };
  return (
    <div className="toolbar">
      <span className="desc" style={{ margin: 0 }}>
        Text:
      </span>
      <input
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && apply()}
        style={{
          background: '#1b1f29',
          color: 'var(--text)',
          border: '1px solid var(--border)',
          borderRadius: 6,
          padding: '5px 8px',
          minWidth: 260,
        }}
      />
      <button onClick={apply}>Apply</button>
      <button onClick={() => setEditing(null)}>Cancel</button>
    </div>
  );
}

export function DrawingsExample() {
  const bars = syntheticBars('BTCUSDT', 800);
  const [chart, setChart] = useState<ChartApi | null>(null);
  const manager = chart ? getDrawingManager(chart, { magnet: 'weak' }) : null;
  const [saved, setSaved] = useState<DrawingsSnapshot | null>(null);
  const [report, setReport] = useState('');

  // A few starter drawings so the example is not empty.
  useEffect(() => {
    if (!manager || manager.list().length) return;
    const t = (i: number) => bars[bars.length - i]!.time;
    const p = (i: number) => bars[bars.length - i]!.close;
    manager.add({
      type: 'fib-retracement',
      points: [
        { time: t(90), price: p(90) },
        { time: t(40), price: p(40) },
      ],
    });
    manager.add({
      type: 'trend-line',
      points: [
        { time: t(120), price: p(120) },
        { time: t(60), price: p(60) },
      ],
      style: { lineColor: '#ff9800' },
    });
    manager.add({
      type: 'long-position',
      points: [
        { time: t(25), price: p(25) },
        { time: t(5), price: p(25) * 1.03 },
        { time: t(5), price: p(25) * 0.985 },
      ],
    });
    manager.add({
      type: 'callout',
      points: [
        { time: t(70), price: p(70) },
        { time: t(78), price: p(70) * 1.03 },
      ],
      text: 'Double-click to edit',
    });
    // An info line: price change, bars, time, angle and length between two closes.
    manager.add({
      type: 'info-line',
      points: [
        { time: t(115), price: p(115) },
        { time: t(95), price: p(95) },
      ],
      style: { lineColor: '#9c27b0' },
    });
    // A closed polyline (the first point repeated at the end) around a stretch of bars.
    manager.add({
      type: 'polyline',
      points: [
        { time: t(160), price: p(160) * 0.98 },
        { time: t(140), price: p(140) * 1.02 },
        { time: t(125), price: p(125) * 0.99 },
        { time: t(160), price: p(160) * 0.98 },
      ],
      style: { lineColor: '#089981', fillColor: 'rgba(8, 153, 129, 0.12)' },
    });
    // A highlighter stroke under the last bars, with times between bars like a real stroke.
    const step = bars[1]!.time - bars[0]!.time;
    manager.add({
      type: 'highlighter',
      points: Array.from({ length: 24 }, (_, i) => ({
        time: t(30) + i * step * 0.75,
        price: p(30) * (0.97 + 0.004 * Math.sin(i / 3)),
      })),
    });
    // Text fixed to the top-left corner of the pane: it stays there while the chart scrolls.
    manager.add({
      type: 'anchored-text',
      points: [{ time: 0.02, price: 0.03 }],
      text: 'Simulated data',
    });
    // Marks on single bars: a signpost above a bar, an arrow under one, and a price note with its price.
    manager.add({
      type: 'signpost',
      points: [{ time: t(50), price: bars[bars.length - 50]!.high * 1.002 }],
      text: 'Event',
    });
    manager.add({
      type: 'arrow-mark-up',
      points: [{ time: t(45), price: bars[bars.length - 45]!.low * 0.998 }],
      text: 'Breakout',
    });
    manager.add({
      type: 'price-note',
      points: [
        { time: t(105), price: p(105) },
        { time: t(98), price: p(105) * 1.025 },
      ],
      text: 'Support',
    });
    // An anchored VWAP from a bar 100 bars back, with its ±1σ band shown.
    manager.add({
      type: 'anchored-vwap',
      points: [{ time: t(100), price: p(100) }],
      style: {
        levels: [
          { value: 1, visible: true },
          { value: 2, visible: false },
        ],
      },
    });
    // The rise under the long position copied after the last bar, and a forecast 30 bars ahead.
    const last = bars[bars.length - 1]!;
    manager.add({
      type: 'bars-pattern',
      points: [
        { time: t(25), price: p(25) },
        { time: t(15), price: p(15) },
        { time: last.time + 3 * step, price: last.close },
      ],
    });
    manager.add({
      type: 'forecast',
      points: [
        { time: last.time, price: last.close },
        { time: last.time + 30 * step, price: last.close * 1.03 },
      ],
    });
  }, [manager, bars]);

  return (
    <>
      <Toolbar chart={chart} />
      <TextEditor manager={manager} />
      <div className="card" style={{ marginBottom: 10 }}>
        <Chart height={560} ref={setChart}>
          <CandlestickSeries data={bars} />
        </Chart>
      </div>
      <div className="toolbar">
        <button disabled={!manager} onClick={() => manager && setSaved(manager.serialize())}>
          Save drawings
        </button>
        <button
          disabled={!manager || !saved}
          onClick={() => {
            if (!manager || !saved) return;
            const result = manager.load(saved);
            setReport(
              `Loaded ${result.loaded} drawing(s)${result.errors.length ? `, skipped ${result.errors.length}` : ''}.`,
            );
          }}
        >
          Load saved
        </button>
        <button disabled={!manager} onClick={() => manager?.clear()}>
          Clear all
        </button>
        <span className="desc" style={{ margin: 0 }}>
          {report ||
            'Pick a tool, then click (or drag) on the chart. Shift-click adds to the selection; Ctrl+Z / Ctrl+Shift+Z, Ctrl+C / Ctrl+V, Ctrl+A, the arrow keys (Shift: 10 bars), Delete and Esc work when the chart has focus; Alt+drag copies a drawing.'}
        </span>
      </div>
    </>
  );
}
