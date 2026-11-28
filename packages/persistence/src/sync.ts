import { EventEmitter } from '@market-chart/core';
import type { Unsubscribe } from '@market-chart/core';
import { createMemoryStorage } from './adapters.js';
import type { PersistenceTimers } from './chart-persistence.js';
import type { ChartLayoutMetadata, StorageAdapter, Versioned } from './types.js';
import { PersistenceError, StorageConflictError } from './types.js';

/** What the synced storage remembers per id (in `meta` storage). */
export interface SyncMeta extends Versioned {
  /** Revision of the server copy at the last sync (0: never synced). */
  readonly remoteRevision: number;
  /** The state both sides agreed on at the last sync: the base of three-way merges. */
  readonly base: unknown;
  /** A change waiting to reach the server. */
  readonly pending: 'save' | 'delete' | null;
}

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface SyncedStorageEvents<T> {
  status: { readonly status: SyncStatus };
  /**
   * The local copy changed because of the server (another device's change, or a merge). Reload what shows
   * it, e.g. `persistence.load()` or `preferences.reload()`.
   */
  change: { readonly id: string; readonly state: T | null; readonly merged: boolean };
  error: { readonly id: string; readonly error: unknown };
}

export interface MergeInput<T> {
  /** The state at the last sync, or null when unknown (first sync on this device, or no `meta` storage). */
  readonly base: T | null;
  readonly local: T;
  readonly remote: T;
}

export interface SyncedStorageOptions<T extends Versioned> {
  /** Fast storage on this device (localStorage, IndexedDB…): reads and writes go here first. */
  readonly local: StorageAdapter<T>;
  /** The server (e.g. `createRestStorage`). */
  readonly remote: StorageAdapter<T>;
  /**
   * Where the sync state is kept (last synced base, server revision, pending changes). Use a persistent one
   * (e.g. `createLocalStorage({ prefix: 'app:sync:', validate: validateSyncMeta })`) so a reload still merges
   * three-way and still sends changes made offline. Default: memory.
   */
  readonly meta?: StorageAdapter<SyncMeta>;
  /** Combines concurrent changes (default: `mergeStates`, the newer change wins where both changed a value). */
  readonly merge?: (input: MergeInput<T>) => T;
  /** Retry delays while the server is unreachable (default 2 s doubling up to 60 s). */
  readonly retry?: { readonly initialMs?: number; readonly maxMs?: number };
  readonly timers?: PersistenceTimers;
  readonly now?: () => number;
}

export interface SyncedStorage<T extends Versioned> extends StorageAdapter<T> {
  /** Sends pending changes and fetches server changes, for one id or every known one. */
  sync(id?: string): Promise<void>;
  /** Fetches the server copy of `id` and merges it when it changed. */
  pull(id: string): Promise<void>;
  /** Ids with changes not yet on the server. */
  pending(): Promise<string[]>;
  readonly status: SyncStatus;
  on<K extends keyof SyncedStorageEvents<T>>(
    event: K,
    listener: (payload: SyncedStorageEvents<T>[K]) => void,
  ): Unsubscribe;
  /** Stops retries and listeners. */
  destroy(): void;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Value equality for JSON data. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) if (!same(a[k], b[k])) return false;
    return true;
  }
  return false;
}

function mergeValue(base: unknown, local: unknown, remote: unknown, preferLocal: boolean): unknown {
  if (same(local, remote)) return local;
  if (base !== undefined && same(local, base)) return remote;
  if (base !== undefined && same(remote, base)) return local;
  if (isPlainObject(local) && isPlainObject(remote)) {
    const out: Record<string, unknown> = {};
    const from = isPlainObject(base) ? base : {};
    for (const key of new Set([...Object.keys(local), ...Object.keys(remote)])) {
      const value = mergeValue(from[key], local[key], remote[key], preferLocal);
      if (value !== undefined) out[key] = value;
    }
    return out;
  }
  return preferLocal ? local : remote;
}

/** The content of a state, without its revision and save time. */
function content(state: unknown): unknown {
  if (!isPlainObject(state)) return state;
  const { revision: _r, savedAt: _s, ...rest } = state;
  return rest;
}

/**
 * Three-way merge of JSON states: values changed on one side only are taken from that side (so different
 * settings changed on two devices both survive), objects are merged key by key, and where both sides changed
 * the same value the newer save wins (`prefer` can force a side). Arrays are values, not merged item by item.
 */
export function mergeStates<T extends Versioned>(
  input: MergeInput<T>,
  prefer: 'newest' | 'local' | 'remote' = 'newest',
): T {
  const preferLocal =
    prefer === 'local' || (prefer === 'newest' && input.local.savedAt >= input.remote.savedAt);
  const merged = mergeValue(
    input.base === null ? undefined : content(input.base),
    content(input.local),
    content(input.remote),
    preferLocal,
  ) as Record<string, unknown>;
  return {
    ...merged,
    revision: Math.max(input.local.revision, input.remote.revision),
    savedAt: Math.max(input.local.savedAt, input.remote.savedAt),
  } as unknown as T;
}

