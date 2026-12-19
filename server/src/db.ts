import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { addCycle, type AssetStatusInfo, assetStatus, normalizeRemindDays } from './dates.js';
import type { AppCreateInput, AppUpdateInput, AssetCreateInput, AssetUpdateInput, SettingsUpdateInput } from './schemas.js';

export interface AssetRecord {
  id: string;
  name: string;
  category: string;
  icon: string;
  provider: string;
  amount: number;
  currency: string;
  cycle: string;
  nextDate: string;
  autoRenew: boolean;
  url: string;
  remindDays: number[];
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface AssetView extends AssetRecord {
  status: AssetStatusInfo;
}

export interface AppRecord {
  id: string;
  name: string;
  url: string;
  desc: string;
  group: string;
  order: number;
  icon: string;
  tone: string;
  createdAt: string;
  updatedAt: string;
}

export interface AppView extends AppRecord {
  status: 'online' | 'offline';
}

export interface Settings {
  defaultRemindDays: number[];
  notifyEnabled: boolean;
  serverMonitorEnabled: boolean;
  aiUsageEnabled: boolean;
}

export interface DailyUsageRow {
  date: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number;
  calls: number;
  errors: number;
  cost: number;
  updatedAt: string;
}

export const DEFAULT_SETTINGS: Settings = {
  defaultRemindDays: [7],
  notifyEnabled: true,
  serverMonitorEnabled: true,
  aiUsageEnabled: true,
};

const KV_SETTINGS = 'settings';
const KV_READ_NOTIFS = 'read_notifs';
const KV_ASSET_ORDER = 'asset_order';
const KV_SERVER_ORDER = 'server_order';
const KV_EMAIL_SENT = 'email_sent';
const KV_EMAIL_SENT_DATE = 'email_sent_date';

type Row = Record<string, unknown>;

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : value === null || value === undefined ? fallback : String(value);
}

