import { EventEmitter, safeText } from '@market-chart/core';
import type { SeriesApi, Unsubscribe } from '@market-chart/core';
import type { ChartUi } from './chart-ui.js';
import type { ChartUiFeature } from './extensions.js';

/** When an alert fires, relative to its price. */
export type AlertCondition = 'crossing' | 'crossing-up' | 'crossing-down' | 'above' | 'below';
export const ALERT_CONDITIONS: readonly AlertCondition[] = [
  'crossing',
  'crossing-up',
  'crossing-down',
  'above',
  'below',
];

export type AlertStatus = 'active' | 'paused' | 'triggered' | 'expired';
const STATUSES: readonly AlertStatus[] = ['active', 'paused', 'triggered', 'expired'];

/** An application's price alert, as the alerts manager shows it. Texts are shown as plain text. */
export interface ChartAlert {
  readonly id: string;
  readonly price: number;
  readonly condition: AlertCondition;
  readonly status: AlertStatus;
  readonly message?: string;
  readonly symbol?: string | null;
  readonly createdAt?: number | null;
  readonly triggeredAt?: number | null;
  readonly expiresAt?: number | null;
}

/** What the alerts manager may change. */
export type AlertPatch = Partial<
  Pick<ChartAlert, 'price' | 'condition' | 'status' | 'message' | 'expiresAt'>
>;

/**
 * The application's alerts (`ChartUiCapabilities.alerts`). `create` is enough for the "Create alert" actions;
 * `list` (and optionally `subscribe`, `update`, `remove`) lets the alerts manager show and edit them.
 */
export interface AlertsCapability {
  create(input: { price: number; time: number | null; series?: SeriesApi }): void | Promise<void>;
  /** Opens the application's own alerts view (used when the alerts manager is not installed). */
  open?(): void;
  list?(): readonly ChartAlert[];
  /** Calls `listener` whenever the alerts change. */
  subscribe?(listener: () => void): Unsubscribe;
  update?(id: string, patch: AlertPatch): void | Promise<void>;
  remove?(id: string): void | Promise<void>;
}

export type AlertFilter = 'all' | 'active' | 'triggered';

const MAX_ALERTS = 1000;
const MAX_TEXT = 200;

/** A valid alert from application data, or null (texts made plain, bounded). */
export function sanitizeAlert(input: unknown): ChartAlert | null {
  const a = input as Partial<ChartAlert> | null;
  if (!a || typeof a !== 'object') return null;
  if (typeof a.id !== 'string' || !a.id || a.id.length > 200) return null;
  if (typeof a.price !== 'number' || !Number.isFinite(a.price)) return null;
  const time = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const text = (v: unknown) => (typeof v === 'string' ? safeText(v).slice(0, MAX_TEXT) : undefined);
  return {
    id: a.id,
    price: a.price,
    condition: ALERT_CONDITIONS.includes(a.condition as AlertCondition)
      ? (a.condition as AlertCondition)
      : 'crossing',
    status: STATUSES.includes(a.status as AlertStatus) ? (a.status as AlertStatus) : 'active',
    ...(text(a.message) !== undefined ? { message: text(a.message)! } : {}),
    symbol: text(a.symbol ?? undefined) ?? null,
    createdAt: time(a.createdAt),
    triggeredAt: time(a.triggeredAt),
    expiresAt: time(a.expiresAt),
  };
}

const ORDER: Record<AlertStatus, number> = { active: 0, paused: 1, triggered: 2, expired: 3 };

export interface AlertsManagerEvents {
  change: Record<string, never>;
}

/**
 * The alerts manager (the `alertsManager()` feature): lists the application's alerts for the Alerts panel and
 * edits, pauses, resumes and removes them through the application's `alerts` capability. It never decides
 * when an alert fires; the application (or `createLocalAlerts`) does.
 */
export class AlertsManager {
  private readonly ui: ChartUi;
  private readonly emitter = new EventEmitter<AlertsManagerEvents>();
  private source: AlertsCapability | undefined;
  private offSource: Unsubscribe | null = null;
  private readonly offUi: Unsubscribe;

  constructor(ui: ChartUi) {
    this.ui = ui;
    this.watch();
    // The capability may be set or replaced later.
    this.offUi = ui.on('change', () => this.watch());
  }

