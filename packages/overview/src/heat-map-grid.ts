import { contrastText, safeText } from '@market-chart/core';
import { changeColorScale } from './color-scale.js';
import type { ColorScale } from './color-scale.js';
import { OverviewError } from './errors.js';
import { gridLayout, mirrorRect } from './layout.js';
import type { LayoutRect } from './layout.js';
import { breadthOf } from './market-map.js';
import type { Breadth } from './market-map.js';
import { drawSparkline } from './sparkline.js';
import { historyOf, sparklinePoints } from './sparkline-geometry.js';
import type { SparklineData } from './sparkline-geometry.js';
import { CanvasView, withAlpha } from './view.js';
import type {
  OverviewEvents,
  OverviewViewOptions,
  ViewCard,
  ViewCardRow,
  ViewLegend,
  ViewTable,
} from './view.js';

export interface HeatMapItem {
  readonly symbol: string;
  readonly name?: string;
  /** Sector or any other grouping (used by `mode: 'groups'`). */
  readonly group?: string;
  /** Change in percent (null or missing: neutral tile). */
  readonly change?: number | null;
  /**
   * Changes over other periods by name, e.g. `{ '1W': -2.1, '1M': 4.8 }` (at most 16); option `period` picks
   * the one the tiles show.
   */
  readonly changes?: Readonly<Record<string, number | null>>;
  /** Optional value shown under the change (e.g. the last price). */
  readonly value?: number | null;
  /** Recent values (numbers, `{ time, value }` points or bars), drawn as a sparkline on large tiles and in the card. */
  readonly history?: SparklineData;
  readonly meta?: unknown;
}

export interface HeatMapGroup {
  readonly name: string;
  /** Average change of the group's items that have one; null when none has. */
  readonly change: number | null;
  readonly count: number;
  readonly breadth: Breadth;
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
  /**
   * Show the change of this period from each item's `changes` (colours, sorting, labels, group averages); an
   * item without it has no change. Default (or `changeLabel`): `change`.
   */
  readonly period?: string;
  /** Name of the period of `change` in cards, e.g. `1D` (default "Change"). */
  readonly changeLabel?: string;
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
  /** `gradient` (default): tiles lit from above, for depth; `flat`: plain colour. */
  readonly shading?: 'gradient' | 'flat';
  /** Draw each item's `history` as a sparkline on tiles large enough (default true). */
  readonly tileSparklines?: boolean;
  /** Most items accepted by `setData` (default 5000). */
  readonly maxItems?: number;
}

export interface HeatMapGridEvents extends OverviewEvents<HeatMapNode> {
  drill: { readonly group: string | null };
}

const finiteOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);

/** Own, finite (or null) period changes with clean names; inherited and odd keys are dropped. */
function cleanChanges(raw: unknown): Readonly<Record<string, number | null>> | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const entries: [string, number | null][] = [];
  for (const key of Object.keys(raw).slice(0, 16)) {
    const name = safeText(key, 16);
    const value = (raw as Record<string, unknown>)[key];
    if (!name || FORBIDDEN.has(name)) continue;
    if (value === null || (typeof value === 'number' && Number.isFinite(value)))
      entries.push([name, value as number | null]);
  }
  return Object.fromEntries(entries);
}

