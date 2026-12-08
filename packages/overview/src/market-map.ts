import { contrastText, createPriceFormatter, safeText } from '@market-chart/core';
import { changeColorScale } from './color-scale.js';
import type { ColorScale } from './color-scale.js';
import { OverviewError } from './errors.js';
import { insetRect, mirrorRect, squarify } from './layout.js';
import type { LayoutRect } from './layout.js';
import { drawSparkline } from './sparkline.js';
import { historyOf } from './sparkline-geometry.js';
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

export interface MarketMapItem {
  readonly symbol: string;
  readonly name?: string;
  /** Sector or any other grouping. */
  readonly group?: string;
  /** Tile size: market cap, volume or any positive value. Items without a positive size are left out. */
  readonly size: number;
  /** Change in percent (null or missing: no colour, neutral tile). */
  readonly change?: number | null;
  /** Last price, shown on large tiles and in the card. */
  readonly price?: number | null;
  /** Recent values (numbers, `{ time, value }` points or bars), drawn as a sparkline on large tiles and in the card. */
  readonly history?: SparklineData;
  /** Anything the application wants back in events. */
  readonly meta?: unknown;
}

/** A symbol tile or a group header the user can hover, focus and select. */
export type MarketMapNode =
  | { readonly type: 'item'; readonly item: MarketMapItem }
  | { readonly type: 'group'; readonly group: MarketMapGroup }
  | { readonly type: 'back'; readonly group: string };

/** Rising, unchanged and falling symbols of a group (symbols without a change are not counted). */
export interface Breadth {
  readonly up: number;
  readonly down: number;
  readonly flat: number;
}

export interface MarketMapGroup {
  readonly name: string;
  readonly size: number;
  /** Size-weighted average change of the group's items that have one; null when none has. */
  readonly change: number | null;
  readonly count: number;
  readonly breadth: Breadth;
  readonly rect: LayoutRect;
  /** Height of the header strip at the top of `rect` (0 when there is no room for one). */
  readonly headerHeight: number;
}

export interface MarketMapTile {
  readonly item: MarketMapItem;
  readonly rect: LayoutRect;
  readonly color: string;
}

export interface MarketMapOptions extends OverviewViewOptions {
  /** A colour scale, or the range (± percent, default 3) and steps of the theme's change colours. */
  readonly colorScale?: ColorScale | { readonly range?: number; readonly steps?: number };
  /** Group tiles by `group` (default: when any item has a group). */
  readonly grouped?: boolean;
  /** Clicking a group header shows only that group (default true). */
  readonly drillDown?: boolean;
  /** Name of the size column and tooltip line (default "Size"). */
  readonly sizeLabel?: string;
  /** Formats sizes (default compact: 1.2K, 3.4B…). */
  readonly formatSize?: (size: number) => string;
  /** Decimals of prices (default 2). */
  readonly priceDecimals?: number;
  /** `gradient` (default): tiles lit from above, for depth; `flat`: plain colour. */
  readonly shading?: 'gradient' | 'flat';
  /** Draw each item's `history` as a sparkline on tiles large enough (default true). */
  readonly tileSparklines?: boolean;
  /** Zoom into and out of a group when drilling (default true; never with reduced motion). */
  readonly animate?: boolean;
  /** Gap between tiles in CSS px (default 1). */
  readonly tileGap?: number;
  /** Gap between groups in CSS px (default 3). */
  readonly groupGap?: number;
  /** Most items accepted by `setData` (default 5000). */
  readonly maxItems?: number;
}

export interface MarketMapEvents extends OverviewEvents<MarketMapNode> {
  /** The view drilled into a group, or back to all groups (null). */
  drill: { readonly group: string | null };
}

const compact = createPriceFormatter({ type: 'volume', precision: 1 });
const ZOOM_MS = 320;

interface GroupLayout extends MarketMapGroup {
  readonly items: MarketMapItem[];
}

