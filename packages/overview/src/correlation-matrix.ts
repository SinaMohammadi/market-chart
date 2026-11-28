import { contrastText, safeText } from '@market-chart/core';
import { correlationColorScale } from './color-scale.js';
import type { ColorScale } from './color-scale.js';
import { correlationMatrix } from './correlation.js';
import type { CorrelationInput, CorrelationOptions, CorrelationResult } from './correlation.js';
import { OverviewError } from './errors.js';
import type { LayoutRect } from './layout.js';
import { CanvasView } from './view.js';
import type { OverviewEvents, OverviewViewOptions, ViewTable } from './view.js';

export interface CorrelationCell {
  readonly row: number;
  readonly column: number;
  /** Symbols of the row and the column. */
  readonly a: string;
  readonly b: string;
  /** −1…1, NaN without enough shared data. */
  readonly value: number;
  /** Shared returns behind the value (0 when unknown). */
  readonly overlap: number;
  readonly rect: LayoutRect;
}

export interface CorrelationMatrixOptions extends OverviewViewOptions {
  /** Colours for −1…+1 (default: theme down colour, neutral, theme line colour). */
  readonly colorScale?: ColorScale;
  /** Show every cell (default) or only the lower triangle with the diagonal. */
  readonly triangle?: 'full' | 'lower';
  /** Write values in cells that are large enough (default true). */
  readonly showValues?: boolean;
  /** Decimals of the values (default 2). */
  readonly decimals?: number;
  /** Most symbols (default 100). */
  readonly maxSymbols?: number;
}

export type CorrelationMatrixEvents = OverviewEvents<CorrelationCell>;

/**
 * Correlation matrix: pairwise correlation of returns as a coloured n × n grid with the symbols along both
 * edges. Feed it `correlationMatrix()` results, or series to correlate.
 */
export class CorrelationMatrix extends CanvasView<CorrelationCell, CorrelationMatrixEvents> {
  private result: CorrelationResult = { symbols: [], values: [], overlap: [] };
  private cellLayouts: CorrelationCell[] = [];
  private labels: {
    rows: { text: string; rect: LayoutRect }[];
    columns: { text: string; rect: LayoutRect }[];
  } = {
    rows: [],
    columns: [],
  };
  private matrixOptions: CorrelationMatrixOptions;

  constructor(container: HTMLElement, options: CorrelationMatrixOptions = {}) {
    super(container, options);
    this.matrixOptions = options;
    this.ready();
  }

  override applyOptions(patch: Partial<CorrelationMatrixOptions>): void {
    this.matrixOptions = { ...this.matrixOptions, ...patch };
    super.applyOptions(patch);
  }