/**
 * Heat map grid: equal tiles per symbol (a watchlist) or per sector, coloured by change over a chosen period,
 * with drill-down from a sector to its symbols. Large tiles are laid out like cards (symbol, change, price,
 * sparkline); hovering shows every period's change and the recent range. Canvas-drawn, keyboard and
 * screen-reader accessible, right to left in Persian and Arabic.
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
      const changes = cleanChanges(raw.changes);
      const history = historyOf(raw.history);
      if (name) item['name'] = name;
      if (group) item['group'] = group;
      if (changes) item['changes'] = changes;
      if (history) item['history'] = history;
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

  /** The change an item shows for the current `period`. */
  changeOf(item: HeatMapItem): number | null {
    const period = this.gridOptions.period;
    if (period === undefined || period === this.gridOptions.changeLabel) return item.change ?? null;
    const changes = item.changes;
    return changes && Object.prototype.hasOwnProperty.call(changes, period)
      ? (changes[period] ?? null)
      : null;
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

  private value(v: number | null | undefined): string {
    return this.number(v ?? null, this.gridOptions.valueDecimals ?? 2);
  }

  protected override legendSpec(): ViewLegend | null {
    const option = this.gridOptions.colorScale;
    if (typeof option === 'function' || !this.items.length) return null;
    const range = option?.range ?? 3;
    return {
      scale: this.scale(),
      min: -range,
      max: range,
      ticks: [-range, -range / 2, 0, range / 2, range],
      format: (v) => this.tickText(v, '%'),
    };
  }

  protected override legendValueOf(node: HeatMapNode): number | null | undefined {
    if (node.type === 'item') return this.changeOf(node.item);
    if (node.type === 'group') return node.group.change;
    return undefined;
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
      const changes = list.map((i) => this.changeOf(i));
      const known = changes.filter((c): c is number => c !== null);
      return {
        name,
        change: known.length ? known.reduce((s, c) => s + c, 0) / known.length : null,
        count: list.length,
        breadth: breadthOf(changes.map((change) => ({ change }))),
      };
    });
  }

  private nodes(): HeatMapNode[] {
    const sort = this.gridOptions.sort ?? 'none';
    // Highest change first; items without a change last, in their given order.
    const byChange = (a: number | null, b: number | null) =>
      a === null ? (b === null ? 0 : 1) : b === null ? -1 : b - a;
    if (this.gridOptions.mode === 'groups' && this._group === null) {
      const groups = this.groupsOf();
      if (sort === 'change') groups.sort((a, b) => byChange(a.change, b.change));
      else if (sort === 'symbol') groups.sort((a, b) => a.name.localeCompare(b.name));
      return groups.map((group) => ({ type: 'group', group }));
    }
    const items =
      this._group === null ? this.items.slice() : this.items.filter((i) => i.group === this._group);
    if (sort === 'change') items.sort((a, b) => byChange(this.changeOf(a), this.changeOf(b)));
    else if (sort === 'symbol') items.sort((a, b) => a.symbol.localeCompare(b.symbol));
    return items.map((item) => ({ type: 'item', item }));
  }

  private nodeChange(node: HeatMapNode): number | null {
    return node.type === 'item'
      ? this.changeOf(node.item)
      : node.type === 'group'
        ? node.group.change
        : null;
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
      return {
        node,
        rect: this.rtl ? mirrorRect(rect, width) : rect,
        color: scale(this.nodeChange(node)),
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
      this.drawText(ctx, this.t('overview.noData'), width / 2, height / 2);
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
      this.drawText(
        ctx,
        this.fitText(ctx, label, bar.width - 16),
        this.rtl ? bar.width - 8 : 8,
        bar.height / 2,
      );
    }
    for (const tile of this.tileLayouts) {
      const r = tile.rect;
      if (r.width <= 0 || r.height <= 0) continue;
      ctx.fillStyle = tile.color;
      ctx.fillRect(r.x, r.y, r.width, r.height);
      if (this.gridOptions.shading !== 'flat') {
        const shade = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.height);
        shade.addColorStop(0, 'rgba(255, 255, 255, 0.12)');
        shade.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
        shade.addColorStop(1, 'rgba(0, 0, 0, 0.18)');
        ctx.fillStyle = shade;
        ctx.fillRect(r.x, r.y, r.width, r.height);
      }
      if (tile.node.type === 'item' && r.width >= 110 && r.height >= 64)
        this.paintCardTile(ctx, tile, tile.node.item);
      else this.paintCentredTile(ctx, tile);
    }
  }

  /** Large symbol tile: symbol and change on top, the price under them, a sparkline along the bottom. */
  private paintCardTile(ctx: CanvasRenderingContext2D, tile: HeatMapTile, item: HeatMapItem): void {
    const r = tile.rect;
    const ink = contrastText(tile.color);
    const pad = 8;
    const scale = Math.max(1, Math.min(1.6, Math.min(r.width / 120, r.height / 70)));
    const size = this.fontSize * scale;
    const startX = this.rtl ? r.x + r.width - pad : r.x + pad;
    const endX = this.rtl ? r.x + pad : r.x + r.width - pad;
    const top = r.y + pad + size / 2;
    ctx.fillStyle = ink;
    ctx.font = this.font(scale * 0.92, '600');
    const change = this.percent(this.changeOf(item));
    const changeWidth = change ? ctx.measureText(change).width : 0;
    if (change) {
      ctx.textAlign = 'end';
      this.drawText(ctx, change, endX, top);
    }
    ctx.font = this.font(scale, '700');
    ctx.textAlign = 'start';
    const symbol = this.fitText(ctx, item.symbol, r.width - pad * 2 - changeWidth - 8);
    if (symbol) this.drawText(ctx, symbol, startX, top);
    let y = top + size * 1.25;
    const value = this.value(item.value);
    if (value) {
      ctx.globalAlpha = 0.85;
      ctx.font = this.font(scale * 0.85);
      this.drawText(ctx, this.fitText(ctx, value, r.width - pad * 2), startX, y);
      ctx.globalAlpha = 1;
      y += size * 1.1;
    }
    const history = item.history;
    const room = r.y + r.height - pad - (y - size * 0.4);
    if (this.gridOptions.tileSparklines !== false && history && room >= 18) {
      const h = Math.min(room, Math.max(18, r.height * 0.42), 64);
      drawSparkline(
        ctx,
        history,
        { x: r.x + pad, y: r.y + r.height - pad - h, width: r.width - pad * 2, height: h },
        {
          theme: this.theme,
          color: withAlpha(ink, 0.85),
          curve: 'smooth',
          lineWidth: 1.25,
          markers: [],
          padding: 2,
        },
      );
    }
  }

  /** Small or group tile: centred lines; a group also gets a bar of rising and falling symbols. */
  private paintCentredTile(ctx: CanvasRenderingContext2D, tile: HeatMapTile): void {
    const r = tile.rect;
    const scale = Math.max(0.85, Math.min(1.8, Math.min(r.width / 80, r.height / 44)));
    const size = this.fontSize * scale;
    if (r.height < size * 1.2) return;
    const node = tile.node;
    const ink = contrastText(tile.color);
    const breadth = node.type === 'group' ? node.group.breadth : null;
    const counted = breadth ? breadth.up + breadth.down + breadth.flat : 0;
    const barRoom = breadth && counted && r.height >= size * 3.2 && r.width >= 60 ? 10 : 0;
    const title =
      node.type === 'item' ? node.item.symbol : node.type === 'group' ? node.group.name : '';
    const change = this.nodeChange(node);
    const value = node.type === 'item' ? node.item.value : null;
    const lines: { text: string; scale: number; weight: string }[] = [
      { text: title, scale, weight: '700' },
    ];
    if (change !== null)
      lines.push({ text: this.percent(change), scale: scale * 0.9, weight: '600' });
    if (value !== null && value !== undefined)
      lines.push({ text: this.value(value), scale: scale * 0.8, weight: '' });
    // Drop lines from the end until they fit the tile's height.
    const height = r.height - barRoom;
    while (lines.length > 1 && lines.length * size * 1.25 > height) lines.pop();
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    const lineHeight = size * 1.25;
    let y = r.y + height / 2 - ((lines.length - 1) * lineHeight) / 2;
    for (const line of lines) {
      ctx.font = this.font(line.scale, line.weight);
      const text = this.fitText(ctx, line.text, r.width - 6);
      if (text) this.drawText(ctx, text, r.x + r.width / 2, y);
      y += lineHeight;
    }
    if (barRoom && breadth) {
      const width = Math.min(r.width - 16, 120);
      let x = r.x + (r.width - width) / 2;
      const by = r.y + r.height - 9;
      ctx.fillStyle = withAlpha(ink, 0.25);
      ctx.fillRect(x, by, width, 4);
      for (const [count, tone] of [
        [breadth.up, 'up'],
        [breadth.flat, 'flat'],
        [breadth.down, 'down'],
      ] as const) {
        if (!count) continue;
        const w = (count / counted) * width;
        ctx.fillStyle = this.toneColor(tone);
        ctx.fillRect(x, by, w, 4);
        x += w;
      }
      // An all-rising sector's bar is the tile's own colour: the outline keeps it visible.
      ctx.strokeStyle = withAlpha(ink, 0.35);
      ctx.lineWidth = 1;
      ctx.strokeRect(x - width - 0.5, by - 0.5, width + 1, 5);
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
      this.percent(this.changeOf(item)),
      this.value(item.value),
    ]);
  }

  protected tooltipLines(node: HeatMapNode): readonly string[] {
    if (node.type === 'back') return [];
    if (node.type === 'group')
      return [
        node.group.name,
        `${this.t('overview.change')}: ${this.percent(node.group.change) || '—'}`,
      ];
    const item = node.item;
    return [
      item.symbol,
      `${this.t('overview.change')}: ${this.percent(this.changeOf(item)) || '—'}`,
    ];
  }

  protected override card(node: HeatMapNode): ViewCard | null {
    if (node.type === 'back') return null;
    if (node.type === 'group') {
      const group = node.group;
      const members = this.items
        .filter((i) => i.group === group.name)
        .map((i) => ({ item: i, change: this.changeOf(i) }))
        .filter((m): m is { item: HeatMapItem; change: number } => m.change !== null);
      const best = members.reduce<(typeof members)[number] | null>(
        (b, m) => (b === null || m.change > b.change ? m : b),
        null,
      );
      const worst = members.reduce<(typeof members)[number] | null>(
        (w, m) => (w === null || m.change < w.change ? m : w),
        null,
      );
      const rows: ViewCardRow[] = [];
      if (best && members.length > 1)
        rows.push({
          label: this.t('overview.best'),
          value: `${best.item.symbol}  ${this.percent(best.change)}`,
          tone: this.toneOf(best.change),
        });
      if (worst && members.length > 1)
        rows.push({
          label: this.t('overview.worst'),
          value: `${worst.item.symbol}  ${this.percent(worst.change)}`,
          tone: this.toneOf(worst.change),
        });
      const b = group.breadth;
      return {
        title: group.name,
        subtitle: this.t('overview.items', { count: this.digits(String(group.count)) }),
        badge:
          group.change === null
            ? null
            : { text: this.percent(group.change), tone: this.toneOf(group.change) },
        rows,
        breadth: {
          label: this.t('overview.breadth', {
            up: this.digits(String(b.up)),
            down: this.digits(String(b.down)),
            flat: this.digits(String(b.flat)),
          }),
          ...b,
        },
        ...(this.gridOptions.drillDown === false
          ? {}
          : { hint: this.t('overview.openHint', { group: group.name }) }),
      };
    }
    const item = node.item;
    const change = this.changeOf(item);
    const rows: ViewCardRow[] = [];
    const periods = item.changes ? Object.entries(item.changes) : [];
    if (periods.length) {
      rows.push({
        label: this.gridOptions.changeLabel ?? this.t('overview.change'),
        value: this.percent(item.change ?? null) || '—',
        tone: this.toneOf(item.change),
      });
      for (const [period, value] of periods)
        rows.push({ label: period, value: this.percent(value) || '—', tone: this.toneOf(value) });
    }
    if (item.history) {
      const g = sparklinePoints(item.history, { width: 1, height: 1 });
      if (g.min !== null && g.max !== null)
        rows.push({
          label: this.t('overview.range'),
          value: `${this.value(g.min)} – ${this.value(g.max)}`,
        });
    }
    const value = this.value(item.value);
    return {
      title: item.symbol,
      subtitle: [item.name, item.group].filter(Boolean).join(' · ') || undefined,
      ...(value ? { headline: value } : {}),
      badge: change === null ? null : { text: this.percent(change), tone: this.toneOf(change) },
      spark: item.history ?? null,
      rows,
    };
  }

  protected table(): ViewTable {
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
        this.percent(this.changeOf(i)),
        this.value(i.value),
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
