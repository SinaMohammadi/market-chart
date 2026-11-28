import { contrastText, safeText } from '@market-chart/core';
import { changeColorScale } from './color-scale.js';
import type { ColorScale } from './color-scale.js';
import { OverviewError } from './errors.js';
import { gridLayout, mirrorRect } from './layout.js';
import type { LayoutRect } from './layout.js';
import { CanvasView } from './view.js';
import type { OverviewEvents, OverviewViewOptions, ViewTable } from './view.js';

export interface HeatMapItem {
  readonly symbol: string;
  readonly name?: string;
  /** Sector or any other grouping (used by `mode: 'groups'`). */
  readonly group?: string;
  /** Change in percent (null or missing: neutral tile). */
  readonly change?: number | null;
  /** Optional value shown under the change (e.g. the last price). */
  readonly value?: number | null;
  readonly meta?: unknown;
}

export interface HeatMapGroup {
  readonly name: string;
  /** Average change of the group's items that have one; null when none has. */
  readonly change: number | null;
  readonly count: number;
}

export type HeatMapNode =
  | { readonly type: 'item'; readonly item: HeatMapItem }
  | { readonly type: 'group'; readonly group: HeatMapGroup }
  | { readonly type: 'back'; readonly group: string };

export interface HeatMapTile {
  readonly node: HeatMapNode;
  readonly rect: LayoutRect;
  readonly color: string;
}

export interface HeatMapGridOptions extends OverviewViewOptions {
  /** A colour scale, or the range (± percent, default 3) and steps of the theme's change colours. */
  readonly colorScale?: ColorScale | { readonly range?: number; readonly steps?: number };
  /** One tile per symbol (default) or per group (average change; items without a group are left out). */
  readonly mode?: 'symbols' | 'groups';
  /** Tile order: as given (default), by change (highest first) or by symbol. */
  readonly sort?: 'none' | 'change' | 'symbol';
  /** Preferred tile width / height (default 1.6). */
  readonly aspect?: number;
  /** Fixed number of columns (default: chosen to fill the view). */
  readonly columns?: number;
  /** Gap between tiles in CSS px (default 2). */
  readonly gap?: number;
  /** Selecting a group tile shows its symbols (default true). */
  readonly drillDown?: boolean;
  /** Decimals of `value` (default 2). */
  readonly valueDecimals?: number;
  /** Most items accepted by `setData` (default 5000). */
  readonly maxItems?: number;
}

export interface HeatMapGridEvents extends OverviewEvents<HeatMapNode> {
  drill: { readonly group: string | null };
}

const finiteOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

/**
 * Heat map grid: equal tiles per symbol (a watchlist) or per sector, coloured by change, with drill-down from a
 * sector to its symbols. Canvas-drawn, keyboard and screen-reader accessible, right to left in Persian and
 * Arabic.
 */
export class HeatMapGrid extends CanvasView<HeatMapNode, HeatMapGridEvents> {
  private items: HeatMapItem[] = [];
  private _group: string | null = null;
  private tileLayouts: HeatMapTile[] = [];
  private backBar: LayoutRect | null = null;
  private gridOptions: HeatMapGridOptions;

  constructor(container: HTMLElement, options: HeatMapGridOptions = {}) {
    super(container, options);
    this.gridOptions = options;
    this.ready();
  }

  override applyOptions(patch: Partial<HeatMapGridOptions>): void {
    this.gridOptions = { ...this.gridOptions, ...patch };
    if ('mode' in patch) this._group = null;
    super.applyOptions(patch);
  }

  setData(items: readonly HeatMapItem[]): void {
    this.assertAlive();
    const max = this.gridOptions.maxItems ?? 5000;
    if (items.length > max) throw new OverviewError(`a heat map shows at most ${max} items`);
    const clean: HeatMapItem[] = [];
    for (const raw of items) {
      const symbol = safeText(raw?.symbol, 64);
      if (!symbol) continue;
      const item: Record<string, unknown> = {
        symbol,
        change: finiteOrNull(raw.change),
        value: finiteOrNull(raw.value),
      };
      const name = safeText(raw.name, 120);
      const group = safeText(raw.group, 60);
      if (name) item['name'] = name;
      if (group) item['group'] = group;
      if ('meta' in raw) item['meta'] = raw.meta;
      clean.push(item as unknown as HeatMapItem);
    }
    this.items = clean;
    if (this._group !== null && !clean.some((i) => i.group === this._group)) this._group = null;
    this.invalidate(true);
  }

  data(): readonly HeatMapItem[] {
    return this.items.slice();
  }

  currentGroup(): string | null {
    return this._group;
  }