function num(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function makeId(prefix: string): string {
  return `${prefix}-${randomBytes(6).toString('hex')}`;
}

function uniqStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string' || !item || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

export class Store {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS assets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        icon TEXT NOT NULL,
        provider TEXT NOT NULL DEFAULT '',
        amount REAL NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'CNY',
        cycle TEXT NOT NULL DEFAULT 'monthly',
        next_date TEXT NOT NULL,
        auto_renew INTEGER NOT NULL DEFAULT 0,
        url TEXT NOT NULL DEFAULT '',
        remind_days TEXT NOT NULL DEFAULT '[7]',
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS apps (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        icon TEXT NOT NULL DEFAULT 'layout-grid',
        tone TEXT NOT NULL DEFAULT 'blue',
        group_name TEXT NOT NULL DEFAULT '其他',
        sort_order INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS kv (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS daily_usage (
        date TEXT PRIMARY KEY,
        input INTEGER NOT NULL DEFAULT 0,
        output INTEGER NOT NULL DEFAULT 0,
        cache_read INTEGER NOT NULL DEFAULT 0,
        cache_write INTEGER NOT NULL DEFAULT 0,
        reasoning INTEGER NOT NULL DEFAULT 0,
        calls INTEGER NOT NULL DEFAULT 0,
        errors INTEGER NOT NULL DEFAULT 0,
        cost REAL NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );
    `);
  }

  private transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // 忽略回滚失败，保留原始错误
      }
      throw err;
    }
  }

  // ---------- kv ----------

  getKv(key: string): string | undefined {
    const row = this.db.prepare('SELECT value FROM kv WHERE key = ?').get(key) as Row | undefined;
    return row ? str(row.value) : undefined;
  }

  setKv(key: string, value: string): void {
    this.db
      .prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, value);
  }

  // ---------- assets ----------

  private mapAsset(row: Row): AssetRecord {
    const rawRemind = row.remind_days;
    const remindDays =
      rawRemind === null || rawRemind === undefined || rawRemind === ''
        ? [...DEFAULT_SETTINGS.defaultRemindDays]
        : normalizeRemindDays(rawRemind);
    return {
      id: str(row.id),
      name: str(row.name),
      category: str(row.category),
      icon: str(row.icon),
      provider: str(row.provider),
      amount: num(row.amount),
      currency: str(row.currency, 'CNY'),
      cycle: str(row.cycle, 'monthly'),
      nextDate: str(row.next_date),
      autoRenew: num(row.auto_renew) === 1,
      url: str(row.url),
      remindDays,
      note: str(row.note),
      createdAt: str(row.created_at),
      updatedAt: str(row.updated_at),
    };
  }

  getAssetOrder(): string[] {
    const order = parseJson<unknown>(this.getKv(KV_ASSET_ORDER), []);
    return uniqStrings(order);
  }

  /** 按自定义排序优先、其余按到期日升序返回资产原始记录。 */
  listAssetsRaw(): { assets: AssetRecord[]; assetOrder: string[] } {
    const rows = this.db.prepare('SELECT * FROM assets').all() as Row[];
    const all = rows.map((r) => this.mapAsset(r));
    const known = new Set(all.map((a) => a.id));
    const stored = this.getAssetOrder();
    const order = stored.filter((id) => known.has(id));
    const rank = new Map(order.map((id, i) => [id, i]));
    all.sort((a, b) => {
      const ra = rank.get(a.id);
      const rb = rank.get(b.id);
      if (ra !== undefined || rb !== undefined) {
        if (ra === undefined) return 1;
        if (rb === undefined) return -1;
        return ra - rb;
      }
      const byDate = str(a.nextDate).localeCompare(str(b.nextDate));
      if (byDate !== 0) return byDate;
      const byCreated = a.createdAt.localeCompare(b.createdAt);
      if (byCreated !== 0) return byCreated;
      return a.id.localeCompare(b.id);
    });
    return { assets: all, assetOrder: order };
  }

  getAsset(id: string): AssetRecord | undefined {
    const row = this.db.prepare('SELECT * FROM assets WHERE id = ?').get(id) as Row | undefined;
    return row ? this.mapAsset(row) : undefined;
  }

  createAsset(input: AssetCreateInput, now: Date = new Date()): AssetRecord {
    const id = makeId('a');
    const ts = now.toISOString();
    this.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO assets (id, name, category, icon, provider, amount, currency, cycle, next_date, auto_renew, url, remind_days, note, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.name,
          input.category,
          input.icon,
          input.provider,
          input.amount,
          input.currency,
          input.cycle,
          input.nextDate,
          input.autoRenew ? 1 : 0,
          input.url,
          JSON.stringify(normalizeRemindDays(input.remindDays)),
          input.note,
          ts,
          ts,
        );
      const order = this.getAssetOrder();
      if (order.length > 0 && !order.includes(id)) {
        this.setKv(KV_ASSET_ORDER, JSON.stringify([...order, id]));
      }
    });
    return this.getAsset(id) as AssetRecord;
  }

  updateAsset(id: string, input: AssetUpdateInput, now: Date = new Date()): AssetRecord | undefined {
    const current = this.getAsset(id);
    if (!current) return undefined;
    const next = {
      name: input.name ?? current.name,
      category: input.category ?? current.category,
      icon: input.icon ?? current.icon,
      provider: input.provider ?? current.provider,
      amount: input.amount ?? current.amount,
      currency: input.currency ?? current.currency,
      cycle: input.cycle ?? current.cycle,
      nextDate: input.nextDate ?? current.nextDate,
      autoRenew: input.autoRenew ?? current.autoRenew,
      url: input.url ?? current.url,
      remindDays: input.remindDays !== undefined ? normalizeRemindDays(input.remindDays) : current.remindDays,
      note: input.note ?? current.note,
    };
    this.db
      .prepare(
        `UPDATE assets SET name = ?, category = ?, icon = ?, provider = ?, amount = ?, currency = ?, cycle = ?, next_date = ?, auto_renew = ?, url = ?, remind_days = ?, note = ?, updated_at = ? WHERE id = ?`,
      )
      .run(
        next.name,
        next.category,
        next.icon,
        next.provider,
        next.amount,
        next.currency,
        next.cycle,
        next.nextDate,
        next.autoRenew ? 1 : 0,
        next.url,
        JSON.stringify(next.remindDays),
        next.note,
        now.toISOString(),
        id,
      );
    return this.getAsset(id);
  }

  deleteAsset(id: string): { deleted: boolean; assetOrder: string[] } {
    return this.transaction(() => {
      const res = this.db.prepare('DELETE FROM assets WHERE id = ?').run(id);
      const deleted = num(res.changes) > 0;
      if (!deleted) return { deleted, assetOrder: this.getAssetOrder() };
      const order = this.getAssetOrder().filter((x) => x !== id);
      if (order.length > 0) this.setKv(KV_ASSET_ORDER, JSON.stringify(order));
      else this.db.prepare('DELETE FROM kv WHERE key = ?').run(KV_ASSET_ORDER);
      return { deleted, assetOrder: order };
    });
  }

  renewAsset(id: string, now: Date = new Date()): { asset: AssetRecord; previousDate: string } | undefined {
    const current = this.getAsset(id);
    if (!current) return undefined;
    const previousDate = current.nextDate;
    const nextDate = addCycle(previousDate, current.cycle);
    this.db.prepare('UPDATE assets SET next_date = ?, updated_at = ? WHERE id = ?').run(nextDate, now.toISOString(), id);
    return { asset: this.getAsset(id) as AssetRecord, previousDate };
  }

  // ---------- apps ----------

  private mapApp(row: Row): AppRecord {
    return {
      id: str(row.id),
      name: str(row.name),
      url: str(row.url),
      desc: str(row.description),
      group: str(row.group_name, '其他'),
      order: num(row.sort_order),
      icon: str(row.icon, 'layout-grid'),
      tone: str(row.tone, 'blue'),
      createdAt: str(row.created_at),
      updatedAt: str(row.updated_at),
    };
  }

  listApps(): AppRecord[] {
    const rows = this.db.prepare('SELECT * FROM apps ORDER BY sort_order ASC, created_at ASC, id ASC').all() as Row[];
    return rows.map((r) => this.mapApp(r));
  }

  getApp(id: string): AppRecord | undefined {
    const row = this.db.prepare('SELECT * FROM apps WHERE id = ?').get(id) as Row | undefined;
    return row ? this.mapApp(row) : undefined;
  }

  /** 将排序号重排为 1..N 并写回变化项。 */
  private normalizeAppOrder(orderedIds: string[], now: string): void {
    const stmt = this.db.prepare('UPDATE apps SET sort_order = ?, updated_at = ? WHERE id = ? AND sort_order != ?');
    orderedIds.forEach((id, i) => {
      stmt.run(i + 1, now, id, i + 1);
    });
  }

  createApp(input: AppCreateInput, now: Date = new Date()): AppRecord {
    const ts = now.toISOString();
    const id = makeId('app');
    this.transaction(() => {
      const existing = this.listApps();
      const count = existing.length;
      const pos = input.order === undefined ? count : Math.min(Math.max(input.order - 1, 0), count);
      this.db
        .prepare(
          'INSERT INTO apps (id, name, url, description, icon, tone, group_name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run(id, input.name, input.url, input.desc, input.icon, input.tone, input.group, pos + 1, ts, ts);
      const ids = existing.map((a) => a.id);
      ids.splice(pos, 0, id);
      this.normalizeAppOrder(ids, ts);
    });
    return this.getApp(id) as AppRecord;
  }

  updateApp(id: string, input: AppUpdateInput, now: Date = new Date()): AppRecord | undefined {
    const current = this.getApp(id);
    if (!current) return undefined;
    const ts = now.toISOString();
    this.transaction(() => {
      this.db
        .prepare(
          'UPDATE apps SET name = ?, url = ?, description = ?, icon = ?, tone = ?, group_name = ?, updated_at = ? WHERE id = ?',
        )
        .run(
          input.name ?? current.name,
          input.url ?? current.url,
          input.desc ?? current.desc,
          input.icon ?? current.icon,
          input.tone ?? current.tone,
          input.group ?? current.group,
          ts,
          id,
        );
      if (input.order !== undefined) {
        const others = this.listApps().filter((a) => a.id !== id);
        const pos = Math.min(Math.max(input.order - 1, 0), others.length);
        const ids = others.map((a) => a.id);
        ids.splice(pos, 0, id);
        this.normalizeAppOrder(ids, ts);
      }
    });
    return this.getApp(id);
  }

  deleteApp(id: string): boolean {
    return this.transaction(() => {
      const res = this.db.prepare('DELETE FROM apps WHERE id = ?').run(id);
      if (num(res.changes) === 0) return false;
      const remaining = this.listApps();
      this.normalizeAppOrder(
        remaining.map((a) => a.id),
        new Date().toISOString(),
      );
      return true;
    });
  }

  moveApp(id: string, dir: -1 | 1): boolean {
    const list = this.listApps();
    const idx = list.findIndex((a) => a.id === id);
    if (idx < 0) return false;
    const swap = idx + dir;
    if (swap < 0 || swap >= list.length) return true;
    const a = list[idx];
    const b = list[swap];
    if (!a || !b) return true;
    this.transaction(() => {
      const ts = new Date().toISOString();
      const stmt = this.db.prepare('UPDATE apps SET sort_order = ?, updated_at = ? WHERE id = ?');
      stmt.run(b.order, ts, a.id);
      stmt.run(a.order, ts, b.id);
      // 若历史数据排序号不连续，重排一次保证 1..N
      const cur = this.listApps().map((x) => x.order);
      const continuous = cur.every((o, i) => o === i + 1);
      if (!continuous) {
        this.normalizeAppOrder(
          this.listApps().map((x) => x.id),
          ts,
        );
      }
    });
    return true;
  }

  reorderApps(ids: string[]): AppRecord[] {
    return this.transaction(() => {
      const list = this.listApps();
      const known = new Set(list.map((a) => a.id));
      const requested = uniqStrings(ids).filter((id) => known.has(id));
      if (requested.length === 0) return list;
      const slots: number[] = [];
      const requestedSet = new Set(requested);
      list.forEach((a, idx) => {
        if (requestedSet.has(a.id)) slots.push(idx);
      });
      const byId = new Map(list.map((a) => [a.id, a]));
      const next = list.slice();
      // 按可见槽位合并：仅将本次传入的应用填入它们原本占据的槽位，其余应用位置不变
      const queue = requested.slice();
      slots.forEach((idx, i) => {
        const id = queue[i];
        const app = id ? byId.get(id) : undefined;
        if (app) next[idx] = app;
      });
      this.normalizeAppOrder(
        next.map((a) => a.id),
        new Date().toISOString(),
      );
      return this.listApps();
    });
  }

  // ---------- orders ----------

  setAssetOrder(ids: string[]): string[] {
    return this.transaction(() => {
      const { assets, assetOrder } = this.listAssetsRaw();
      const known = assets.map((a) => a.id);
      const knownSet = new Set(known);
      const requested = uniqStrings(ids).filter((id) => knownSet.has(id));
      const reqSet = new Set(requested);
      const rest = known.filter((id) => !reqSet.has(id));
      const order = [...requested, ...rest];
      if (order.length > 0) this.setKv(KV_ASSET_ORDER, JSON.stringify(order));
      return order;
    });
  }

  resetAssetOrder(): void {
    this.db.prepare('DELETE FROM kv WHERE key = ?').run(KV_ASSET_ORDER);
  }

  getServerOrder(): string[] {
    return uniqStrings(parseJson<unknown>(this.getKv(KV_SERVER_ORDER), []));
  }

  setServerOrder(ids: string[], knownIds?: string[]): string[] {
    const current = this.getServerOrder();
    const requested = uniqStrings(ids);
    const knownSet = knownIds ? new Set(knownIds) : undefined;
    const filtered = knownSet ? requested.filter((id) => knownSet.has(id)) : requested;
    const reqSet = new Set(filtered);
    const rest = current.filter((id) => !reqSet.has(id) && (!knownSet || knownSet.has(id)));
    const order = [...filtered, ...rest];
    this.setKv(KV_SERVER_ORDER, JSON.stringify(order));
    return order;
  }

  resetServerOrder(): void {
    this.db.prepare('DELETE FROM kv WHERE key = ?').run(KV_SERVER_ORDER);
  }

  // ---------- settings ----------

  getSettings(): Settings {
    const raw = parseJson<Partial<Settings>>(this.getKv(KV_SETTINGS), {});
    const rawDefault = raw.defaultRemindDays as unknown;
    const defaultRemindDays =
      rawDefault === undefined || rawDefault === null
        ? [...DEFAULT_SETTINGS.defaultRemindDays]
        : typeof rawDefault === 'number' || Array.isArray(rawDefault)
          ? normalizeRemindDays(rawDefault)
          : [...DEFAULT_SETTINGS.defaultRemindDays];
    return {
      defaultRemindDays,
      notifyEnabled: typeof raw.notifyEnabled === 'boolean' ? raw.notifyEnabled : DEFAULT_SETTINGS.notifyEnabled,
      serverMonitorEnabled:
        typeof raw.serverMonitorEnabled === 'boolean' ? raw.serverMonitorEnabled : DEFAULT_SETTINGS.serverMonitorEnabled,
      aiUsageEnabled: typeof raw.aiUsageEnabled === 'boolean' ? raw.aiUsageEnabled : DEFAULT_SETTINGS.aiUsageEnabled,
    };
  }

  updateSettings(patch: SettingsUpdateInput): Settings {
    const current = this.getSettings();
    const next: Settings = { ...current, defaultRemindDays: [...current.defaultRemindDays] };
    if (patch.defaultRemindDays !== undefined) next.defaultRemindDays = normalizeRemindDays(patch.defaultRemindDays);
    if (patch.notifyEnabled !== undefined) next.notifyEnabled = patch.notifyEnabled;
    if (patch.serverMonitorEnabled !== undefined) next.serverMonitorEnabled = patch.serverMonitorEnabled;
    if (patch.aiUsageEnabled !== undefined) next.aiUsageEnabled = patch.aiUsageEnabled;
    this.setKv(KV_SETTINGS, JSON.stringify(next));
    return next;
  }

  // ---------- email sent state ----------

  getEmailSentIds(): string[] {
    return uniqStrings(parseJson<unknown>(this.getKv(KV_EMAIL_SENT), []));
  }

  setEmailSentIds(ids: string[]): void {
    const clean = uniqStrings(ids).slice(0, 500);
    if (clean.length === 0) this.db.prepare('DELETE FROM kv WHERE key = ?').run(KV_EMAIL_SENT);
    else this.setKv(KV_EMAIL_SENT, JSON.stringify(clean));
  }

  getEmailSentDate(): string {
    return this.getKv(KV_EMAIL_SENT_DATE) ?? '';
  }

  setEmailSentDate(date: string): void {
    this.setKv(KV_EMAIL_SENT_DATE, date);
  }

  // ---------- read notifications ----------

  getReadNotifs(): string[] {
    return uniqStrings(parseJson<unknown>(this.getKv(KV_READ_NOTIFS), []));
  }

  setReadNotifs(ids: string[]): string[] {
    const clean = uniqStrings(ids).slice(0, 500);
    this.setKv(KV_READ_NOTIFS, JSON.stringify(clean));
    return clean;
  }

  // ---------- daily usage ----------

  upsertDailyUsage(rows: DailyUsageRow[]): number {
    if (rows.length === 0) return 0;
    return this.transaction(() => {
      const stmt = this.db.prepare(
        `INSERT INTO daily_usage (date, input, output, cache_read, cache_write, reasoning, calls, errors, cost, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(date) DO UPDATE SET
           input = excluded.input,
           output = excluded.output,
           cache_read = excluded.cache_read,
           cache_write = excluded.cache_write,
           reasoning = excluded.reasoning,
           calls = excluded.calls,
           errors = excluded.errors,
           cost = excluded.cost,
           updated_at = excluded.updated_at`,
      );
      let count = 0;
      for (const r of rows) {
        const res = stmt.run(
          r.date,
          Math.round(r.input),
          Math.round(r.output),
          Math.round(r.cacheRead),
          Math.round(r.cacheWrite),
          Math.round(r.reasoning),
          Math.round(r.calls),
          Math.round(r.errors),
          r.cost,
          r.updatedAt,
        );
        count += num(res.changes);
      }
      return count;
    });
  }

  /** 查询 [start, end] 闭区间内的每日用量（按日期升序）。 */
  getDailyUsageRange(start: string, end: string): DailyUsageRow[] {
    const rows = this.db
      .prepare('SELECT * FROM daily_usage WHERE date >= ? AND date <= ? ORDER BY date ASC')
      .all(start, end) as Row[];
    return rows.map((r) => ({
      date: str(r.date),
      input: num(r.input),
      output: num(r.output),
      cacheRead: num(r.cache_read),
      cacheWrite: num(r.cache_write),
      reasoning: num(r.reasoning),
      calls: num(r.calls),
      errors: num(r.errors),
      cost: num(r.cost),
      updatedAt: str(r.updated_at),
    }));
  }

  hasDailyUsage(): boolean {
    const row = this.db.prepare('SELECT COUNT(*) AS c FROM daily_usage').get() as Row | undefined;
    return num(row?.c) > 0;
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      // 已关闭时忽略
    }
  }
}

export function attachAssetStatus(asset: AssetRecord, today: string): AssetView {
  return { ...asset, status: assetStatus(asset.nextDate, asset.remindDays, today) };
}