  on<K extends keyof AlertsManagerEvents>(
    event: K,
    listener: (payload: AlertsManagerEvents[K]) => void,
  ): Unsubscribe {
    return this.emitter.on(event, listener);
  }

  /** Whether the application lists its alerts (otherwise the panel says so). */
  get available(): boolean {
    return typeof this.ui.capabilities.alerts?.list === 'function';
  }

  get canEdit(): boolean {
    return typeof this.ui.capabilities.alerts?.update === 'function';
  }

  get canRemove(): boolean {
    return typeof this.ui.capabilities.alerts?.remove === 'function';
  }

  /** Alerts, valid ones only, active first, then paused, then triggered (latest first), then expired. */
  list(filter: AlertFilter = 'all'): ChartAlert[] {
    let raw: readonly unknown[] = [];
    try {
      raw = this.ui.capabilities.alerts?.list?.() ?? [];
    } catch (error) {
      this.report(error);
    }
    const alerts = (Array.isArray(raw) ? raw : [])
      .slice(0, MAX_ALERTS)
      .map(sanitizeAlert)
      .filter((a): a is ChartAlert => a !== null);
    return alerts
      .filter((a) =>
        filter === 'all'
          ? true
          : filter === 'active'
            ? a.status === 'active' || a.status === 'paused'
            : a.status === 'triggered',
      )
      .sort(
        (a, b) =>
          ORDER[a.status] - ORDER[b.status] ||
          (b.triggeredAt ?? 0) - (a.triggeredAt ?? 0) ||
          a.price - b.price,
      );
  }

  counts(): Record<AlertFilter, number> {
    const all = this.list();
    return {
      all: all.length,
      active: all.filter((a) => a.status === 'active' || a.status === 'paused').length,
      triggered: all.filter((a) => a.status === 'triggered').length,
    };
  }

  /** Validates and applies a change; returns an error key (`alerts.invalidPrice`…) or null. */
  async update(id: string, patch: AlertPatch): Promise<string | null> {
    const source = this.ui.capabilities.alerts;
    if (!source?.update) return 'alerts.cannotEdit';
    if (
      patch.price !== undefined &&
      (typeof patch.price !== 'number' || !Number.isFinite(patch.price))
    )
      return 'alerts.invalidPrice';
    if (patch.condition !== undefined && !ALERT_CONDITIONS.includes(patch.condition))
      return 'alerts.invalidCondition';
    if (patch.status !== undefined && !STATUSES.includes(patch.status))
      return 'alerts.invalidStatus';
    const clean: AlertPatch = {
      ...patch,
      ...(patch.message !== undefined
        ? { message: safeText(String(patch.message)).slice(0, MAX_TEXT) }
        : {}),
    };
    try {
      await source.update(id, clean);
      return null;
    } catch (error) {
      this.report(error);
      return 'alerts.failed';
    }
  }

  pause(id: string): Promise<string | null> {
    return this.update(id, { status: 'paused' });
  }

  resume(id: string): Promise<string | null> {
    return this.update(id, { status: 'active' });
  }

  async remove(id: string): Promise<boolean> {
    const source = this.ui.capabilities.alerts;
    if (!source?.remove) return false;
    try {
      await source.remove(id);
      return true;
    } catch (error) {
      this.report(error);
      return false;
    }
  }

  destroy(): void {
    this.offUi();
    this.offSource?.();
    this.emitter.clear();
  }

  private watch(): void {
    const source = this.ui.capabilities.alerts;
    if (source === this.source) return;
    this.offSource?.();
    this.offSource = null;
    this.source = source;
    if (source?.subscribe) {
      try {
        this.offSource = source.subscribe(() => this.emitter.emit('change', {}));
      } catch (error) {
        this.report(error);
      }
    }
    this.emitter.emit('change', {});
  }

  private report(error: unknown): void {
    this.ui.notify(error instanceof Error ? error.message : String(error), 'error');
  }
}

/**
 * The alerts manager feature: an Alerts panel (sidebar "Alerts") listing the application's alerts with their
 * status, and editing, pausing, resuming and removing them. Install with
 * `createChartUi(chart, { features: [alertsManager()] })`.
 */
export function alertsManager(): ChartUiFeature {
  return {
    id: 'alertsManager',
    install(ui) {
      const manager = new AlertsManager(ui);
      const off = ui.provide({ alerts: manager });
      return () => {
        off();
        manager.destroy();
      };
    },
  };
}

