import { MessageChannel } from 'node:worker_threads';
import { afterEach, describe, expect, it } from 'vitest';
import { createTradingSession } from '@market-chart/core';
import { generateBars } from '@market-chart/testing';
import { createDefaultRegistry } from './builtins.js';
import * as defs from './definitions/index.js';
import { computeIndicator } from './runner.js';
import type { Bar, IndicatorDefinition } from './types.js';
import { calc, defineIndicator } from './types.js';
import { createIndicatorWorker, serveIndicators } from './worker.js';
import type { WorkerEndpoint } from './worker.js';

const bars: Bar[] = generateBars({ count: 3000, interval: 60_000, seed: 5, startPrice: 100 }).map(
  (b) => ({ ...b, volume: b.volume ?? 1 }),
);

const closers: (() => void)[] = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

/** A worker stand-in: both ends of a MessageChannel in this thread. */
function connect(registry = createDefaultRegistry()) {
  const { port1, port2 } = new MessageChannel();
  const page = port1 as unknown as WorkerEndpoint & { start(): void; close(): void };
  const worker = port2 as unknown as WorkerEndpoint & { start(): void; close(): void };
  const stop = serveIndicators(worker, { registry });
  const client = createIndicatorWorker(page);
  page.start();
  worker.start();
  closers.push(() => {
    client.close();
    stop();
    page.close();
    worker.close();
  });
  return { client, page };
}

const same = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  expect(Array.from(a).map((v) => (Number.isNaN(v) ? 'NaN' : v))).toEqual(
    Array.from(b).map((v) => (Number.isNaN(v) ? 'NaN' : v)),
  );

describe('indicator worker', () => {
  it('computes the same result as computeIndicator, from bar objects or columns', async () => {
    const { client } = connect();
    const params = { length: 14 };
    const local = computeIndicator(defs.rsi as unknown as IndicatorDefinition, bars, params);
    const remote = await client.compute('rsi', bars, { params });
    expect(remote.length).toBe(local.length);
    same(remote.times, local.times);
    same(remote.values[0]!, local.values[0]!);
    const columns = {
      time: Float64Array.from(bars, (b) => b.time),
      open: Float64Array.from(bars, (b) => b.open),
      high: Float64Array.from(bars, (b) => b.high),
      low: Float64Array.from(bars, (b) => b.low),
      close: Float64Array.from(bars, (b) => b.close),
      volume: Float64Array.from(bars, (b) => b.volume),
    };
    const fromColumns = await client.compute('rsi', columns, { params });
    same(fromColumns.values[0]!, local.values[0]!);
    // The caller's columns are copied, not transferred away.
    expect(columns.close.length).toBe(bars.length);
  });

  it('sends the session and per-bar trade data', async () => {
    const { client } = connect();
    const session = createTradingSession({
      hours: '0930-1600:12345',
      timeZone: 'America/New_York',
      holidays: ['2024-07-04'],
    });
    const vwap = defs.vwap as unknown as IndicatorDefinition;
    const local = computeIndicator(vwap, bars, { anchor: 'day' }, { session });
    const remote = await client.compute('vwap', bars, { params: { anchor: 'day' }, session });
    same(remote.values[0]!, local.values[0]!);
    const sums = new Map(bars.slice(-50).map((b, i) => [b.time, { buy: 10 + i, sell: 5 }]));
    const volumeDelta = { at: (time: number) => sums.get(time) ?? null };
    const cvd = defs.cvd as unknown as IndicatorDefinition;
    const exact = computeIndicator(
      cvd,
      bars,
      { method: 'trades', anchor: 'none' },
      {
        session: null,
        volumeDelta,
      },
    );
    const viaWorker = await client.compute('cvd', bars, {
      params: { method: 'trades', anchor: 'none' },
      volumeDelta,
    });
    same(viaWorker.values[0]!, exact.values[0]!);
  });

  it('answers bad requests with errors, keeps serving, and computes custom indicators', async () => {
    const registry = createDefaultRegistry();
    registry.register(
      defineIndicator({
        type: 'double-close',
        name: 'Double close',
        shortName: 'DC',
        category: 'trend',
        placement: 'overlay',
        inputs: {},
        outputs: [{ id: 'v', name: 'V', kind: 'line', color: '#000' }],
        create: () => calc({}, (_s, bar) => [bar.close * 2]),
      }) as unknown as IndicatorDefinition,
    );
    const { client, page } = connect(registry);
    await expect(client.compute('no-such', bars)).rejects.toThrow(/unknown indicator type/);
    await expect(client.compute('rsi', bars, { params: { length: 'x' } })).rejects.toThrow(
      /worker/,
    );
    // A hostile or malformed message to the worker gets an error answer, not a crash.
    const answers: unknown[] = [];
    page.addEventListener('message', (e) => answers.push(e.data));
    page.postMessage({ kind: 'compute', id: 999, type: 'rsi', bars: { time: [1, 2] } });
    const custom = await client.compute('double-close', bars.slice(0, 3));
    expect(Array.from(custom.values[0]!)).toEqual(bars.slice(0, 3).map((b) => b.close * 2));
    expect(answers).toContainEqual(expect.objectContaining({ kind: 'error', id: 999 }));
  });

  it('cancels with an AbortSignal and rejects pending requests on close', async () => {
    const { client } = connect();
    const controller = new AbortController();
    const cancelled = client.compute('sma', bars, { signal: controller.signal });
    controller.abort();
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
    const pending = client.compute('sma', bars);
    expect(client.pending).toBe(1);
    client.close();
    await expect(pending).rejects.toThrow(/closed/);
    await expect(client.compute('sma', bars)).rejects.toThrow(/closed/);
  });
});
