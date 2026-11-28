import { describe, expect, it, vi } from 'vitest';
import { createLocalAlerts, sanitizeAlert } from './alerts.js';

const NOW = 1_700_000_000_000;

describe('createLocalAlerts', () => {
  const make = (onTrigger = vi.fn()) => {
    const alerts = createLocalAlerts({ now: () => NOW, onTrigger, symbol: () => 'AAA' });
    return { alerts, onTrigger };
  };

  it('fires crossing alerts once, in either direction, after a first price', () => {
    const { alerts, onTrigger } = make();
    alerts.create({ price: 100, time: null });
    const [a] = alerts.list();
    expect(a).toMatchObject({ condition: 'crossing', status: 'active', symbol: 'AAA' });
    // The first check only records the price: crossing needs a previous one.
    expect(alerts.check(99)).toEqual([]);
    expect(alerts.check(99.5)).toEqual([]);
    const fired = alerts.check(100.2, NOW + 5);
    expect(fired).toHaveLength(1);
    expect(alerts.list()[0]).toMatchObject({ status: 'triggered', triggeredAt: NOW + 5 });
    expect(onTrigger).toHaveBeenCalledOnce();
    // Once: going back through the level does not fire again.
    expect(alerts.check(99)).toEqual([]);
    expect(onTrigger).toHaveBeenCalledOnce();
  });

  it('supports crossing up/down and above/below, ignores other symbols, and expires', () => {
    const { alerts } = make();
    for (let i = 0; i < 5; i++) alerts.create({ price: 100, time: null });
    const ids = alerts.list().map((a) => a.id);
    alerts.update(ids[0]!, { condition: 'crossing-up' });
    alerts.update(ids[1]!, { condition: 'crossing-down' });
    alerts.update(ids[2]!, { condition: 'above' });
    alerts.update(ids[3]!, { condition: 'below', price: 95, expiresAt: NOW + 10 });
    alerts.update(ids[4]!, { condition: 'above', message: 'other symbol' });
    alerts.load(alerts.list().map((a, i) => (i === 4 ? { ...a, symbol: 'BBB' } : a)));
    const status = () => alerts.list().map((a) => a.status);
    alerts.check(101, NOW); // above fires at once (no previous price needed)
    expect(status()).toEqual(['active', 'active', 'triggered', 'active', 'active']);
    alerts.check(99, NOW + 1); // crossing down
    expect(status()).toEqual(['active', 'triggered', 'triggered', 'active', 'active']);
    alerts.check(94, NOW + 20); // below 95, but the alert expired at NOW + 10
    expect(status()).toEqual(['active', 'triggered', 'triggered', 'expired', 'active']);
    alerts.check(100.5, NOW + 21); // crossing up
    expect(status()).toEqual(['triggered', 'triggered', 'triggered', 'expired', 'active']);
  });

  it('re-arms, pauses and removes, notifying subscribers', () => {
    const { alerts } = make();
    const changed = vi.fn();
    const off = alerts.subscribe(changed);
    alerts.create({ price: 50, time: null });
    const id = alerts.list()[0]!.id;
    alerts.update(id, { status: 'paused' });
    alerts.check(40);
    alerts.check(60);
    expect(alerts.list()[0]!.status).toBe('paused');
    alerts.update(id, { status: 'triggered' });
    alerts.update(id, { status: 'active' });
    expect(alerts.list()[0]!.triggeredAt).toBeNull();
    alerts.remove(id);
    expect(alerts.list()).toEqual([]);
    expect(changed).toHaveBeenCalledTimes(5);
    off();
    alerts.create({ price: 1, time: null });
    expect(changed).toHaveBeenCalledTimes(5);
    expect(() => alerts.update('missing', { price: 1 })).toThrow(/not found/);
  });
});

describe('sanitizeAlert', () => {
  it('keeps valid alerts, defaults unknown values and makes texts plain', () => {
    expect(sanitizeAlert({ id: 'a', price: Number.NaN })).toBeNull();
    expect(sanitizeAlert({ id: '', price: 1 })).toBeNull();
    expect(sanitizeAlert(null)).toBeNull();
    const a = sanitizeAlert({
      id: 'a',
      price: 1,
      condition: 'sideways',
      status: 'unknown',
      message: `Report\u202efdp.exe${'x'.repeat(500)}`,
      triggeredAt: 'yesterday',
    })!;
    expect(a.condition).toBe('crossing');
    expect(a.status).toBe('active');
    expect(a.triggeredAt).toBeNull();
    expect(a.message!.includes('\u202e')).toBe(false);
    expect(a.message!.length).toBeLessThanOrEqual(200);
  });
});
