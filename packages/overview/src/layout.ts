/** A rectangle in CSS px. */
export interface LayoutRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const EMPTY = (r: LayoutRect): LayoutRect => ({ x: r.x, y: r.y, width: 0, height: 0 });

/** Worst aspect ratio of a row of areas laid along a side of length `side`. */
function worst(sum: number, min: number, max: number, side: number): number {
  const s2 = sum * sum;
  const w2 = side * side;
  return Math.max((w2 * max) / s2, s2 / (w2 * min));
}

/**
 * Squarified treemap (Bruls, Huizing and van Wijk): rectangles with areas proportional to `values` that fill
 * `rect` with aspect ratios close to 1. Results are in input order; values that are not positive and finite
 * get an empty rectangle. Larger values are placed first (top left).
 */
export function squarify(values: readonly number[], rect: LayoutRect): LayoutRect[] {
  const out: LayoutRect[] = values.map(() => EMPTY(rect));
  const order = values
    .map((_, i) => i)
    .filter((i) => Number.isFinite(values[i]!) && values[i]! > 0)
    .sort((a, b) => values[b]! - values[a]! || a - b);
  const total = order.reduce((s, i) => s + values[i]!, 0);
  if (!(total > 0) || !(rect.width > 0) || !(rect.height > 0)) return out;
  const scale = (rect.width * rect.height) / total;
  const areas = order.map((i) => values[i]! * scale);
  let { x, y, width: w, height: h } = rect;

  const place = (from: number, to: number, sum: number): void => {
    if (w >= h) {
      // A column on the left of the remaining space.
      const cw = h > 0 ? Math.min(w, sum / h) : 0;
      let cy = y;
      for (let k = from; k < to; k++) {
        const rh = cw > 0 ? areas[k]! / cw : 0;
        out[order[k]!] = { x, y: cy, width: cw, height: k === to - 1 ? y + h - cy : rh };
        cy += rh;
      }
      x += cw;
      w = Math.max(0, w - cw);
    } else {
      // A row along the top of the remaining space.
      const rh = w > 0 ? Math.min(h, sum / w) : 0;
      let cx = x;
      for (let k = from; k < to; k++) {
        const rw = rh > 0 ? areas[k]! / rh : 0;
        out[order[k]!] = { x: cx, y, width: k === to - 1 ? x + w - cx : rw, height: rh };
        cx += rw;
      }
      y += rh;
      h = Math.max(0, h - rh);
    }
  };

  let start = 0;
  let sum = 0;
  let min = Infinity;
  let max = 0;
  for (let k = 0; k < areas.length; k++) {
    const a = areas[k]!;
    const side = Math.min(w, h);
    if (k > start) {
      const next = worst(sum + a, Math.min(min, a), Math.max(max, a), side);
      if (next > worst(sum, min, max, side)) {
        place(start, k, sum);
        start = k;
        sum = 0;
        min = Infinity;
        max = 0;
      }
    }
    sum += a;
    min = Math.min(min, a);
    max = Math.max(max, a);
  }
  if (start < areas.length) place(start, areas.length, sum);
  return out;
}

/** Shrinks a rectangle by `inset` on every side (never below zero size). */
export function insetRect(rect: LayoutRect, inset: number): LayoutRect {
  const dx = Math.min(inset, rect.width / 2);
  const dy = Math.min(inset, rect.height / 2);
  return {
    x: rect.x + dx,
    y: rect.y + dy,
    width: rect.width - 2 * dx,
    height: rect.height - 2 * dy,
  };
}

/** Mirrors a rectangle horizontally inside a container of `width` (right-to-left layouts). */
export function mirrorRect(rect: LayoutRect, width: number): LayoutRect {
  return { ...rect, x: width - rect.x - rect.width };
}

export interface GridLayoutOptions {
  /** Preferred tile width / height (default 1.6). */
  readonly aspect?: number;
  /** Gap between tiles in CSS px (default 2). */
  readonly gap?: number;
  /** Fixed number of columns (default: chosen to fill the area with tiles closest to `aspect`). */
  readonly columns?: number;
}

export interface GridLayout {
  readonly columns: number;
  readonly rows: number;
  /** Tile rectangles in item order, left to right then top to bottom. */
  readonly tiles: readonly LayoutRect[];
}

/** Equal tiles for `count` items filling `rect`. */
export function gridLayout(
  count: number,
  rect: LayoutRect,
  options: GridLayoutOptions = {},
): GridLayout {
  const n = Math.max(0, Math.floor(count));
  if (n === 0 || !(rect.width > 0) || !(rect.height > 0)) return { columns: 0, rows: 0, tiles: [] };
  const aspect = options.aspect && options.aspect > 0 ? options.aspect : 1.6;
  const gap = Math.max(0, options.gap ?? 2);
  const size = (cols: number) => {
    const rows = Math.ceil(n / cols);
    return {
      rows,
      w: (rect.width - gap * (cols - 1)) / cols,
      h: (rect.height - gap * (rows - 1)) / rows,
    };
  };
  let columns = options.columns ? Math.max(1, Math.min(n, Math.floor(options.columns))) : 1;
  if (!options.columns) {
    let best = Infinity;
    for (let cols = 1; cols <= n; cols++) {
      const { w, h } = size(cols);
      if (!(w > 0) || !(h > 0)) continue;
      // Distance from the preferred aspect, on a log scale so 2x too wide equals 2x too tall.
      const score = Math.abs(Math.log(w / h / aspect));
      if (score < best - 1e-9) {
        best = score;
        columns = cols;
      }
    }
  }
  const { rows, w, h } = size(columns);
  const tiles: LayoutRect[] = [];
  for (let i = 0; i < n; i++) {
    const col = i % columns;
    const row = Math.floor(i / columns);
    tiles.push({
      x: rect.x + col * (w + gap),
      y: rect.y + row * (h + gap),
      width: Math.max(0, w),
      height: Math.max(0, h),
    });
  }
  return { columns, rows, tiles };
}