  drillDown(group: string): void {
    this.assertAlive();
    if (!this.items.some((i) => i.group === group))
      throw new OverviewError(`unknown group "${safeText(group, 60)}"`);
    if (this._group === group) return;
    this._group = group;
    this.invalidate(true);
    this.emitter.emit('drill', { group });
  }

  drillUp(): void {
    if (this._group === null) return;
    this._group = null;
    this.invalidate(true);
    this.emitter.emit('drill', { group: null });
  }

  /** Current tiles (after layout). */
  tiles(): readonly HeatMapTile[] {
    this.render();
    return this.tileLayouts.slice();
  }

  // ───────────────────────────── view hooks ─────────────────────────────

  protected kind(): string {
    return this.t('overview.heatMap');
  }

  protected override summary(): string {
    return this.items.length
      ? this.t('overview.items', { count: this.digits(String(this.items.length)) })
      : '';
  }

  private scale(): ColorScale {
    const option = this.gridOptions.colorScale;
    if (typeof option === 'function') return option;
    return changeColorScale(this.theme, option ?? {});
  }

  private groupsOf(): HeatMapGroup[] {
    const byGroup = new Map<string, HeatMapItem[]>();
    for (const item of this.items) {
      if (!item.group) continue;
      let list = byGroup.get(item.group);
      if (!list) byGroup.set(item.group, (list = []));
      list.push(item);
    }
    return [...byGroup].map(([name, list]) => {
      const changes = list
        .map((i) => i.change)
        .filter((c): c is number => c !== null && c !== undefined);
      return {
        name,
        change: changes.length ? changes.reduce((s, c) => s + c, 0) / changes.length : null,
        count: list.length,
      };
    });
  }

  private nodes(): HeatMapNode[] {
    const sort = this.gridOptions.sort ?? 'none';
    // Highest change first; items without a change last, in their given order.
    const none = (v: number | null | undefined): v is null | undefined =>
      v === null || v === undefined;
    const byChange = (a: number | null | undefined, b: number | null | undefined) =>
      none(a) ? (none(b) ? 0 : 1) : none(b) ? -1 : b - a;
    if (this.gridOptions.mode === 'groups' && this._group === null) {
      const groups = this.groupsOf();
      if (sort === 'change') groups.sort((a, b) => byChange(a.change, b.change));
      else if (sort === 'symbol') groups.sort((a, b) => a.name.localeCompare(b.name));
      return groups.map((group) => ({ type: 'group', group }));
    }
    const items =
      this._group === null ? this.items.slice() : this.items.filter((i) => i.group === this._group);
    if (sort === 'change') items.sort((a, b) => byChange(a.change, b.change));
    else if (sort === 'symbol') items.sort((a, b) => a.symbol.localeCompare(b.symbol));
    return items.map((item) => ({ type: 'item', item }));
  }

  protected layout(width: number, height: number): void {
    const header = Math.round(this.fontSize + 8);
    this.backBar =
      this._group !== null ? { x: 0, y: 0, width, height: Math.min(header, height) } : null;
    const top = this.backBar ? this.backBar.height + 2 : 0;
    const nodes = this.nodes();
    const grid = gridLayout(
      nodes.length,
      { x: 0, y: top, width, height: Math.max(0, height - top) },
      {
        ...(this.gridOptions.aspect !== undefined ? { aspect: this.gridOptions.aspect } : {}),
        ...(this.gridOptions.columns !== undefined ? { columns: this.gridOptions.columns } : {}),
        gap: this.gridOptions.gap ?? 2,
      },
    );
    const scale = this.scale();
    this.tileLayouts = nodes.map((node, i) => {
      const rect = grid.tiles[i]!;
      const change =
        node.type === 'item' ? node.item.change : node.type === 'group' ? node.group.change : null;
      return {
        node,
        rect: this.rtl ? mirrorRect(rect, width) : rect,
        color: scale(change ?? null),
      };
    });
    const targets = this.tileLayouts.map((t) => ({ item: t.node, rect: t.rect }));
    if (this.backBar && this._group !== null)
      targets.unshift({ item: { type: 'back', group: this._group }, rect: this.backBar });
    this.targets = targets;
  }

