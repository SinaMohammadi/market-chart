import { contrastText, safeText } from '@market-chart/core';
import { correlationColorScale } from './color-scale.js';
import type { ColorScale } from './color-scale.js';
import { clusterOrder, correlationMatrix } from './correlation.js';
import type { CorrelationInput, CorrelationOptions, CorrelationResult } from './correlation.js';
import { OverviewError } from './errors.js';
import type { LayoutRect } from './layout.js';
import type { OverviewMessageKey } from './messages.js';
import { CanvasView, withAlpha } from './view.js';
import type {
  OverviewEvents,
  OverviewViewOptions,
  ViewCard,
  ViewLegend,
  ViewTable,
} from './view.js';

export interface CorrelationCell {
  /** Position of the row and the column on screen (after `order`). */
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
  /**
   * Order of the rows and columns: as given (default), `cluster` (strongly correlated symbols next to each
   * other, so groups show as blocks along the diagonal) or `alphabetical`.
   */
  readonly order?: 'input' | 'cluster' | 'alphabetical';
  /** `square` (default) cells, or `circle`s whose size grows with the strength of the correlation. */
  readonly cellShape?: 'square' | 'circle';
  /** Write values in cells that are large enough (default true; squares only). */
  readonly showValues?: boolean;
  /** Decimals of the values (default 2). */
  readonly decimals?: number;
  /** Most symbols (default 100). */
  readonly maxSymbols?: number;
}

export type CorrelationMatrixEvents = OverviewEvents<CorrelationCell>;

/** Strength of a correlation in words (|ρ| ≥ 0.7 strong, ≥ 0.4 moderate, ≥ 0.2 weak). */
export function correlationStrength(value: number): OverviewMessageKey {
  if (!Number.isFinite(value)) return 'overview.noCorrelation';
  const abs = Math.abs(value);
  const up = value > 0;
  if (abs >= 0.7) return up ? 'overview.strongPositive' : 'overview.strongNegative';
  if (abs >= 0.4) return up ? 'overview.moderatePositive' : 'overview.moderateNegative';
  if (abs >= 0.2) return up ? 'overview.weakPositive' : 'overview.weakNegative';
  return 'overview.noCorrelation';
}

/**
 * Correlation matrix: pairwise correlation of returns as a coloured n × n grid with the symbols along both
 * edges, ordered as given, by name or by cluster. Hovering a cell lights its row and column and shows the
 * pair's correlation, its strength in words and the shared returns behind it. Feed it `correlationMatrix()`
 * results, or series to correlate.
 */
export class CorrelationMatrix extends CanvasView<CorrelationCell, CorrelationMatrixEvents> {
  private result: CorrelationResult = { symbols: [], values: [], overlap: [] };
  private cellLayouts: CorrelationCell[] = [];
  /** Original index of each row/column on screen. */
  private order: number[] = [];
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

  /** The matrix as given (in its own order). */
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

  /** Original indices in screen order. */
  private displayOrder(): number[] {
    const { symbols, values } = this.result;
    const identity = symbols.map((_, i) => i);
    switch (this.matrixOptions.order) {
      case 'cluster':
        return clusterOrder(values);
      case 'alphabetical':
        return identity.sort((a, b) => symbols[a]!.localeCompare(symbols[b]!));
      default:
        return identity;
    }
  }

  protected override legendSpec(): ViewLegend | null {
    if (!this.result.symbols.length) return null;
    return {
      scale: this.scale(),
      min: -1,
      max: 1,
      ticks: [-1, -0.5, 0, 0.5, 1],
      format: (v) => this.tickText(v),
    };
  }

  protected override legendValueOf(cell: CorrelationCell): number | null {
    return Number.isFinite(cell.value) ? cell.value : null;
  }

