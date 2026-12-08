import type { Box } from '../geometry.js';
import { distance, distanceToBox, distanceToPolygon, distanceToSegment } from '../geometry.js';
import { estimateTextBox, label, labelFont, line, stroke } from '../render.js';
import { userText } from '../texts.js';
import type { Drawing, DrawingToolDefinition, DrawingView, Point } from '../types.js';
import { project } from './common.js';

/** Space between text and the edge of its plate or balloon. */
const PAD = 6;
/** Comment: gap between the point and the balloon, and the tail's base. */
const BALLOON_GAP = 12;
const TAIL_NEAR = 6;
const TAIL_FAR = 16;
const CORNER = 4;
/** Signpost: length of the pole. */
const POLE = 36;
/** Flag mark: pole length and flag size. */
const FLAG_POLE = 24;
const FLAG_WIDTH = 16;
const FLAG_HEIGHT = 10;
const FLAG_NOTCH = 5;
/** Arrow marks: head length and half-width, shaft end and half-width, gap before the text. */
const HEAD = 10;
const HEAD_HALF = 8;
const SHAFT = 22;
const SHAFT_HALF = 3.5;
const ARROW_TEXT_GAP = 4;
/** Price note and marks: radius of the dot on the point. */
const DOT = 3;

const isRtl = (view: DrawingView): boolean => view.direction === 'rtl';
const lineHeight = (fontSize: number): number => Math.round(fontSize * 1.3);

/** Width and height of `text` as the canvas draws it. */
function measure(
  ctx: CanvasRenderingContext2D,
  text: string,
  fontSize: number,
): { width: number; height: number } {
  ctx.font = labelFont(fontSize);
  const lines = text.split('\n');
  return {
    width: Math.max(...lines.map((l) => ctx.measureText(l).width)),
    height: lineHeight(fontSize) * lines.length,
  };
}

/** Width and height of `text` estimated without a canvas (hit testing). */
function estimate(text: string, fontSize: number): { width: number; height: number } {
  const box = estimateTextBox(text, 0, 0, fontSize, 0);
  return { width: box.right, height: box.bottom };
}

