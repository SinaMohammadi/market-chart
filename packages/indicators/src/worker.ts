import { createTradingSession } from '@market-chart/core';
import type { TradingSession, TradingSessionSpec } from '@market-chart/core';
import { createDefaultRegistry } from './builtins.js';
import type { IndicatorRegistry } from './registry.js';
import { computeIndicator } from './runner.js';
import type { IndicatorResult } from './runner.js';
import type { Bar, VolumeDeltaSource } from './types.js';
import { IndicatorError } from './types.js';

/** Bars as columns (one typed array per field, equal lengths, times ascending). */
export interface BarColumns {
  readonly time: Float64Array;
  readonly open: Float64Array;
  readonly high: Float64Array;
  readonly low: Float64Array;
  readonly close: Float64Array;
  readonly volume: Float64Array;
}

/** The part of `Worker` (or `MessagePort`, or `self` inside a worker) the transport uses. */
export interface WorkerEndpoint {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
}

interface ComputeRequest {
  readonly kind: 'compute';
  readonly id: number;
  readonly type: string;
  readonly params: Readonly<Record<string, unknown>> | undefined;
  readonly bars: BarColumns;
  readonly session: TradingSessionSpec | null;
  /** Buy and sell volume per bar (aligned with `bars`; NaN where unknown). */
  readonly delta: { readonly buy: Float64Array; readonly sell: Float64Array } | null;
}

type WorkerResponse =
  | {
      readonly kind: 'result';
      readonly id: number;
      readonly length: number;
      readonly times: Float64Array;
      readonly values: Float64Array[];
      readonly barUp: Uint8Array;
    }
  | { readonly kind: 'error'; readonly id: number; readonly message: string };

/** Largest request a worker accepts (bars). */
const MAX_BARS = 20_000_000;
const FIELDS = ['time', 'open', 'high', 'low', 'close', 'volume'] as const;

function toColumns(bars: readonly Bar[] | BarColumns): BarColumns {
  if (!Array.isArray(bars)) {
    const c = bars as BarColumns;
    // Copies: transferring the caller's own buffers would empty them.
    return {
      time: c.time.slice(),
      open: c.open.slice(),
      high: c.high.slice(),
      low: c.low.slice(),
      close: c.close.slice(),
      volume: c.volume.slice(),
    };
  }
  const list = bars as readonly Bar[];
  const n = list.length;
  const out = {
    time: new Float64Array(n),
    open: new Float64Array(n),
    high: new Float64Array(n),
    low: new Float64Array(n),
    close: new Float64Array(n),
    volume: new Float64Array(n),
  };
  for (let i = 0; i < n; i++) {
    const b = list[i]!;
    out.time[i] = b.time;
    out.open[i] = b.open;
    out.high[i] = b.high;
    out.low[i] = b.low;
    out.close[i] = b.close;
    out.volume[i] = b.volume;
  }
  return out;
}

function fromColumns(c: BarColumns): Bar[] {
  const out: Bar[] = new Array<Bar>(c.time.length);
  for (let i = 0; i < c.time.length; i++)
    out[i] = {
      time: c.time[i]!,
      open: c.open[i]!,
      high: c.high[i]!,
      low: c.low[i]!,
      close: c.close[i]!,
      volume: c.volume[i]!,
    };
  return out;
}