export interface LocalAlertsOptions {
  /** The chart's symbol, stored with new alerts and compared when checking (default: none). */
  readonly symbol?: () => string | null;
  readonly now?: () => number;
  /** Called once for each alert that fires. */
  readonly onTrigger?: (alert: ChartAlert) => void;
  /** At most this many alerts (default 500). */
  readonly max?: number;
}

export interface LocalAlerts extends Required<Omit<AlertsCapability, 'open'>> {
  /**
   * Checks the alerts against a new price (call it with each price update). Returns the alerts that fired.
   * Crossing conditions need a previous price: the first check of a symbol only records it.
   */
  check(price: number, time?: number, symbol?: string | null): ChartAlert[];
  /** Replaces all alerts (e.g. restored from storage); invalid entries are dropped. */
  load(alerts: readonly unknown[]): void;
}

/**
 * In-memory alerts that check prices on this page: an `alerts` capability for applications without an
 * alerts backend (and for demos). Alerts fire once (then `triggered`), can expire, and are never trades.
 */
export function createLocalAlerts(options: LocalAlertsOptions = {}): LocalAlerts {
  const now = options.now ?? (() => Date.now());
  const max = options.max ?? 500;
  let alerts: ChartAlert[] = [];
  let counter = 0;
  const listeners = new Set<() => void>();
  const previous = new Map<string, number>();
  const changed = (): void => {
    for (const listener of [...listeners]) listener();
  };
  const fires = (a: ChartAlert, before: number | undefined, price: number): boolean => {
    switch (a.condition) {
      case 'above':
        return price > a.price;
      case 'below':
        return price < a.price;
      case 'crossing-up':
        return before !== undefined && before < a.price && price >= a.price;
      case 'crossing-down':
        return before !== undefined && before > a.price && price <= a.price;
      default:
        return (
          before !== undefined &&
          ((before < a.price && price >= a.price) || (before > a.price && price <= a.price))
        );
    }
  };
  return {
    create(input) {
      if (!Number.isFinite(input.price)) return;
      if (alerts.length >= max) throw new Error(`at most ${max} alerts`);
      alerts = [
        ...alerts,
        {
          id: `alert-${++counter}`,
          price: input.price,
          condition: 'crossing',
          status: 'active',
          symbol: options.symbol?.() ?? null,
          createdAt: now(),
          triggeredAt: null,
          expiresAt: null,
        },
      ];
      changed();
    },
    list: () => alerts,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    update(id, patch) {
      const index = alerts.findIndex((a) => a.id === id);
      if (index < 0) throw new Error(`alert "${id}" not found`);
      const next = sanitizeAlert({
        ...alerts[index],
        ...patch,
        // Re-arming a fired alert clears its trigger time.
        ...(patch.status === 'active' ? { triggeredAt: null } : {}),
      });
      if (!next) throw new Error('invalid alert');
      alerts = alerts.map((a, i) => (i === index ? next : a));
      changed();
    },
    remove(id) {
      const before = alerts.length;
      alerts = alerts.filter((a) => a.id !== id);
      if (alerts.length !== before) changed();
    },
    check(price, time = now(), symbol = options.symbol?.() ?? null) {
      if (!Number.isFinite(price)) return [];
      const key = symbol ?? '';
      const before = previous.get(key);
      previous.set(key, price);
      const fired: ChartAlert[] = [];
      let dirty = false;
      alerts = alerts.map((a) => {
        if (a.status !== 'active') return a;
        if (a.symbol && symbol && a.symbol !== symbol) return a;
        if (a.expiresAt !== null && a.expiresAt !== undefined && time >= a.expiresAt) {
          dirty = true;
          return { ...a, status: 'expired' as const };
        }
        if (!fires(a, before, price)) return a;
        dirty = true;
        const next = { ...a, status: 'triggered' as const, triggeredAt: time };
        fired.push(next);
        return next;
      });
      if (dirty) changed();
      for (const alert of fired) options.onTrigger?.(alert);
      return fired;
    },
    load(list) {
      alerts = list
        .slice(0, max)
        .map(sanitizeAlert)
        .filter((a): a is ChartAlert => a !== null);
      changed();
    },
  };
}