  protected layout(width: number, height: number): void {
    const { symbols, values, overlap } = this.result;
    const n = symbols.length;
    this.cellLayouts = [];
    this.labels = { rows: [], columns: [] };
    this.order = this.displayOrder();
    if (!n) {
      this.targets = [];
      return;
    }
    const order = this.order;
    const longest = Math.max(...symbols.map((s) => s.length));
    const gutter = Math.min(width * 0.3, Math.max(36, longest * this.fontSize * 0.62 + 12));
    const top = this.fontSize + 12;
    const cell = Math.max(0, Math.min((width - gutter) / n, (height - top) / n));
    // Left to right: labels on the left, first column next to them. Right to left: mirrored.
    const columnX = (c: number) => (this.rtl ? width - gutter - (c + 1) * cell : gutter + c * cell);
    for (let r = 0; r < n; r++) {
      const i = order[r]!;
      this.labels.rows.push({
        text: symbols[i]!,
        rect: { x: this.rtl ? width - gutter : 0, y: top + r * cell, width: gutter, height: cell },
      });
      this.labels.columns.push({
        text: symbols[i]!,
        rect: { x: columnX(r), y: 0, width: cell, height: top },
      });
      for (let c = 0; c < n; c++) {
        if (this.matrixOptions.triangle === 'lower' && c > r) continue;
        const j = order[c]!;
        this.cellLayouts.push({
          row: r,
          column: c,
          a: symbols[i]!,
          b: symbols[j]!,
          value: values[i]![j]!,
          overlap: overlap[i]?.[j] ?? 0,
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
      this.drawText(ctx, this.t('overview.noData'), width / 2, height / 2);
      return;
    }
    const scale = this.scale();
    const circles = this.matrixOptions.cellShape === 'circle';
    const showValues = this.matrixOptions.showValues !== false && !circles;
    ctx.textAlign = 'center';
    for (const cell of this.cellLayouts) {
      const r = cell.rect;
      const color = scale(cell.value);
      if (circles) {
        // A faint cell, and a circle whose area grows with |ρ|.
        ctx.fillStyle = withAlpha(theme.textColor, 0.05);
        ctx.fillRect(r.x + 0.5, r.y + 0.5, Math.max(0, r.width - 1), Math.max(0, r.height - 1));
        if (!Number.isFinite(cell.value)) continue;
        const radius = Math.max(
          0.5,
          (Math.min(r.width, r.height) / 2 - 1.5) * Math.sqrt(Math.abs(cell.value)),
        );
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(r.x + r.width / 2, r.y + r.height / 2, radius, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.fillStyle = color;
      ctx.fillRect(r.x + 0.5, r.y + 0.5, Math.max(0, r.width - 1), Math.max(0, r.height - 1));
      if (!showValues || r.width < this.fontSize * 2.6 || r.height < this.fontSize * 1.4) continue;
      const text = this.value(cell.value);
      if (!text) continue;
      ctx.fillStyle = contrastText(color);
      ctx.font = this.font(Math.min(1.3, r.width / (this.fontSize * 3.6)));
      this.drawText(
        ctx,
        this.fitText(ctx, text, r.width - 4),
        r.x + r.width / 2,
        r.y + r.height / 2,
      );
    }
    ctx.fillStyle = theme.textColor;
    ctx.font = this.font(0.92);
    for (const label of this.labels.columns) {
      const text = this.fitText(ctx, label.text, label.rect.width - 2);
      if (text)
        this.drawText(ctx, text, label.rect.x + label.rect.width / 2, label.rect.height / 2);
    }
    ctx.textAlign = 'end';
    for (const label of this.labels.rows) {
      const text = this.fitText(ctx, label.text, label.rect.width - 8);
      // `end` in the context's direction: next to the grid on either side.
      const x = this.rtl ? label.rect.x + 6 : label.rect.x + label.rect.width - 6;
      if (text) this.drawText(ctx, text, x, label.rect.y + label.rect.height / 2);
    }
  }

  /** Lights the hovered cell's row and column: other cells fade, the two labels get a background. */
  protected override paintHighlight(ctx: CanvasRenderingContext2D, cell: CorrelationCell): void {
    ctx.fillStyle = withAlpha(this.theme.background, 0.55);
    for (const other of this.cellLayouts) {
      if (other.row === cell.row || other.column === cell.column) continue;
      const r = other.rect;
      ctx.fillRect(r.x, r.y, r.width, r.height);
    }
    const row = this.labels.rows[cell.row];
    const column = this.labels.columns[cell.column];
    ctx.font = this.font(0.92, '700');
    ctx.textBaseline = 'middle';
    ctx.direction = this.direction;
    for (const [label, isRow] of [
      [row, true],
      [column, false],
    ] as const) {
      if (!label) continue;
      const r = label.rect;
      ctx.fillStyle = this.theme.crosshairLabelBackground;
      ctx.fillRect(r.x + 1, r.y + 1, Math.max(0, r.width - 2), Math.max(0, r.height - 2));
      ctx.fillStyle = this.theme.crosshairLabelText;
      if (isRow) {
        ctx.textAlign = 'end';
        const x = this.rtl ? r.x + 6 : r.x + r.width - 6;
        this.drawText(ctx, this.fitText(ctx, label.text, r.width - 8), x, r.y + r.height / 2);
      } else {
        ctx.textAlign = 'center';
        this.drawText(
          ctx,
          this.fitText(ctx, label.text, r.width - 2),
          r.x + r.width / 2,
          r.height / 2,
        );
      }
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
    ];
  }

  protected override card(cell: CorrelationCell): ViewCard {
    const value = this.value(cell.value);
    return {
      title: this.t('overview.pair', { a: cell.a, b: cell.b }),
      ...(cell.overlap
        ? { subtitle: this.t('overview.overlap', { count: this.digits(String(cell.overlap)) }) }
        : {}),
      headline: value || '—',
      badge:
        Math.abs(cell.value) >= 0.2
          ? {
              text: this.t(correlationStrength(cell.value)),
              tone: this.toneOf(cell.value),
              // The cell's own colour: the correlation scale is not the up and down colours.
              color: this.scale()(cell.value),
            }
          : { text: this.t(correlationStrength(cell.value)), tone: 'flat' },
    };
  }

  protected table(): ViewTable {
    const { symbols, values } = this.result;
    const order = this.displayOrder();
    return {
      caption: this.kind(),
      headers: [this.t('overview.symbol'), ...order.map((i) => symbols[i]!)],
      rows: order.map((i) => [symbols[i]!, ...order.map((j) => this.value(values[i]![j]!))]),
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