function validate(message: unknown): ComputeRequest {
  const m = message as Partial<ComputeRequest> | null;
  if (!m || typeof m !== 'object' || m.kind !== 'compute')
    throw new IndicatorError('unknown request');
  if (typeof m.type !== 'string' || m.type.length > 64)
    throw new IndicatorError('invalid indicator type');
  const bars = m.bars as BarColumns | undefined;
  if (!bars || typeof bars !== 'object') throw new IndicatorError('missing bars');
  const n = bars.time?.length;
  if (!(bars.time instanceof Float64Array) || n > MAX_BARS)
    throw new IndicatorError(`bars must be Float64Array columns of at most ${MAX_BARS} values`);
  for (const f of FIELDS)
    if (!(bars[f] instanceof Float64Array) || bars[f].length !== n)
      throw new IndicatorError(`bars.${f} must be a Float64Array of the same length as bars.time`);
  if (m.params !== undefined && (typeof m.params !== 'object' || m.params === null))
    throw new IndicatorError('params must be an object');
  const delta = m.delta ?? null;
  if (
    delta !== null &&
    (!(delta.buy instanceof Float64Array) ||
      !(delta.sell instanceof Float64Array) ||
      delta.buy.length !== n ||
      delta.sell.length !== n)
  )
    throw new IndicatorError('delta must be buy and sell Float64Arrays aligned with the bars');
  return m as ComputeRequest;
}

/**
 * Answers indicator requests in a worker: call it in your worker script.
 *
 * ```ts
 * // indicator-worker.ts
 * import { serveIndicators } from '@market-chart/indicators';
 * serveIndicators(self);
 * ```
 *
 * Pass a registry with your own definitions to compute custom indicators. Requests are validated; a bad
 * request or a failing calculation is answered with an error, and the worker keeps serving. Returns `stop`.
 */
export function serveIndicators(
  endpoint: WorkerEndpoint,
  options: { readonly registry?: IndicatorRegistry } = {},
): () => void {
  const registry = options.registry ?? createDefaultRegistry();
  const onMessage = (event: MessageEvent): void => {
    const id =
      typeof (event.data as { id?: unknown })?.id === 'number'
        ? (event.data as { id: number }).id
        : -1;
    let response: WorkerResponse;
    let transfer: Transferable[] = [];
    try {
      const request = validate(event.data);
      if (!registry.has(request.type))
        throw new IndicatorError(`unknown indicator type "${request.type}"`);
      let session: TradingSession | null = null;
      if (request.session) session = createTradingSession(request.session);
      let volumeDelta: VolumeDeltaSource | null = null;
      if (request.delta) {
        const byTime = new Map<number, { buy: number; sell: number }>();
        const { buy, sell } = request.delta;
        for (let i = 0; i < buy.length; i++)
          if (Number.isFinite(buy[i]) && Number.isFinite(sell[i]))
            byTime.set(request.bars.time[i]!, { buy: buy[i]!, sell: sell[i]! });
        volumeDelta = { at: (time) => byTime.get(time) ?? null };
      }
      const result = computeIndicator(
        registry.get(request.type),
        fromColumns(request.bars),
        request.params,
        { session, volumeDelta },
      );
      response = {
        kind: 'result',
        id,
        length: result.length,
        times: result.times as Float64Array,
        values: result.values as Float64Array[],
        barUp: result.barUp as Uint8Array,
      };
      transfer = [
        response.times.buffer,
        response.barUp.buffer,
        ...response.values.map((v) => v.buffer),
      ];
    } catch (error) {
      response = {
        kind: 'error',
        id,
        message: error instanceof Error ? error.message : String(error),
      };
    }
    endpoint.postMessage(response, transfer);
  };
  endpoint.addEventListener('message', onMessage);
  return () => endpoint.removeEventListener('message', onMessage);
}

export interface IndicatorWorkerComputeOptions {
  readonly params?: Readonly<Record<string, unknown>>;
  /** Trading session for session-based indicators (sent as its description). */
  readonly session?: TradingSession | null;
  /** Per-bar buy/sell volume for CVD (read on this thread for each bar, then sent as arrays). */
  readonly volumeDelta?: VolumeDeltaSource | null;
  /** Cancels waiting for the answer (the worker still finishes the calculation it started). */
  readonly signal?: AbortSignal;
}

