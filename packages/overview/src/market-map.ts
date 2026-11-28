import { contrastText, createPriceFormatter, safeText } from '@market-chart/core';
import { changeColorScale } from './color-scale.js';
import type { ColorScale } from './color-scale.js';
import { OverviewError } from './errors.js';
import { insetRect, mirrorRect, squarify } from './layout.js';
import type { LayoutRect } from './layout.js';
import { CanvasView } from './view.js';
import type { OverviewEvents, OverviewViewOptions, ViewTable } from './view.js';

export interface MarketMapItem {
  readonly symbol: string;
  readonly name?: string;
  /** Sector or any other grouping. */
  readonly group?: string;
  /** Tile size: market cap, volume or any positive value. Items without a positive size are left out. */
  readonly size: number;
  /** Change in percent (null or missing: no colour, neutral tile). */
  readonly change?: number | null;
  /** Anything the application wants back in events. */
  readonly meta?: unknown;
}

/** A symbol tile or a group header the user can hover, focus and select. */
export type MarketMapNode =
  | { readonly type: 'item'; readonly item: MarketMapItem }
  | { readonly type: 'group'; readonly group: MarketMapGroup }
  | { readonly type: 'back'; readonly group: string };

export interface MarketMapGroup {
  readonly name: string;
  readonly size: number;
  /** Size-weighted average change of the group's items that have one; null when none has. */
  readonly change: number | null;
  readonly count: number;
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

interface GroupLayout extends MarketMapGroup {
  readonly items: MarketMapItem[];
}

/**
 * Market map (treemap): one tile per symbol, sized by market cap or volume, coloured by change and grouped
 * by sector, with drill-down into a sector. Canvas-drawn, keyboard and screen-reader accessible, right to
 * left in Persian and Arabic.
 */
export class MarketMap extends CanvasView<MarketMapNode, MarketMapEvents> {
  private items: MarketMapItem[] = [];
  private _group: string | null = null;
  private groupLayouts: GroupLayout[] = [];
  private tileLayouts: MarketMapTile[] = [];
  private backBar: LayoutRect | null = null;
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

  /** Replaces the symbols. Labels are cleaned of control characters; unusable entries are left out. */
  setData(items: readonly MarketMapItem[]): void {
    this.assertAlive();
    const max = this.mapOptions.maxItems ?? 5000;
    if (items.length > max) throw new OverviewError(`a market map shows at most ${max} items`);
    const clean: MarketMapItem[] = [];
    for (const raw of items) {
      const symbol = safeText(raw?.symbol, 64);
      if (!symbol || !Number.isFinite(raw.size) || !(raw.size > 0)) continue;
      const change =
        typeof raw.change === 'number' && Number.isFinite(raw.change) ? raw.change : null;
      const item: Record<string, unknown> = { symbol, size: raw.size, change };
      const name = safeText(raw.name, 120);
      const group = safeText(raw.group, 60);
      if (name) item['name'] = name;
      if (group) item['group'] = group;
      if ('meta' in raw) item['meta'] = raw.meta;
      clean.push(item as unknown as MarketMapItem);
    }
    this.items = clean;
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
    this._group = group;
    this.invalidate(true);
    this.emitter.emit('drill', { group });
  }

  /** Back to all groups. */
  drillUp(): void {
    if (this._group === null) return;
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

  protected layout(width: number, height: number): void {
    const full: LayoutRect = { x: 0, y: 0, width, height };
    const scale = this.scale();
    const tileGap = Math.max(0, this.mapOptions.tileGap ?? 1);
    const groupGap = Math.max(0, this.mapOptions.groupGap ?? 3);
    const header = Math.round(this.fontSize + 8);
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
      const arrow = this.rtl ? '→' : '←';
      const group = this.groupLayoutsAll().find((g) => g.name === this._group);
      const change = group?.change ?? null;
      const label = `${arrow} ${this.t('overview.all')} / ${this._group ?? ''}${change === null ? '' : `  ${this.percent(change)}`}`;
      ctx.fillText(
        this.fitText(ctx, label, bar.width - 16),
        this.rtl ? bar.width - 8 : 8,
        bar.y + bar.height / 2,
      );
    }
    for (const group of this.groupLayouts) {
      if (!group.headerHeight) continue;
      const r = group.rect;
      ctx.fillStyle = theme.crosshairLabelBackground;
      ctx.fillRect(r.x, r.y, r.width, group.headerHeight);
      ctx.fillStyle = theme.crosshairLabelText;
      ctx.font = this.font(0.92, '600');
      ctx.textAlign = 'start';
      const text = `${group.name}${group.change === null ? '' : `  ${this.percent(group.change)}`}`;
      ctx.fillText(
        this.fitText(ctx, text, r.width - 10),
        this.rtl ? r.x + r.width - 5 : r.x + 5,
        r.y + group.headerHeight / 2,
      );
    }
    ctx.textAlign = 'center';
    for (const tile of this.tileLayouts) {
      const r = tile.rect;
      if (r.width <= 0 || r.height <= 0) continue;
      ctx.fillStyle = tile.color;
      ctx.fillRect(r.x, r.y, r.width, r.height);
      // Text grows with the tile, within limits; tiny tiles stay unlabelled.
      const scale = Math.max(0.85, Math.min(2.4, Math.sqrt(r.width * r.height) / 70));
      const size = this.fontSize * scale;
      if (r.height < size * 1.2 || r.width < size * 2) continue;
      ctx.fillStyle = contrastText(tile.color);
      const cx = r.x + r.width / 2;
      const change = this.percent(tile.item.change ?? null);
      const twoLines = change !== '' && r.height >= size * 2.6;
      ctx.font = this.font(scale, '600');
      const symbol = this.fitText(ctx, tile.item.symbol, r.width - 6);
      if (!symbol) continue;
      ctx.fillText(symbol, cx, r.y + r.height / 2 - (twoLines ? size * 0.6 : 0));
      if (twoLines) {
        ctx.font = this.font(scale * 0.85);
        ctx.fillText(this.fitText(ctx, change, r.width - 6), cx, r.y + r.height / 2 + size * 0.65);
      }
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
    const parts = [item.symbol, item.name, item.group, this.percent(item.change ?? null)];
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
        ...(this.mapOptions.drillDown === false
          ? []
          : [this.t('overview.drill', { group: node.group.name })]),
      ];
    const item = node.item;
    return [
      item.name ? `${item.symbol} · ${item.name}` : item.symbol,
      ...(item.group ? [item.group] : []),
      `${this.t('overview.change')}: ${this.percent(item.change ?? null) || '—'}`,
      `${this.mapOptions.sizeLabel ?? this.t('overview.size')}: ${this.formatSize(item.size)}`,
    ];
  }

  protected table(): ViewTable {
    return {
      caption: this.kind(),
      headers: [
        this.t('overview.symbol'),
        this.t('overview.name'),
        this.t('overview.group'),
        this.t('overview.change'),
        this.mapOptions.sizeLabel ?? this.t('overview.size'),
      ],
      rows: this.items.map((i) => [
        i.symbol,
        i.name ?? '',
        i.group ?? '',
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