  protected paint(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const theme = this.theme;
    ctx.textBaseline = 'middle';
    if (!this.tileLayouts.length) {
      ctx.fillStyle = theme.textColor;
      ctx.font = this.font();
      ctx.textAlign = 'center';
      ctx.fillText(this.t('overview.noData'), width / 2, height / 2);
      return;
    }
    if (this.backBar) {
      const bar = this.backBar;
      ctx.fillStyle = theme.crosshairLabelBackground;
      ctx.fillRect(bar.x, bar.y, bar.width, bar.height);
      ctx.fillStyle = theme.crosshairLabelText;
      ctx.font = this.font(1, '600');
      ctx.textAlign = 'start';
      const label = `${this.rtl ? '→' : '←'} ${this.t('overview.all')} / ${this._group ?? ''}`;
      ctx.fillText(
        this.fitText(ctx, label, bar.width - 16),
        this.rtl ? bar.width - 8 : 8,
        bar.height / 2,
      );
    }
    ctx.textAlign = 'center';
    const decimals = this.gridOptions.valueDecimals ?? 2;
    for (const tile of this.tileLayouts) {
      const r = tile.rect;
      if (r.width <= 0 || r.height <= 0) continue;
      ctx.fillStyle = tile.color;
      ctx.fillRect(r.x, r.y, r.width, r.height);
      const scale = Math.max(0.85, Math.min(1.8, Math.min(r.width / 80, r.height / 44)));
      const size = this.fontSize * scale;
      if (r.height < size * 1.2) continue;
      const node = tile.node;
      const title =
        node.type === 'item' ? node.item.symbol : node.type === 'group' ? node.group.name : '';
      const change =
        node.type === 'item' ? node.item.change : node.type === 'group' ? node.group.change : null;
      const value = node.type === 'item' ? node.item.value : null;
      const lines: { text: string; scale: number; weight: string }[] = [
        { text: title, scale, weight: '600' },
      ];
      if (change !== null && change !== undefined)
        lines.push({ text: this.percent(change), scale: scale * 0.9, weight: '' });
      if (value !== null && value !== undefined)
        lines.push({ text: this.number(value, decimals), scale: scale * 0.8, weight: '' });
      // Drop lines from the end until they fit the tile's height.
      while (lines.length > 1 && lines.length * size * 1.25 > r.height) lines.pop();
      ctx.fillStyle = contrastText(tile.color);
      const lineHeight = size * 1.25;
      let y = r.y + r.height / 2 - ((lines.length - 1) * lineHeight) / 2;
      for (const line of lines) {
        ctx.font = this.font(line.scale, line.weight);
        const text = this.fitText(ctx, line.text, r.width - 6);
        if (text) ctx.fillText(text, r.x + r.width / 2, y);
        y += lineHeight;
      }
    }
  }

  protected describe(node: HeatMapNode): string {
    if (node.type === 'back') return `${this.t('overview.back')}: ${this.t('overview.all')}`;
    if (node.type === 'group')
      return this.t('overview.groupItems', {
        group: node.group.name,
        count: this.digits(String(node.group.count)),
        change: this.percent(node.group.change),
      });
    const item = node.item;
    return this.list([
      item.symbol,
      item.name,
      item.group,
      this.percent(item.change ?? null),
      this.number(item.value ?? null, this.gridOptions.valueDecimals ?? 2),
    ]);
  }

  protected tooltipLines(node: HeatMapNode): readonly string[] {
    if (node.type === 'back') return [];
    if (node.type === 'group')
      return [
        node.group.name,
        `${this.t('overview.change')}: ${this.percent(node.group.change) || '—'}`,
        this.t('overview.items', { count: this.digits(String(node.group.count)) }),
      ];
    const item = node.item;
    const value = this.number(item.value ?? null, this.gridOptions.valueDecimals ?? 2);
    return [
      item.name ? `${item.symbol} · ${item.name}` : item.symbol,
      ...(item.group ? [item.group] : []),
      `${this.t('overview.change')}: ${this.percent(item.change ?? null) || '—'}`,
      ...(value ? [`${this.t('overview.value')}: ${value}`] : []),
    ];
  }

  protected table(): ViewTable {
    const decimals = this.gridOptions.valueDecimals ?? 2;
    return {
      caption: this.kind(),
      headers: [
        this.t('overview.symbol'),
        this.t('overview.name'),
        this.t('overview.group'),
        this.t('overview.change'),
        this.t('overview.value'),
      ],
      rows: this.items.map((i) => [
        i.symbol,
        i.name ?? '',
        i.group ?? '',
        this.percent(i.change ?? null),
        this.number(i.value ?? null, decimals),
      ]),
    };
  }

  protected override activate(node: HeatMapNode): void {
    if (node.type === 'back') {
      this.drillUp();
      return;
    }
    if (node.type === 'group' && this.gridOptions.drillDown !== false)
      this.drillDown(node.group.name);
    this.emitter.emit('select', { item: node });
  }

  protected override escape(): boolean {
    if (this._group === null) return false;
    this.drillUp();
    return true;
  }
}

/** Creates a heat map grid in `container`. */
export function createHeatMapGrid(
  container: HTMLElement,
  options: HeatMapGridOptions = {},
): HeatMapGrid {
  return new HeatMapGrid(container, options);
}