export interface IndicatorWorker {
  /** Computes an indicator in the worker: the same result as `computeIndicator`, without blocking the page. */
  compute(
    type: string,
    bars: readonly Bar[] | BarColumns,
    options?: IndicatorWorkerComputeOptions,
  ): Promise<IndicatorResult>;
  /** Pending requests. */
  readonly pending: number;
  /** Rejects pending requests, stops listening, and terminates the worker when it can be terminated. */
  close(): void;
}

/**
 * The page side of an indicator worker (see `serveIndicators`):
 *
 * ```ts
 * const worker = createIndicatorWorker(
 *   new Worker(new URL('./indicator-worker.ts', import.meta.url), { type: 'module' }),
 * );
 * const rsi = await worker.compute('rsi', bars, { params: { length: 14 } });
 * ```
 *
 * Bars are sent as typed-array columns and the results come back as transferred typed arrays, so a million
 * bars cost a few memory copies rather than a million objects.
 */
export function createIndicatorWorker(
  endpoint: WorkerEndpoint & { terminate?(): void },
): IndicatorWorker {
  let nextId = 1;
  let closed = false;
  const waiting = new Map<
    number,
    { resolve: (r: IndicatorResult) => void; reject: (e: unknown) => void; off: () => void }
  >();
  const onMessage = (event: MessageEvent): void => {
    const response = event.data as WorkerResponse;
    const entry =
      response && typeof response.id === 'number' ? waiting.get(response.id) : undefined;
    if (!entry) return; // cancelled, or not ours
    waiting.delete(response.id);
    entry.off();
    if (response.kind === 'result')
      entry.resolve({
        length: response.length,
        times: response.times,
        values: response.values,
        barUp: response.barUp,
      });
    else entry.reject(new IndicatorError(`worker: ${response.message}`));
  };
  endpoint.addEventListener('message', onMessage);

  return {
    compute(type, bars, options = {}) {
      if (closed) return Promise.reject(new IndicatorError('the indicator worker is closed'));
      const signal = options.signal;
      if (signal?.aborted) return Promise.reject(abortError());
      const columns = toColumns(bars);
      let delta: { buy: Float64Array; sell: Float64Array } | null = null;
      const source = options.volumeDelta;
      if (source) {
        const n = columns.time.length;
        delta = {
          buy: new Float64Array(n).fill(Number.NaN),
          sell: new Float64Array(n).fill(Number.NaN),
        };
        for (let i = 0; i < n; i++) {
          let v: { buy: number; sell: number } | null = null;
          try {
            v = source.at(columns.time[i]!);
          } catch {
            v = null;
          }
          if (v) {
            delta.buy[i] = v.buy;
            delta.sell[i] = v.sell;
          }
        }
      }
      const id = nextId++;
      const request: ComputeRequest = {
        kind: 'compute',
        id,
        type,
        params: options.params,
        bars: columns,
        session: options.session ? options.session.toSpec() : null,
        delta,
      };
      return new Promise<IndicatorResult>((resolve, reject) => {
        const onAbort = (): void => {
          if (!waiting.delete(id)) return;
          reject(abortError());
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        waiting.set(id, {
          resolve,
          reject,
          off: () => signal?.removeEventListener('abort', onAbort),
        });
        const transfer: Transferable[] = FIELDS.map((f) => columns[f].buffer);
        if (delta) transfer.push(delta.buy.buffer, delta.sell.buffer);
        try {
          endpoint.postMessage(request, transfer);
        } catch (error) {
          waiting.delete(id);
          signal?.removeEventListener('abort', onAbort);
          reject(error);
        }
      });
    },
    get pending() {
      return waiting.size;
    },
    close() {
      if (closed) return;
      closed = true;
      endpoint.removeEventListener('message', onMessage);
      for (const [, entry] of waiting) {
        entry.off();
        entry.reject(new IndicatorError('the indicator worker was closed'));
      }
      waiting.clear();
      endpoint.terminate?.();
    },
  };
}

function abortError(): Error {
  const error = new Error('The indicator request was aborted');
  error.name = 'AbortError';
  return error;
}