function dot(ctx: CanvasRenderingContext2D, p: Point, color: string): void {
  ctx.beginPath();
  ctx.arc(p.x, p.y, DOT, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

/** A rounded plate (filled, then outlined with the line style). */
function plate(ctx: CanvasRenderingContext2D, box: Box, d: Drawing, outline: boolean): void {
  ctx.beginPath();
  ctx.roundRect(box.left, box.top, box.right - box.left, box.bottom - box.top, CORNER);
  ctx.fillStyle = d.style.fillColor;
  ctx.fill();
  if (outline) ctx.stroke();
}

/** Pane-space anchor in pixels. */
const paneAt = (d: Drawing, view: DrawingView): Point => ({
  x: d.points[0]!.time * view.width,
  y: d.points[0]!.price * view.height,
});

/**
 * Text fixed to a place on the pane (stored as fractions of its width and height): it stays put while the
 * chart scrolls and zooms, e.g. for a title or a reminder. In a right-to-left chart the text ends at the point.
 */
export const anchoredText: DrawingToolDefinition = {
  type: 'anchored-text',
  name: 'Anchored Text',
  category: 'annotations',
  points: 1,
  space: 'pane',
  editableText: true,
  defaultText: 'Text',
  defaultStyle: { fontSize: 14 },
  styleFields: ['fill', 'text'],
  handles: (d, view) => [paneAt(d, view)],
  draw(ctx, d, view, state) {
    const p = paneAt(d, view);
    const box = label(ctx, userText(d.text) || ' ', p.x, p.y, {
      color: d.style.textColor,
      fontSize: d.style.fontSize,
      background: d.style.fillColor,
      padding: 4,
      align: isRtl(view) ? 'right' : 'left',
      direction: view.direction,
    });
    if (state.selected || state.hovered) {
      stroke(ctx, { ...d.style, lineWidth: 1, lineStyle: 'dashed' });
      ctx.strokeRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
    }
  },
  distance(d, view, x, y) {
    const p = paneAt(d, view);
    const text = userText(d.text) || ' ';
    const left = isRtl(view) ? p.x - estimate(text, d.style.fontSize).width : p.x;
    return distanceToBox({ x, y }, estimateTextBox(text, left, p.y, d.style.fontSize), true);
  },
};

/** Balloon box and tail for a comment of the given size, above the point and after it in reading order. */
function balloon(
  p: Point,
  size: { width: number; height: number },
  rtl: boolean,
): { box: Box; tail: Point[] } {
  const width = size.width + 2 * PAD;
  const bottom = p.y - BALLOON_GAP;
  const left = rtl ? p.x - width : p.x;
  const s = rtl ? -1 : 1;
  return {
    box: { left, top: bottom - size.height - 2 * PAD, right: left + width, bottom },
    tail: [
      { x: p.x, y: p.y },
      { x: p.x + s * TAIL_NEAR, y: bottom - 1 },
      { x: p.x + s * TAIL_FAR, y: bottom - 1 },
    ],
  };
}

/** A speech balloon pointing at a bar and price. */
export const comment: DrawingToolDefinition = {
  type: 'comment',
  name: 'Comment',
  category: 'annotations',
  points: 1,
  editableText: true,
  defaultText: 'Comment',
  defaultStyle: { fillColor: '#2962ff', textColor: '#ffffff' },
  styleFields: ['line', 'fill', 'text'],
  draw(ctx, d, view, state) {
    const [p] = project(d, view);
    const text = userText(d.text) || ' ';
    const { box, tail } = balloon(p!, measure(ctx, text, d.style.fontSize), isRtl(view));
    stroke(ctx, d.style, state);
    ctx.beginPath();
    ctx.moveTo(tail[1]!.x, tail[1]!.y);
    ctx.lineTo(tail[0]!.x, tail[0]!.y);
    ctx.lineTo(tail[2]!.x, tail[2]!.y);
    ctx.closePath();
    ctx.fillStyle = d.style.fillColor;
    ctx.fill();
    ctx.stroke();
    plate(ctx, box, d, true);
    // Covers the plate's outline where the tail joins it, so balloon and tail read as one shape.
    ctx.beginPath();
    ctx.moveTo(tail[1]!.x, box.bottom - 2);
    ctx.lineTo(tail[1]!.x, tail[1]!.y + 1);
    ctx.lineTo(tail[2]!.x, tail[2]!.y + 1);
    ctx.lineTo(tail[2]!.x, box.bottom - 2);
    ctx.closePath();
    ctx.fill();
    label(ctx, text, box.left + PAD, box.top + PAD, {
      color: d.style.textColor,
      fontSize: d.style.fontSize,
      direction: view.direction,
    });
  },
  distance(d, view, x, y) {
    const [p] = project(d, view);
    const text = userText(d.text) || ' ';
    const { box, tail } = balloon(p!, estimate(text, d.style.fontSize), isRtl(view));
    return Math.min(distanceToBox({ x, y }, box, true), distanceToPolygon({ x, y }, tail, true));
  },
};

/** Pole end and plate of a signpost; the plate goes below the point when it would leave the pane's top. */
function signpostGeometry(
  p: Point,
  size: { width: number; height: number },
): { end: Point; box: Box } {
  const width = size.width + 2 * PAD;
  const height = size.height + 2 * PAD;
  const above = p.y - POLE - height >= 0;
  const end = { x: p.x, y: above ? p.y - POLE : p.y + POLE };
  const top = above ? end.y - height : end.y;
  return {
    end,
    box: { left: p.x - width / 2, top, right: p.x + width / 2, bottom: top + height },
  };
}

/** A sign on a pole standing on a bar and price, for events such as earnings or news. */
export const signpost: DrawingToolDefinition = {
  type: 'signpost',
  name: 'Signpost',
  category: 'annotations',
  points: 1,
  editableText: true,
  defaultText: 'Signpost',
  defaultStyle: { lineColor: '#f7a21b', fillColor: '#f7a21b', textColor: '#131722' },
  styleFields: ['line', 'fill', 'text'],
  draw(ctx, d, view, state) {
    const [p] = project(d, view);
    const text = userText(d.text) || ' ';
    const { end, box } = signpostGeometry(p!, measure(ctx, text, d.style.fontSize));
    stroke(ctx, d.style, state);
    line(ctx, p!, end);
    dot(ctx, p!, d.style.lineColor);
    stroke(ctx, { ...d.style, lineStyle: 'solid' }, state);
    plate(ctx, box, d, true);
    label(ctx, text, p!.x, box.top + PAD, {
      color: d.style.textColor,
      fontSize: d.style.fontSize,
      align: 'center',
      direction: view.direction,
    });
  },
  distance(d, view, x, y) {
    const [p] = project(d, view);
    const { end, box } = signpostGeometry(p!, estimate(userText(d.text) || ' ', d.style.fontSize));
    return Math.min(
      distanceToBox({ x, y }, box, true),
      Math.max(0, distanceToSegment({ x, y }, p!, end) - d.style.lineWidth / 2),
    );
  },
};

/** Pole top and the swallow-tailed flag, waving after the pole in reading order. */
function flagGeometry(p: Point, rtl: boolean): { top: Point; flag: Point[] } {
  const s = rtl ? -1 : 1;
  const top = { x: p.x, y: p.y - FLAG_POLE };
  return {
    top,
    flag: [
      top,
      { x: p.x + s * FLAG_WIDTH, y: top.y },
      { x: p.x + s * (FLAG_WIDTH - FLAG_NOTCH), y: top.y + FLAG_HEIGHT / 2 },
      { x: p.x + s * FLAG_WIDTH, y: top.y + FLAG_HEIGHT },
      { x: p.x, y: top.y + FLAG_HEIGHT },
    ],
  };
}

/** A small flag on a bar and price: a marker without text. */
export const flagMark: DrawingToolDefinition = {
  type: 'flag-mark',
  name: 'Flag Mark',
  category: 'annotations',
  points: 1,
  defaultStyle: { lineColor: '#f23645' },
  styleFields: ['line'],
  draw(ctx, d, view, state) {
    const [p] = project(d, view);
    const { top, flag } = flagGeometry(p!, isRtl(view));
    stroke(ctx, { ...d.style, lineStyle: 'solid' }, state);
    line(ctx, p!, top);
    ctx.beginPath();
    flag.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.closePath();
    ctx.fillStyle = d.style.lineColor;
    ctx.fill();
    dot(ctx, p!, d.style.lineColor);
  },
  distance(d, view, x, y) {
    const [p] = project(d, view);
    const { top, flag } = flagGeometry(p!, isRtl(view));
    return Math.min(
      distanceToPolygon({ x, y }, flag, true),
      Math.max(0, distanceToSegment({ x, y }, p!, top) - d.style.lineWidth / 2),
      Math.max(0, distance({ x, y }, p!) - DOT),
    );
  },
};

/** Outline of an arrow whose tip is on the point; `dir` 1 points up (arrow below), −1 points down. */
function arrowOutline(p: Point, dir: 1 | -1): Point[] {
  const y = (dy: number): number => p.y + dir * dy;
  return [
    { x: p.x, y: p.y },
    { x: p.x + HEAD_HALF, y: y(HEAD) },
    { x: p.x + SHAFT_HALF, y: y(HEAD) },
    { x: p.x + SHAFT_HALF, y: y(SHAFT) },
    { x: p.x - SHAFT_HALF, y: y(SHAFT) },
    { x: p.x - SHAFT_HALF, y: y(HEAD) },
    { x: p.x - HEAD_HALF, y: y(HEAD) },
  ];
}

function arrowMark(type: string, name: string, dir: 1 | -1, color: string): DrawingToolDefinition {
  /** Top of the text box: under an up arrow, over a down arrow. */
  const textTop = (p: Point, height: number): number =>
    dir === 1 ? p.y + SHAFT + ARROW_TEXT_GAP : p.y - SHAFT - ARROW_TEXT_GAP - height;
  return {
    type,
    name,
    category: 'annotations',
    points: 1,
    editableText: true,
    defaultText: '',
    defaultStyle: { fillColor: color, textColor: color },
    styleFields: ['fill', 'text'],
    draw(ctx, d, view, state) {
      const [p] = project(d, view);
      const outline = arrowOutline(p!, dir);
      ctx.beginPath();
      outline.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.closePath();
      ctx.fillStyle = d.style.fillColor;
      ctx.fill();
      if (state.selected || state.hovered) {
        stroke(ctx, { ...d.style, lineColor: d.style.fillColor, lineWidth: 1, lineStyle: 'solid' });
        ctx.stroke();
      }
      const text = userText(d.text);
      if (!text) return;
      label(ctx, text, p!.x, textTop(p!, measure(ctx, text, d.style.fontSize).height), {
        color: d.style.textColor,
        fontSize: d.style.fontSize,
        align: 'center',
        direction: view.direction,
      });
    },
    distance(d, view, x, y) {
      const [p] = project(d, view);
      const shape = distanceToPolygon({ x, y }, arrowOutline(p!, dir), true);
      const text = userText(d.text);
      if (!text) return shape;
      const size = estimate(text, d.style.fontSize);
      const box = estimateTextBox(
        text,
        p!.x - size.width / 2,
        textTop(p!, size.height),
        d.style.fontSize,
        0,
      );
      return Math.min(shape, distanceToBox({ x, y }, box, true));
    },
  };
}

/** An arrow pointing up at a bar and price from below, with optional text under it. */
export const arrowMarkUp = arrowMark('arrow-mark-up', 'Arrow Mark Up', 1, '#089981');
/** An arrow pointing down at a bar and price from above, with optional text over it. */
export const arrowMarkDown = arrowMark('arrow-mark-down', 'Arrow Mark Down', -1, '#f23645');

/** The price note's label: the first point's price in the chart's digits, then the note as typed. */
function priceNoteText(d: Drawing, view: DrawingView): string {
  const formatted = view.formatPrice(d.points[0]!.price);
  const price = view.localizeDigits ? view.localizeDigits(formatted) : formatted;
  const note = userText(d.text);
  return note ? `${price} · ${note}` : price;
}

/**
 * A line from a price point to a label showing that price and a note. The label sits after the second point,
 * on the side away from the first.
 */
export const priceNote: DrawingToolDefinition = {
  type: 'price-note',
  name: 'Price Note',
  category: 'annotations',
  points: 2,
  editableText: true,
  defaultText: '',
  defaultStyle: { fillColor: '#2962ff', textColor: '#ffffff' },
  styleFields: ['line', 'fill', 'text'],
  draw(ctx, d, view, state) {
    const [a, b] = project(d, view);
    stroke(ctx, d.style, state);
    line(ctx, a!, b!);
    dot(ctx, a!, d.style.lineColor);
    // The plate's edge, not its text, starts at the second point, so the handle there covers no letters.
    const after = b!.x >= a!.x;
    label(ctx, priceNoteText(d, view), after ? b!.x + PAD : b!.x - PAD, b!.y, {
      color: d.style.textColor,
      fontSize: d.style.fontSize,
      align: after ? 'left' : 'right',
      baseline: 'middle',
      background: d.style.fillColor,
      padding: PAD,
      direction: view.direction,
    });
  },
  distance(d, view, x, y) {
    const [a, b] = project(d, view);
    const text = priceNoteText(d, view);
    const size = estimate(text, d.style.fontSize);
    const left = b!.x >= a!.x ? b!.x + PAD : b!.x - PAD - size.width;
    const box = estimateTextBox(text, left, b!.y - size.height / 2, d.style.fontSize, PAD);
    return Math.min(
      distanceToBox({ x, y }, box, true),
      distanceToSegment({ x, y }, a!, b!),
      Math.max(0, distance({ x, y }, a!) - DOT),
    );
  },
};

export const markTools = [
  anchoredText,
  comment,
  signpost,
  flagMark,
  arrowMarkUp,
  arrowMarkDown,
  priceNote,
];