/** Validator for persistent `meta` storage of the synced storage. */
export function validateSyncMeta(raw: unknown): SyncMeta {
  if (!isPlainObject(raw)) throw new PersistenceError('invalid sync state');
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
  return {
    revision: num(raw['revision']),
    savedAt: num(raw['savedAt']),
    remoteRevision: num(raw['remoteRevision']),
    base: raw['base'] ?? null,
    pending: raw['pending'] === 'save' || raw['pending'] === 'delete' ? raw['pending'] : null,
  };
}

const defaultTimers: PersistenceTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * Storage that keeps a local copy and a server copy in step, for using one layout or preference set on several
 * devices. It is an ordinary `StorageAdapter` (give it to `ChartPersistence` or `UiPreferencesStore`):
 *
 * - saves go to `local` at once (and work offline), then to `remote` in the background, retried with
 *   backoff while the server is unreachable;
 * - loading an id this device does not have yet fetches it from the server; `list()` shows both;
 * - `sync()` / `pull(id)` fetch server changes (call them on focus, on an interval or when back online);
 * - when both sides changed, the states are merged three-way against the last synced state (`merge`), the
 *   result is saved on both sides, and `change` tells the application to reload what it shows.
 */
export function createSyncedStorage<T extends Versioned>(
  options: SyncedStorageOptions<T>,
): SyncedStorage<T> {
  const { local, remote } = options;
  const meta = options.meta ?? createMemoryStorage<SyncMeta>({ validate: validateSyncMeta });
  const merge = options.merge ?? ((input: MergeInput<T>) => mergeStates(input));
  const timers = options.timers ?? defaultTimers;
  const now = options.now ?? (() => Date.now());
  const initialDelay = options.retry?.initialMs ?? 2_000;
  const maxDelay = options.retry?.maxMs ?? 60_000;
  const emitter = new EventEmitter<SyncedStorageEvents<T>>();
  /** One operation at a time per id, in order. */
  const queues = new Map<string, Promise<void>>();
  const known = new Set<string>();
  let status: SyncStatus = 'idle';
  let retryTimer: unknown = null;
  let delay = initialDelay;
  let destroyed = false;

  const setStatus = (next: SyncStatus): void => {
    if (next === status) return;
    status = next;
    emitter.emit('status', { status: next });
  };

  const queue = (id: string, task: () => Promise<void>): Promise<void> => {
    const previous = queues.get(id) ?? Promise.resolve();
    const next = previous.then(task, task);
    queues.set(
      id,
      next.catch(() => undefined),
    );
    return next;
  };

  const readMeta = async (id: string): Promise<SyncMeta> =>
    (await meta.load(id)) ?? {
      revision: 0,
      savedAt: 0,
      remoteRevision: 0,
      base: null,
      pending: null,
    };

  const writeMeta = async (id: string, patch: Partial<Omit<SyncMeta, 'revision' | 'savedAt'>>) => {
    const current = await readMeta(id);
    await meta.save(id, { ...current, ...patch, revision: current.revision + 1, savedAt: now() });
  };

  /** Saves `state` locally as the next local revision (retrying when the app saved meanwhile). */
  const saveLocal = async (id: string, state: T): Promise<T> => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await local.load(id);
      const next = { ...state, revision: (current?.revision ?? 0) + 1, savedAt: now() } as T;
      try {
        await local.save(id, next);
        return next;
      } catch (error) {
        if (!(error instanceof StorageConflictError)) throw error;
      }
    }
    throw new PersistenceError(`could not save "${id}" locally (changed repeatedly)`);
  };

  const scheduleRetry = (): void => {
    if (destroyed || retryTimer !== null) return;
    retryTimer = timers.setTimeout(() => {
      retryTimer = null;
      void flushAll();
    }, delay);
    delay = Math.min(maxDelay, delay * 2);
  };

  const unreachable = (id: string, error: unknown): void => {
    setStatus('offline');
    emitter.emit('error', { id, error });
    scheduleRetry();
  };

  /** Merges server and local changes, saves the result on both sides and reports it. */
  const reconcile = async (
    id: string,
    localState: T,
    remoteState: T,
    m: SyncMeta,
  ): Promise<void> => {
    const merged = merge({
      base: (m.base as T | null) ?? null,
      local: localState,
      remote: remoteState,
    });
    const savedLocal = await saveLocal(id, merged);
    const toRemote = { ...savedLocal, revision: remoteState.revision + 1 } as T;
    await remote.save(id, toRemote);
    await writeMeta(id, {
      remoteRevision: toRemote.revision,
      base: content(savedLocal),
      pending: null,
    });
    emitter.emit('change', { id, state: savedLocal, merged: true });
  };

  /** Sends the local change of `id` to the server. */
  const push = async (id: string): Promise<void> => {
    const m = await readMeta(id);
    if (m.pending === 'delete') {
      try {
        await remote.delete(id);
      } catch (error) {
        unreachable(id, error);
        return;
      }
      await meta.delete(id);
      return;
    }
    const localState = await local.load(id);
    if (!localState) return;
    const toRemote = { ...localState, revision: m.remoteRevision + 1 } as T;
    try {
      await remote.save(id, toRemote);
      await writeMeta(id, {
        remoteRevision: toRemote.revision,
        base: content(localState),
        pending: null,
      });
    } catch (error) {
      if (!(error instanceof StorageConflictError)) {
        unreachable(id, error);
        return;
      }
      // Another device saved first: merge with its version.
      let remoteState = (error.remote as T | null) ?? null;
      try {
        remoteState ??= await remote.load(id);
        if (!remoteState) {
          await writeMeta(id, { remoteRevision: 0 });
          return push(id);
        }
        await reconcile(id, localState, remoteState, m);
      } catch (inner) {
        if (inner instanceof StorageConflictError) scheduleRetry();
        else unreachable(id, inner);
      }
    }
  };

  /** Fetches the server copy of `id` and applies or merges it. */
  const pullOne = async (id: string): Promise<void> => {
    let remoteState: T | null;
    try {
      remoteState = await remote.load(id);
    } catch (error) {
      unreachable(id, error);
      return;
    }
    const m = await readMeta(id);
    // Deleted here and not yet on the server: send the deletion instead of fetching it back.
    if (m.pending === 'delete') return push(id);
    if (!remoteState) return;
    if (remoteState.revision === m.remoteRevision && m.pending === null) return;
    const localState = await local.load(id);
    const unchangedHere =
      !localState || (m.pending === null && m.base !== null && same(content(localState), m.base));
    try {
      if (unchangedHere) {
        const saved = await saveLocal(id, remoteState);
        await writeMeta(id, {
          remoteRevision: remoteState.revision,
          base: content(remoteState),
          pending: null,
        });
        emitter.emit('change', { id, state: saved, merged: false });
      } else if (remoteState.revision !== m.remoteRevision) {
        await reconcile(id, localState, remoteState, m);
      } else {
        await push(id);
      }
    } catch (error) {
      if (error instanceof StorageConflictError) scheduleRetry();
      else unreachable(id, error);
    }
  };

  const run = async (work: () => Promise<void>): Promise<void> => {
    setStatus('syncing');
    try {
      await work();
      if (status === 'syncing') {
        setStatus('synced');
        delay = initialDelay;
      }
    } catch (error) {
      setStatus('error');
      throw error;
    }
  };

  const pendingIds = async (): Promise<string[]> => {
    const ids = new Set([...known, ...(await meta.list()).map((m) => m.id)]);
    const out: string[] = [];
    for (const id of ids) if ((await readMeta(id)).pending) out.push(id);
    return out;
  };

  const flushAll = async (): Promise<void> => {
    if (destroyed) return;
    const ids = await pendingIds();
    await run(async () => {
      for (const id of ids) await queue(id, () => push(id));
    });
  };

  return {
    async save(id, state) {
      await local.save(id, state);
      known.add(id);
      await writeMeta(id, { pending: 'save' });
      // In the background: the caller's save is done once it is on this device.
      void queue(id, () => run(() => push(id))).catch(() => undefined);
    },
    async load(id) {
      known.add(id);
      const here = await local.load(id);
      if (here) return here;
      // A layout from another device: fetch it once.
      let there: T | null = null;
      try {
        there = await remote.load(id);
      } catch (error) {
        unreachable(id, error);
        return null;
      }
      if (!there) return null;
      const saved = await saveLocal(id, there);
      await writeMeta(id, { remoteRevision: there.revision, base: content(there), pending: null });
      return saved;
    },
    async delete(id) {
      await local.delete(id);
      await writeMeta(id, { pending: 'delete', base: null });
      void queue(id, () => run(() => push(id))).catch(() => undefined);
    },
    async list(): Promise<ChartLayoutMetadata[]> {
      const mine = await local.list();
      let theirs: ChartLayoutMetadata[] = [];
      try {
        theirs = await remote.list();
      } catch {
        theirs = [];
      }
      const deleted = new Set(
        (
          await Promise.all(
            theirs.map(async (t) => ((await meta.load(t.id))?.pending === 'delete' ? t.id : null)),
          )
        ).filter((x): x is string => x !== null),
      );
      const byId = new Map(mine.map((m) => [m.id, m]));
      for (const t of theirs) if (!byId.has(t.id) && !deleted.has(t.id)) byId.set(t.id, t);
      return [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt);
    },
    sync: (id) =>
      run(async () => {
        const ids = id ? [id] : [...new Set([...known, ...(await pendingIds())])];
        for (const one of ids)
          await queue(one, async () => {
            const m = await readMeta(one);
            if (m.pending) await push(one);
            await pullOne(one);
          });
      }),
    pull: (id) => run(() => queue(id, () => pullOne(id))),
    pending: pendingIds,
    get status() {
      return status;
    },
    on: (event, listener) => emitter.on(event, listener),
    destroy() {
      destroyed = true;
      if (retryTimer !== null) timers.clearTimeout(retryTimer);
      retryTimer = null;
      emitter.clear();
    },
  };
}
