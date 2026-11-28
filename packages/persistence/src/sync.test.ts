import { describe, expect, it, vi } from 'vitest';
import { createMemoryStorage } from './adapters.js';
import { createSyncedStorage, mergeStates } from './sync.js';
import type { StorageAdapter, Versioned } from './types.js';

interface Prefs extends Versioned {
  readonly settings: Record<string, unknown>;
}

const validate = (raw: unknown) => raw as Prefs;
const prefs = (settings: Record<string, unknown>, revision = 1, savedAt = 0): Prefs => ({
  revision,
  savedAt,
  settings,
});

/** A server that can go offline. */
function server() {
  const store = createMemoryStorage<Prefs>({ validate });
  let online = true;
  const guard =
    <A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
    (...args: A): Promise<R> =>
      online ? fn(...args) : Promise.reject(new TypeError('Failed to fetch'));
  const remote: StorageAdapter<Prefs> = {
    save: guard(store.save),
    load: guard(store.load),
    delete: guard(store.delete),
    list: guard(store.list),
  };
  return {
    remote,
    store,
    setOnline: (value: boolean) => {
      online = value;
    },
  };
}

/** A device: its own local storage and clock, the shared server. */
function device(remote: StorageAdapter<Prefs>, clock: { t: number }, timers?: { fire(): void }) {
  let scheduled: (() => void) | null = null;
  const storage = createSyncedStorage<Prefs>({
    local: createMemoryStorage<Prefs>({ validate }),
    remote,
    now: () => clock.t,
    timers: {
      setTimeout: (fn) => {
        scheduled = fn;
        return 1;
      },
      clearTimeout: () => {
        scheduled = null;
      },
    },
  });
  if (timers) timers.fire = () => scheduled?.();
  return storage;
}

describe('createSyncedStorage', () => {
  it('saves locally, sends to the server, and gives other devices the layout', async () => {
    const { remote, store } = server();
    const clock = { t: 1000 };
    const a = device(remote, clock);
    const b = device(remote, clock);
    await a.save('prefs', prefs({ theme: 'dark' }));
    await a.sync('prefs');
    expect((await store.load('prefs'))?.settings).toEqual({ theme: 'dark' });
    expect(a.status).toBe('synced');
    // A new device fetches it on first load, and lists it.
    expect((await b.list()).map((m) => m.id)).toEqual(['prefs']);
    expect((await b.load('prefs'))?.settings).toEqual({ theme: 'dark' });
  });

  it('merges different changes from two devices and tells both to reload', async () => {
    const { remote } = server();
    const clock = { t: 1000 };
    const a = device(remote, clock);
    const b = device(remote, clock);
    await a.save('prefs', prefs({ theme: 'dark', locale: 'en', digits: false }));
    await a.sync('prefs');
    const fromServer = (await b.load('prefs'))!;
    // A changes the theme, B (at the same time) the language.
    clock.t = 2000;
    const here = (await a.load('prefs'))!;
    await a.save('prefs', {
      ...here,
      revision: here.revision + 1,
      settings: { ...here.settings, theme: 'light' },
    });
    await a.sync('prefs');
    clock.t = 2001;
    const changes = vi.fn();
    b.on('change', changes);
    await b.save('prefs', {
      ...fromServer,
      revision: fromServer.revision + 1,
      settings: { ...fromServer.settings, locale: 'fa' },
    });
    await b.sync('prefs');
    // B merged both changes and saved them on both sides.
    expect((await b.load('prefs'))?.settings).toEqual({
      theme: 'light',
      locale: 'fa',
      digits: false,
    });
    expect(changes).toHaveBeenCalledWith(expect.objectContaining({ id: 'prefs', merged: true }));
    // A gets the merged state when it pulls.
    const aChanges = vi.fn();
    a.on('change', aChanges);
    await a.pull('prefs');
    expect((await a.load('prefs'))?.settings).toEqual({
      theme: 'light',
      locale: 'fa',
      digits: false,
    });
    expect(aChanges).toHaveBeenCalledWith(expect.objectContaining({ merged: false }));
  });

  it('keeps changes made offline and sends them when the server is back', async () => {
    const { remote, store, setOnline } = server();
    const clock = { t: 1000 };
    const retry = { fire: () => undefined };
    const a = device(remote, clock, retry);
    const statuses: string[] = [];
    a.on('status', ({ status }) => statuses.push(status));
    setOnline(false);
    await a.save('prefs', prefs({ theme: 'dark' }));
    await a.sync('prefs');
    expect(a.status).toBe('offline');
    expect(await a.pending()).toEqual(['prefs']);
    // Still readable on this device while offline.
    expect((await a.load('prefs'))?.settings).toEqual({ theme: 'dark' });
    setOnline(true);
    retry.fire();
    await vi.waitFor(async () => expect(await a.pending()).toEqual([]));
    expect((await store.load('prefs'))?.settings).toEqual({ theme: 'dark' });
    expect(statuses).toContain('offline');
    expect(a.status).toBe('synced');
  });

  it('deletes on the server too, without fetching the layout back', async () => {
    const { remote, store, setOnline } = server();
    const clock = { t: 1000 };
    const a = device(remote, clock);
    await a.save('old', prefs({ x: 1 }));
    await a.sync('old');
    setOnline(false);
    await a.delete('old');
    await a.sync('old');
    setOnline(true);
    // A pull while the deletion is pending sends it instead of restoring the layout.
    await a.pull('old');
    expect(await store.load('old')).toBeNull();
    expect(await a.load('old')).toBeNull();
    expect(await a.list()).toEqual([]);
  });
});

describe('mergeStates', () => {
  const base = prefs({ a: 1, b: 1, nested: { x: 1, y: 1 }, list: [1, 2], gone: true });
  it('takes each side’s own changes, merges objects, keeps arrays whole and drops removed keys', () => {
    const local = prefs({ a: 2, b: 1, nested: { x: 2, y: 1 }, list: [1, 2, 3] }, 2, 10);
    const remote = prefs({ a: 1, b: 3, nested: { x: 1, y: 3 }, list: [1, 2], gone: true }, 3, 5);
    expect(mergeStates({ base, local, remote }).settings).toEqual({
      a: 2,
      b: 3,
      nested: { x: 2, y: 3 },
      list: [1, 2, 3],
    });
  });

  it('picks the newer save where both changed the same value, or the side asked for', () => {
    const local = prefs({ a: 'local' }, 2, 10);
    const remote = prefs({ a: 'remote' }, 3, 20);
    expect(mergeStates({ base: prefs({ a: 'old' }), local, remote }).settings).toEqual({
      a: 'remote',
    });
    expect(mergeStates({ base: prefs({ a: 'old' }), local, remote }, 'local').settings).toEqual({
      a: 'local',
    });
    // Without a base (first sync on a device), differing values follow the same rule.
    expect(mergeStates({ base: null, local, remote }).settings).toEqual({ a: 'remote' });
  });
});
