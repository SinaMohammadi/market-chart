import { useState } from 'react';
import { builtInTools } from '@market-chart/drawing-tools';
import { en } from '@market-chart/i18n';
import { iconPath, toolIcon } from '@market-chart/ui';
import Drawings from '../demos/Drawings';

const CATEGORIES = [...new Set(builtInTools.map((t) => t.category))];
/** "3 points", "2–100 points", "freehand stroke" or "1 point on the pane". */
const pointsText = (t: (typeof builtInTools)[number]): string => {
  if (t.input === 'freehand') return 'freehand stroke';
  if (t.space === 'pane') return `${t.points} point on the pane`;
  if (t.maxPoints) return `${t.points}–${t.maxPoints} points`;
  return `${t.points} ${t.points === 1 ? 'point' : 'points'}`;
};
const name = (type: string, fallback: string) =>
  ((en as Record<string, unknown>)[`tool.${type}`] as string | undefined) ?? fallback;

/** Generated from `builtInTools`. Choose a tool, then click on the chart to place it. */
export default function DrawingToolsReference() {
  const [tool, setTool] = useState('fib-retracement');
  return (
    <>
      <p>
        {builtInTools.length} tools in {CATEGORIES.length} categories. Every drawing is stored as
        anchors in time and price, so it stays in place when you zoom, scroll or change the
        timeframe; anchored text is the exception and keeps its place on the screen. The eraser is a
        mode of the manager rather than a tool: <code>setActiveTool(ERASER_TOOL)</code>, then press
        or drag over drawings to remove them. The measure ruler is one too: Shift+drag on the chart,
        or <code>setActiveTool(RULER_TOOL)</code> and drag, to see the price change, bars and time
        between two points without making a drawing.
      </p>
      <p>
        With drawings selected, the arrow keys move them a bar left or right (Shift: 10 bars) or a
        pixel up or down, Ctrl+A (⌘A) selects every drawing, Alt+drag copies the drawings under the
        pointer, and <code>duplicate()</code>, <code>align(edge)</code> and{' '}
        <code>setStyle(style)</code> act on the whole selection as one undo step.{' '}
        <code>setDrawingsLocked(true)</code> and <code>setDrawingsHidden(true)</code> lock or hide
        everything at once. Favourite tools, each tool&apos;s default style and named style
        templates are kept by the manager (<code>toolPreferences()</code>), and{' '}
        <code>createSymbolDrawings(manager)</code> keeps separate drawings for each symbol.
      </p>
      <div className="sticky-preview">
        <Drawings key={tool} tool={tool} />
      </div>
      {CATEGORIES.map((category) => (
        <section key={category}>
          <h2 id={category}>{category}</h2>
          <div className="tool-grid">
            {builtInTools
              .filter((t) => t.category === category)
              .map((t) => (
                <button
                  key={t.type}
                  type="button"
                  className="tool-card"
                  aria-pressed={tool === t.type}
                  onClick={() => setTool(t.type)}
                >
                  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                    <path d={iconPath(toolIcon(t.type))} />
                  </svg>
                  <span>
                    <b>{name(t.type, t.name)}</b>
                    <small>
                      <code>{t.type}</code> · {pointsText(t)}
                    </small>
                  </span>
                </button>
              ))}
          </div>
        </section>
      ))}
    </>
  );
}