interface Zoom {
  /** Drilling in: the group's rectangle before; drilling out: null (read from the new layout). */
  readonly from: LayoutRect | null;
  readonly group: string;
  readonly out: boolean;
  start: number | null;
}

const finiteOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

/** Rising, unchanged and falling items. */
export function breadthOf(items: readonly { readonly change?: number | null }[]): Breadth {
  let up = 0;
  let down = 0;
  let flat = 0;
  for (const { change } of items) {
    if (change === null || change === undefined) continue;
    if (change > 0) up++;
    else if (change < 0) down++;
    else flat++;
  }
  return { up, down, flat };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpRect = (a: LayoutRect, b: LayoutRect, t: number): LayoutRect => ({
  x: lerp(a.x, b.x, t),
  y: lerp(a.y, b.y, t),
  width: lerp(a.width, b.width, t),
  height: lerp(a.height, b.height, t),
});

/**
 * Market map (treemap): one tile per symbol, sized by market cap or volume, coloured by change and grouped
 * by sector, with drill-down into a sector. Large tiles show the price and a sparkline; hovering shows a card
 * with the price, change, share of the sector and of the market, and recent values. Canvas-drawn, keyboard
 * and screen-reader accessible, right to left in Persian and Arabic.
 */
export class MarketMap extends CanvasView<MarketMapNode, MarketMapEvents> {
  private items: MarketMapItem[] = [];
  private _group: string | null = null;
  private groupLayouts: GroupLayout[] = [];
  private tileLayouts: MarketMapTile[] = [];
  private backBar: LayoutRect | null = null;
  private area: LayoutRect = { x: 0, y: 0, width: 0, height: 0 };
  private zoom: Zoom | null = null;
  private total = 0;
  private mapOptions: MarketMapOptions;

  constructor(container: HTMLElement, options: MarketMapOptions = {}) {
    super(container, options);
    this.mapOptions = options;
    this.ready();
  }

  override applyOptions(patch: Partial<MarketMapOptions>): void {
    this.mapOptions = { ...this.mapOptions, ...patch };
    super.applyOptions(patch);
  }

  /** Draws pending changes now and finishes a running zoom. */
  override render(): void {
    if (this.zoom) {
      this.zoom = null;
      this.invalidate();
    }
    super.render();
  }

  /** Replaces the symbols. Labels are cleaned of control characters; unusable entries are left out. */
  setData(items: readonly MarketMapItem[]): void {
    this.assertAlive();
    const max = this.mapOptions.maxItems ?? 5000;
    if (items.length > max) throw new OverviewError(`a market map shows at most ${max} items`);
    const clean: MarketMapItem[] = [];
    for (const raw of items) {
      const symbol = safeText(raw?.symbol, 64);
      if (!symbol || !Number.isFinite(raw.size) || !(raw.size > 0)) continue;
      const item: Record<string, unknown> = {
        symbol,
        size: raw.size,
        change: finiteOrNull(raw.change),
      };
      const name = safeText(raw.name, 120);
      const group = safeText(raw.group, 60);
      const price = finiteOrNull(raw.price);
      const history = historyOf(raw.history);
      if (name) item['name'] = name;
      if (group) item['group'] = group;
      if (price !== null) item['price'] = price;
      if (history) item['history'] = history;
      if ('meta' in raw) item['meta'] = raw.meta;
      clean.push(item as unknown as MarketMapItem);
    }
    this.items = clean;
    this.total = clean.reduce((s, i) => s + i.size, 0);
    if (this._group !== null && !clean.some((i) => i.group === this._group)) this._group = null;
    this.invalidate(true);
  }

  data(): readonly MarketMapItem[] {
    return this.items.slice();
  }

  /** The group shown on its own, or null for all groups. */
  currentGroup(): string | null {
    return this._group;
  }

  /** Shows only `group` (a group name present in the data). */
  drillDown(group: string): void {
    this.assertAlive();
    if (!this.items.some((i) => i.group === group))
      throw new OverviewError(`unknown group "${safeText(group, 60)}"`);
    if (this._group === group) return;
    const from = this.groupLayouts.find((g) => g.name === group)?.rect ?? null;
    this.startZoom(from ? { from, group, out: false, start: null } : null);
    this._group = group;
    this.invalidate(true);
    this.emitter.emit('drill', { group });
  }

  /** Back to all groups. */
  drillUp(): void {
    if (this._group === null) return;
    this.startZoom({ from: null, group: this._group, out: true, start: null });
    this._group = null;
    this.invalidate(true);
    this.emitter.emit('drill', { group: null });
  }

  /** Current tiles with their rectangles and colours (after layout). */
  tiles(): readonly MarketMapTile[] {
    this.render();
    return this.tileLayouts.slice();
  }

  /** Current groups (empty while drilled into one, or without groups). */
  groups(): readonly MarketMapGroup[] {
    this.render();
    return this.groupLayouts.map(({ items: _items, ...group }) => group);
  }

  // ───────────────────────────── view hooks ─────────────────────────────

  protected kind(): string {
    return this.t('overview.marketMap');
  }

  protected override summary(): string {
    return this.items.length
      ? this.t('overview.items', { count: this.digits(String(this.items.length)) })
      : '';
  }

  private startZoom(zoom: Zoom | null): void {
    this.zoom =
      zoom && this.mapOptions.animate !== false && !this.reducedMotion() && this.area.width > 0
        ? zoom
        : null;
  }

  private colorOptions(): { range: number; steps: number } {
    const option = this.mapOptions.colorScale;
    const plain = typeof option === 'function' ? {} : (option ?? {});
    return { range: plain.range ?? 3, steps: plain.steps ?? 0 };
  }

  private scale(): ColorScale {
    const option = this.mapOptions.colorScale;
    if (typeof option === 'function') return option;
    return changeColorScale(this.theme, option ?? {});
  }

  private grouped(): boolean {
    return this.mapOptions.grouped ?? this.items.some((i) => i.group !== undefined);
  }

  private formatSize(size: number): string {
    return this.digits((this.mapOptions.formatSize ?? compact)(size));
  }

  private price(value: number | null | undefined): string {
    return this.number(value ?? null, this.mapOptions.priceDecimals ?? 2);
  }

  protected override legendSpec(): ViewLegend | null {
    const option = this.mapOptions.colorScale;
    // A custom scale has its own domain; without knowing it, the view shows no legend.
    if (typeof option === 'function' || !this.items.length) return null;
    const { range } = this.colorOptions();
    const percent = (v: number) => this.tickText(v, '%');
    return {
      scale: this.scale(),
      min: -range,
      max: range,
      ticks: [-range, -range / 2, 0, range / 2, range],
      format: percent,
    };
  }

  protected override legendValueOf(node: MarketMapNode): number | null | undefined {
    return node.type === 'item' ? (node.item.change ?? null) : undefined;
  }

  protected layout(width: number, height: number): void {
    const full: LayoutRect = { x: 0, y: 0, width, height };
    const scale = this.scale();
    const tileGap = Math.max(0, this.mapOptions.tileGap ?? 1);
    const groupGap = Math.max(0, this.mapOptions.groupGap ?? 3);
    const header = Math.round(this.fontSize + 10);
    const tiles: MarketMapTile[] = [];
    const groups: GroupLayout[] = [];
    this.backBar = null;
    const mirror = (r: LayoutRect) => (this.rtl ? mirrorRect(r, width) : r);
    const placeTiles = (list: MarketMapItem[], area: LayoutRect) => {
      const rects = squarify(
        list.map((i) => i.size),
        area,
      );
      list.forEach((item, i) => {
        tiles.push({
          item,
          rect: mirror(insetRect(rects[i]!, tileGap / 2)),
          color: scale(item.change ?? null),
        });
      });
    };

    let area = full;
    let list = this.items;
    if (this._group !== null) {
      this.backBar = { x: 0, y: 0, width, height: Math.min(header, height) };
      area = {
        x: 0,
        y: this.backBar.height,
        width,
        height: Math.max(0, height - this.backBar.height),
      };
      list = this.items.filter((i) => i.group === this._group);
      placeTiles(list, area);
    } else if (this.grouped()) {
      const byGroup = new Map<string, MarketMapItem[]>();
      for (const item of list) {
        const key = item.group ?? '';
        let entry = byGroup.get(key);
        if (!entry) byGroup.set(key, (entry = []));
        entry.push(item);
      }
      const entries = [...byGroup];
      const sizes = entries.map(([, members]) => members.reduce((s, i) => s + i.size, 0));
      const rects = squarify(sizes, area);
      entries.forEach(([name, members], g) => {
        const rect = insetRect(rects[g]!, groupGap / 2);
        const headerHeight = rect.height >= header * 2.5 && rect.width >= 48 ? header : 0;
        const weighted = members.filter((i) => i.change !== null && i.change !== undefined);
        const weight = weighted.reduce((s, i) => s + i.size, 0);
        const change =
          weight > 0 ? weighted.reduce((s, i) => s + i.size * i.change!, 0) / weight : null;
        groups.push({
          name,
          size: sizes[g]!,
          change,
          count: members.length,
          breadth: breadthOf(members),
          rect: mirror(rect),
          headerHeight,
          items: members,
        });
        placeTiles(members, {
          x: rect.x,
          y: rect.y + headerHeight,
          width: rect.width,
          height: Math.max(0, rect.height - headerHeight),
        });
      });
    } else placeTiles(list, area);

    this.area = area;
    this.groupLayouts = groups;
    this.tileLayouts = tiles;
    // Reading order: back bar, then each group's header followed by its tiles.
    const targets: { item: MarketMapNode; rect: LayoutRect }[] = [];
    if (this.backBar && this._group !== null)
      targets.push({ item: { type: 'back', group: this._group }, rect: this.backBar });
    if (groups.length) {
      for (const group of groups) {
        const { items: _items, ...publicGroup } = group;
        if (group.headerHeight > 0 && group.name)
          targets.push({
            item: { type: 'group', group: publicGroup },
            rect: { ...group.rect, height: group.headerHeight },
          });
        for (const tile of tiles)
          if (tile.item.group === group.name || (!group.name && tile.item.group === undefined))
            targets.push({ item: { type: 'item', item: tile.item }, rect: tile.rect });
      }
    } else
      for (const tile of tiles)
        targets.push({ item: { type: 'item', item: tile.item }, rect: tile.rect });
    this.targets = targets;
  }

  protected paint(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const theme = this.theme;
    ctx.textBaseline = 'middle';
    if (!this.items.length) {
      ctx.fillStyle = theme.textColor;
      ctx.font = this.font();
      ctx.textAlign = 'center';
      this.drawText(ctx, this.t('overview.noData'), width / 2, height / 2);
      return;
    }
    if (this.backBar) this.paintBackBar(ctx, this.backBar);
    const zoomed = this.applyZoom(ctx);
    for (const group of this.groupLayouts) this.paintHeader(ctx, group);
    for (const tile of this.tileLayouts) this.paintTile(ctx, tile);
    if (zoomed) ctx.restore();
  }

  /** Sets the zoom transform for this frame (and schedules the next); true when the context was saved. */
  private applyZoom(ctx: CanvasRenderingContext2D): boolean {
    const zoom = this.zoom;
    if (!zoom) return false;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    zoom.start ??= now;
    const t = Math.min(1, (now - zoom.start) / ZOOM_MS);
    const e = 1 - (1 - t) ** 3;
    const area = this.area;
    // Drilling in: the area grows out of the group's old rectangle. Out: the group shrinks back into place.
    let source: LayoutRect;
    let shown: LayoutRect;
    if (zoom.out) {
      const group = this.groupLayouts.find((g) => g.name === zoom.group)?.rect;
      if (!group) {
        this.zoom = null;
        return false;
      }
      source = group;
      shown = lerpRect(area, group, e);
    } else {
      source = area;
      shown = lerpRect(zoom.from!, area, e);
    }
    if (t >= 1) this.zoom = null;
    else this.invalidate();
    if (source.width <= 0 || source.height <= 0) return false;
    const sx = shown.width / source.width;
    const sy = shown.height / source.height;
    ctx.save();
    ctx.beginPath();
    ctx.rect(area.x, area.y, area.width, area.height);
    ctx.clip();
    ctx.translate(shown.x - source.x * sx, shown.y - source.y * sy);
    ctx.scale(sx, sy);
    return true;
  }

  private paintBackBar(ctx: CanvasRenderingContext2D, bar: LayoutRect): void {
    const theme = this.theme;
    ctx.fillStyle = theme.crosshairLabelBackground;
    ctx.fillRect(bar.x, bar.y, bar.width, bar.height);
    ctx.fillStyle = theme.crosshairLabelText;
    ctx.font = this.font(1, '600');
    ctx.textAlign = 'start';
    const arrow = this.rtl ? '→' : '←';
    const group = this.groupLayoutsAll().find((g) => g.name === this._group);
    const change = group?.change ?? null;
    const label = `${arrow} ${this.t('overview.all')} / ${this._group ?? ''}${change === null ? '' : `  ${this.percent(change)}`}`;
    this.drawText(
      ctx,
      this.fitText(ctx, label, bar.width - 16),
      this.rtl ? bar.width - 8 : 8,
      bar.y + bar.height / 2,
    );
  }

  /** Header strip: name and weighted change, and a bar of rising and falling symbols at the end. */
  private paintHeader(ctx: CanvasRenderingContext2D, group: GroupLayout): void {
    if (!group.headerHeight) return;
    const theme = this.theme;
    const r = group.rect;
    const h = group.headerHeight;
    ctx.fillStyle = theme.crosshairLabelBackground;
    ctx.fillRect(r.x, r.y, r.width, h);
    // A thin line in the group's change colour under the header.
    ctx.fillStyle = this.scale()(group.change);
    ctx.fillRect(r.x, r.y + h - 2, r.width, 2);
    const { up, down, flat } = group.breadth;
    const counted = up + down + flat;
    const barWidth = r.width >= 160 && counted ? Math.min(64, r.width * 0.22) : 0;
    if (barWidth) {
      const bx = this.rtl ? r.x + 6 : r.x + r.width - barWidth - 6;
      const by = r.y + h / 2 - 2.5;
      let x = bx;
      for (const [count, tone] of [
        [up, 'up'],
        [flat, 'flat'],
        [down, 'down'],
      ] as const) {
        if (!count) continue;
        const w = (count / counted) * barWidth;
        ctx.fillStyle = this.toneColor(tone);
        ctx.fillRect(x, by, w, 5);
        x += w;
      }
    }
    ctx.fillStyle = theme.crosshairLabelText;
    ctx.font = this.font(0.92, '600');
    ctx.textAlign = 'start';
    const text = `${group.name}${group.change === null ? '' : `  ${this.percent(group.change)}`}`;
    this.drawText(
      ctx,
      this.fitText(ctx, text, r.width - 10 - (barWidth ? barWidth + 8 : 0)),
      this.rtl ? r.x + r.width - 5 : r.x + 5,
      r.y + (h - 2) / 2,
    );
  }

  /** A tile: colour, depth shading, symbol, change and price, and a sparkline when there is room. */
  private paintTile(ctx: CanvasRenderingContext2D, tile: MarketMapTile): void {
    const r = tile.rect;
    if (r.width <= 0 || r.height <= 0) return;
    ctx.fillStyle = tile.color;
    ctx.fillRect(r.x, r.y, r.width, r.height);
    if (this.mapOptions.shading !== 'flat') {
      const shade = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.height);
      shade.addColorStop(0, 'rgba(255, 255, 255, 0.12)');
      shade.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
      shade.addColorStop(1, 'rgba(0, 0, 0, 0.18)');
      ctx.fillStyle = shade;
      ctx.fillRect(r.x, r.y, r.width, r.height);
    }
    // Text grows with the tile, within limits; tiny tiles stay unlabelled.
    const scale = Math.max(0.85, Math.min(2.4, Math.sqrt(r.width * r.height) / 70));
    const size = this.fontSize * scale;
    if (r.height < size * 1.2 || r.width < size * 2) return;
    const ink = contrastText(tile.color);
    const item = tile.item;
    const history = item.history;
    const spark =
      this.mapOptions.tileSparklines !== false &&
      history !== undefined &&
      r.width >= 72 &&
      r.height >= size * 4.6;
    const sparkHeight = spark ? Math.min(r.height * 0.3, 46) : 0;
    const textBox = { y: r.y, height: r.height - (spark ? sparkHeight + 4 : 0) };

    const lines: { text: string; scale: number; weight: string; alpha: number }[] = [
      { text: item.symbol, scale, weight: '700', alpha: 1 },
    ];
    const change = this.percent(item.change ?? null);
    if (change) lines.push({ text: change, scale: scale * 0.85, weight: '600', alpha: 1 });
    const price = this.price(item.price);
    if (price) lines.push({ text: price, scale: scale * 0.72, weight: '', alpha: 0.82 });
    const lineHeight = size * 1.18;
    while (lines.length > 1 && lines.length * lineHeight > textBox.height - 2) lines.pop();
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    const cx = r.x + r.width / 2;
    let y = textBox.y + textBox.height / 2 - ((lines.length - 1) * lineHeight) / 2;
    for (const [i, line] of lines.entries()) {
      ctx.font = this.font(line.scale, line.weight);
      ctx.globalAlpha = line.alpha;
      const text = this.fitText(ctx, line.text, r.width - 6);
      if (!text && i === 0) break;
      if (text) this.drawText(ctx, text, cx, y);
      y += lineHeight;
    }
    ctx.globalAlpha = 1;
    if (spark) {
      drawSparkline(
        ctx,
        history,
        {
          x: r.x + 6,
          y: r.y + r.height - sparkHeight - 4,
          width: r.width - 12,
          height: sparkHeight,
        },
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

  /** Group statistics including the one drilled into (for the back bar). */
  private groupLayoutsAll(): { name: string; change: number | null }[] {
    const byGroup = new Map<string, { weight: number; sum: number }>();
    for (const item of this.items) {
      if (item.group === undefined) continue;
      const entry = byGroup.get(item.group) ?? { weight: 0, sum: 0 };
      if (item.change !== null && item.change !== undefined) {
        entry.weight += item.size;
        entry.sum += item.size * item.change;
      }
      byGroup.set(item.group, entry);
    }
    return [...byGroup].map(([name, e]) => ({
      name,
      change: e.weight > 0 ? e.sum / e.weight : null,
    }));
  }

  protected describe(node: MarketMapNode): string {
    if (node.type === 'back') return `${this.t('overview.back')}: ${this.t('overview.all')}`;
    if (node.type === 'group')
      return this.t('overview.groupItems', {
        group: node.group.name,
        count: this.digits(String(node.group.count)),
        change: this.percent(node.group.change),
      });
    const item = node.item;
    const parts = [
      item.symbol,
      item.name,
      item.group,
      this.price(item.price),
      this.percent(item.change ?? null),
    ];
    parts.push(
      `${this.mapOptions.sizeLabel ?? this.t('overview.size')} ${this.formatSize(item.size)}`,
    );
    return this.list(parts);
  }

  protected tooltipLines(node: MarketMapNode): readonly string[] {
    if (node.type === 'back') return [];
    if (node.type === 'group')
      return [
        node.group.name,
        `${this.t('overview.change')}: ${this.percent(node.group.change)}`,
        this.t('overview.items', { count: this.digits(String(node.group.count)) }),
      ];
    const item = node.item;
    return [
      item.name ? `${item.symbol} · ${item.name}` : item.symbol,
      `${this.t('overview.change')}: ${this.percent(item.change ?? null) || '—'}`,
    ];
  }

  protected override card(node: MarketMapNode): ViewCard | null {
    if (node.type === 'back') return null;
    const sizeLabel = this.mapOptions.sizeLabel ?? this.t('overview.size');
    if (node.type === 'group') {
      const group = node.group;
      const members = this.items.filter((i) => i.group === group.name);
      const withChange = members.filter((i) => i.change !== null && i.change !== undefined);
      const best = withChange.reduce<MarketMapItem | null>(
        (b, i) => (b === null || i.change! > b.change! ? i : b),
        null,
      );
      const worst = withChange.reduce<MarketMapItem | null>(
        (w, i) => (w === null || i.change! < w.change! ? i : w),
        null,
      );
      const rows: ViewCardRow[] = [
        { label: sizeLabel, value: this.formatSize(group.size) },
        { label: this.t('overview.shareTotal'), value: this.sharePercent(group.size / this.total) },
      ];
      if (best && withChange.length > 1)
        rows.push({
          label: this.t('overview.best'),
          value: `${best.symbol}  ${this.percent(best.change)}`,
          tone: this.toneOf(best.change),
        });
      if (worst && withChange.length > 1)
        rows.push({
          label: this.t('overview.worst'),
          value: `${worst.symbol}  ${this.percent(worst.change)}`,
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
        ...(this.mapOptions.drillDown === false
          ? {}
          : { hint: this.t('overview.openHint', { group: group.name }) }),
      };
    }
    const item = node.item;
    const groupTotal =
      item.group === undefined
        ? 0
        : this.items.filter((i) => i.group === item.group).reduce((s, i) => s + i.size, 0);
    const price = this.price(item.price);
    const change = item.change ?? null;
    return {
      title: item.symbol,
      subtitle: [item.name, item.group].filter(Boolean).join(' · ') || undefined,
      ...(price ? { headline: price } : {}),
      badge: change === null ? null : { text: this.percent(change), tone: this.toneOf(change) },
      spark: item.history ?? null,
      rows: [
        { label: sizeLabel, value: this.formatSize(item.size) },
        { label: this.t('overview.shareTotal'), value: this.sharePercent(item.size / this.total) },
      ],
      share:
        item.group !== undefined && groupTotal > 0 && this.grouped()
          ? {
              label: this.t('overview.shareOf', { group: item.group }),
              value: item.size / groupTotal,
            }
          : null,
    };
  }

  protected table(): ViewTable {
    const prices = this.items.some((i) => i.price !== undefined);
    return {
      caption: this.kind(),
      headers: [
        this.t('overview.symbol'),
        this.t('overview.name'),
        this.t('overview.group'),
        ...(prices ? [this.t('overview.price')] : []),
        this.t('overview.change'),
        this.mapOptions.sizeLabel ?? this.t('overview.size'),
      ],
      rows: this.items.map((i) => [
        i.symbol,
        i.name ?? '',
        i.group ?? '',
        ...(prices ? [this.price(i.price)] : []),
        this.percent(i.change ?? null),
        this.formatSize(i.size),
      ]),
    };
  }

  protected override activate(node: MarketMapNode): void {
    if (node.type === 'back') this.drillUp();
    else if (node.type === 'group') {
      if (this.mapOptions.drillDown !== false) this.drillDown(node.group.name);
      this.emitter.emit('select', { item: node });
    } else this.emitter.emit('select', { item: node });
  }

  protected override escape(): boolean {
    if (this._group === null) return false;
    this.drillUp();
    return true;
  }
}

/** Creates a market map in `container`. */
export function createMarketMap(container: HTMLElement, options: MarketMapOptions = {}): MarketMap {
  return new MarketMap(container, options);
}
