/**
 * An order book: `[price, size]` levels. `OrderBookSnapshot` from `@market-chart/charts` fits as it is.
 * Unordered input and repeated prices are fine.
 */
export interface DepthBook {
  readonly bids: readonly (readonly [number, number])[];
  readonly asks: readonly (readonly [number, number])[];
}

export interface DepthLevel {
  readonly price: number;
  readonly size: number;
  /** Size of this level and every level closer to the mid price. */
  readonly total: number;
}

export interface DepthData {
  /** Highest price first. */
  readonly bids: readonly DepthLevel[];
  /** Lowest price first. */
  readonly asks: readonly DepthLevel[];
  readonly bestBid: number | null;
  readonly bestAsk: number | null;
  /** Midpoint of the best bid and ask, or the one side there is; null for an empty book. */
  readonly mid: number | null;
  readonly spread: number | null;
  /** Largest cumulative size of the levels kept (the y range of a depth chart). */
  readonly maxTotal: number;
}

export interface DepthOptions {
  /** Levels kept per side, nearest first (default: all). */
  readonly maxLevels?: number;
  /** Keep only prices within this fraction of the mid price (e.g. 0.02 for ±2 %; default: all). */
  readonly range?: number;
}

/** Bounds of what a hostile or broken feed can make the chart process. */
const MAX_INPUT_LEVELS = 100_000;

function side(
  levels: readonly (readonly [number, number])[],
  descending: boolean,
): [number, number][] {
  const merged = new Map<number, number>();
  for (const level of levels.slice(0, MAX_INPUT_LEVELS)) {
    const [price, size] = level;
    if (!Number.isFinite(price) || !Number.isFinite(size) || size <= 0 || price <= 0) continue;
    merged.set(price, (merged.get(price) ?? 0) + size);
  }
  return [...merged].sort((a, b) => (descending ? b[0] - a[0] : a[0] - b[0]));
}

function accumulate(levels: [number, number][]): DepthLevel[] {
  let total = 0;
  return levels.map(([price, size]) => {
    total += size;
    return { price, size, total };
  });
}

/** Cumulative depth of both sides of an order book, sorted away from the mid price. */
export function depthLevels(book: DepthBook, options: DepthOptions = {}): DepthData {
  let bids = side(book.bids, true);
  let asks = side(book.asks, false);
  const bestBid = bids[0]?.[0] ?? null;
  const bestAsk = asks[0]?.[0] ?? null;
  const mid = bestBid !== null && bestAsk !== null ? (bestBid + bestAsk) / 2 : (bestBid ?? bestAsk);
  if (mid !== null && options.range && options.range > 0) {
    const low = mid * (1 - options.range);
    const high = mid * (1 + options.range);
    bids = bids.filter(([p]) => p >= low);
    asks = asks.filter(([p]) => p <= high);
  }
  if (options.maxLevels && options.maxLevels > 0) {
    bids = bids.slice(0, Math.floor(options.maxLevels));
    asks = asks.slice(0, Math.floor(options.maxLevels));
  }
  const bidLevels = accumulate(bids);
  const askLevels = accumulate(asks);
  return {
    bids: bidLevels,
    asks: askLevels,
    bestBid,
    bestAsk,
    mid,
    spread: bestBid !== null && bestAsk !== null ? bestAsk - bestBid : null,
    maxTotal: Math.max(bidLevels.at(-1)?.total ?? 0, askLevels.at(-1)?.total ?? 0),
  };
}