  /** Shows a computed matrix (e.g. from `correlationMatrix()`). */
  setMatrix(result: CorrelationResult): void {
    this.assertAlive();
    const n = result.symbols.length;
    const max = this.matrixOptions.maxSymbols ?? 100;
    if (n > max) throw new OverviewError(`a correlation matrix shows at most ${max} symbols`);
    const square = (m: readonly (readonly number[])[] | undefined) =>
      !m || (m.length === n && m.every((row) => row.length === n));
    if (!square(result.values) || !square(result.overlap))
      throw new OverviewError('values and overlap must be square matrices, one row per symbol');
    this.result = {
      symbols: result.symbols.map((s) => safeText(s, 64)),
      values: result.values.map((row) =>
        row.map((v) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : Number.NaN)),
      ),
      overlap: result.overlap ?? [],
    };
    this.invalidate(true);
  }

  /** Correlates `inputs` (see `correlationMatrix`) and shows the result. */
  setSeries(inputs: readonly CorrelationInput[], options?: CorrelationOptions): void {
    this.setMatrix(correlationMatrix(inputs, options));
  }

  matrix(): CorrelationResult {
    return this.result;
  }

  /** Current cells (after layout). */
  cells(): readonly CorrelationCell[] {
    this.render();
    return this.cellLayouts.slice();
  }

  // ───────────────────────────── view hooks ─────────────────────────────

  protected kind(): string {
    return this.t('overview.correlation');
  }

  protected override summary(): string {
    const n = this.result.symbols.length;
    return n ? this.t('overview.items', { count: this.digits(String(n)) }) : '';
  }

  private scale(): ColorScale {
    return this.matrixOptions.colorScale ?? correlationColorScale(this.theme);
  }

  private value(v: number): string {
    return Number.isFinite(v) ? this.number(v, this.matrixOptions.decimals ?? 2) : '';
  }

  protected layout(width: number, height: number): void {
    const { symbols, values, overlap } = this.result;
    const n = symbols.length;
    this.cellLayouts = [];
    this.labels = { rows: [], columns: [] };
    if (!n) {
      this.targets = [];
      return;
    }
    const longest = Math.max(...symbols.map((s) => s.length));
    const gutter = Math.min(width * 0.3, Math.max(36, longest * this.fontSize * 0.62 + 12));
    const top = this.fontSize + 12;
    const cell = Math.max(0, Math.min((width - gutter) / n, (height - top) / n));
    // Left to right: labels on the left, first column next to them. Right to left: mirrored.
    const columnX = (c: number) => (this.rtl ? width - gutter - (c + 1) * cell : gutter + c * cell);
    for (let r = 0; r < n; r++) {
      this.labels.rows.push({
        text: symbols[r]!,
        rect: { x: this.rtl ? width - gutter : 0, y: top + r * cell, width: gutter, height: cell },
      });
      this.labels.columns.push({
        text: symbols[r]!,
        rect: { x: columnX(r), y: 0, width: cell, height: top },
      });
      for (let c = 0; c < n; c++) {
        if (this.matrixOptions.triangle === 'lower' && c > r) continue;
        this.cellLayouts.push({
          row: r,
          column: c,
          a: symbols[r]!,
          b: symbols[c]!,
          value: values[r]![c]!,
          overlap: overlap[r]?.[c] ?? 0,
          rect: { x: columnX(c), y: top + r * cell, width: cell, height: cell },
        });
      }
    }
    this.targets = this.cellLayouts.map((c) => ({ item: c, rect: c.rect }));
  }

  protected paint(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const theme = this.theme;
    ctx.textBaseline = 'middle';
    if (!this.cellLayouts.length) {
      ctx.fillStyle = theme.textColor;
      ctx.font = this.font();
      ctx.textAlign = 'center';
      ctx.fillText(this.t('overview.noData'), width / 2, height / 2);
      return;
    }
    const scale = this.scale();
    const showValues = this.matrixOptions.showValues !== false;
    ctx.textAlign = 'center';
    for (const cell of this.cellLayouts) {
      const r = cell.rect;
      const color = scale(cell.value);
      ctx.fillStyle = color;
      ctx.fillRect(r.x + 0.5, r.y + 0.5, Math.max(0, r.width - 1), Math.max(0, r.height - 1));
      if (!showValues || r.width < this.fontSize * 2.6 || r.height < this.fontSize * 1.4) continue;
      const text = this.value(cell.value);
      if (!text) continue;
      ctx.fillStyle = contrastText(color);
      ctx.font = this.font(Math.min(1.3, r.width / (this.fontSize * 3.6)));
      ctx.fillText(this.fitText(ctx, text, r.width - 4), r.x + r.width / 2, r.y + r.height / 2);
    }
    ctx.fillStyle = theme.textColor;
    ctx.font = this.font(0.92);
    for (const label of this.labels.columns) {
      const text = this.fitText(ctx, label.text, label.rect.width - 2);
      if (text) ctx.fillText(text, label.rect.x + label.rect.width / 2, label.rect.height / 2);
    }
    ctx.textAlign = 'end';
    for (const label of this.labels.rows) {
      const text = this.fitText(ctx, label.text, label.rect.width - 8);
      // `end` in the context's direction: next to the grid on either side.
      const x = this.rtl ? label.rect.x + 6 : label.rect.x + label.rect.width - 6;
      if (text) ctx.fillText(text, x, label.rect.y + label.rect.height / 2);
    }
  }

  protected describe(cell: CorrelationCell): string {
    return this.t('overview.correlationOf', {
      a: cell.a,
      b: cell.b,
      value: this.value(cell.value) || '—',
    });
  }

  protected tooltipLines(cell: CorrelationCell): readonly string[] {
    return [
      this.t('overview.pair', { a: cell.a, b: cell.b }),
      `${this.t('overview.correlation')}: ${this.value(cell.value) || '—'}`,
      ...(cell.overlap
        ? [this.t('overview.overlap', { count: this.digits(String(cell.overlap)) })]
        : []),
    ];
  }

  protected table(): ViewTable {
    const { symbols, values } = this.result;
    return {
      caption: this.kind(),
      headers: [this.t('overview.symbol'), ...symbols],
      rows: symbols.map((s, r) => [s, ...values[r]!.map((v) => this.value(v))]),
    };
  }
}

/** Creates a correlation matrix in `container`. */
export function createCorrelationMatrix(
  container: HTMLElement,
  options: CorrelationMatrixOptions = {},
): CorrelationMatrix {
  return new CorrelationMatrix(container, options);
}
