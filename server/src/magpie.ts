import { AsyncCache } from './cache.js';
import { lastNDates, localDateStr } from './dates.js';
import { UpstreamError } from './errors.js';
import type { DailyUsageRow, Store } from './db.js';

const REQUEST_TIMEOUT_MS = 2500;

export const MAGPIE_CACHE_TTL = {
  quotas: 5_000,
  usage: 8_000,
  root: 60_000,
} as const;

export const HEATMAP_SYNC_THROTTLE_MS = 60_000;
const HEATMAP_KV_KEY = 'heatmap_synced_at';

export type UsagePeriod = 'today' | '7d' | '30d';
export const USAGE_PERIODS: UsagePeriod[] = ['today', '7d', '30d'];

export interface RawQuotaWindow {
  name?: string;
  used?: number;
  remaining?: number;
  resetsAt?: string | null;
}

export interface RawQuotaProvider {
  provider?: string;
  name?: string;
  kind?: string;
  windows?: RawQuotaWindow[];
  balance?: string | number | null;
  readAt?: string | null;
  lastServedAt?: string | null;
}

export interface QuotaWindow {
  key: string;
  name: string;
  label: string;
  used: number;
  remaining: number;
  resetsAt: string | null;
}

export interface QuotaProvider {
  id: string;
  provider: string;
  name: string;
  kind: 'plan' | 'balance';
  windows: QuotaWindow[];
  balance: string | null;
  readAt: string | null;
  lastServedAt: string | null;
}

export interface QuotasSnapshot {
  providers: QuotaProvider[];
  fetchedAt: string;
}

export interface RawUsageItem {
  id?: string;
  name?: string;
  model?: string;
  provider?: string;
  sub?: string;
  icon?: string;
  calls?: number;
  errors?: number;
  input?: number;
  output?: number;
  cache_read?: number;
  cache_write?: number;
  reasoning?: number;
  cost?: number;
  [key: string]: unknown;
}

export interface RawUsageSeriesItem extends RawUsageItem {
  label?: string;
  time?: string;
}

export interface RawUsage {
  period?: string;
  bucket?: string;
  since?: string;
  calls?: number;
  errors?: number;
  input?: number;
  output?: number;
  cache_read?: number;
  cache_write?: number;
  reasoning?: number;
  cost?: number;
  series?: RawUsageSeriesItem[];
  agents?: RawUsageItem[];
  models?: RawUsageItem[];
  [key: string]: unknown;
}

export interface UsageSeriesPoint {
  label: string;
  time: string;
  value: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  calls: number;
  errors: number;
  cost: number;
}

export interface UsageDimensionItem {
  id: string;
  name: string;
  value: number;
  calls: number;
  cost: number;
}

export interface UsageCompare {
  days: number;
  avg: number;
  deltaPct: number;
}

export interface UsageView {
  range: UsagePeriod;
  period: string;
  since: string | null;
  total: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number;
  calls: number;
  errors: number;
  cost: number;
  series: UsageSeriesPoint[];
  agents: UsageDimensionItem[];
  models: UsageDimensionItem[];
  compare: UsageCompare | null;
}

export interface MagpieRootInfo {
  name: string;
  version: string;
  models: number;
}

export interface HeatmapDay {
  date: string;
  value: number;
}

export interface HeatmapView {
  days: HeatmapDay[];
  activeDays: number;
  avgActive: number;
  peak: number;
  syncedAt: string | null;
}

/** Magpie 窗口名 → 中文标签；未知窗口保留原名称。 */
export function mapWindowLabel(name: string): string {
  const raw = String(name ?? '').trim();
  const lower = raw.toLowerCase();
  if (lower === '5 hours' || lower === '5 hour' || lower === '5h') return '5 小时额度';
  if (lower === '7 days' || lower === '7 day' || lower === '7d' || lower === 'week' || lower === 'weekly') return '每周额度';
  if (lower === 'month' || lower === 'monthly') return '每月额度';
  return raw || '额度';
}

export function windowKey(name: string): string {
  const raw = String(name ?? '').trim();
  const lower = raw.toLowerCase();
  if (lower === '5 hours' || lower === '5 hour' || lower === '5h') return '5h';
  if (lower === '7 days' || lower === '7 day' || lower === '7d' || lower === 'week' || lower === 'weekly') return '7d';
  if (lower === 'month' || lower === 'monthly') return 'month';
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug) return slug;
  // 未知窗口（尤其是非 ASCII 名称）保留可区分 key，避免多个窗口在告警 ID 中冲突
  return raw ? `raw-${encodeURIComponent(raw)}` : 'window';
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

function roundTo(value: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

export function totalTokens(item: {
  input?: unknown;
  output?: unknown;
  cache_read?: unknown;
  cache_write?: unknown;
}): number {
  return (
    Math.max(0, asNumber(item.input)) +
    Math.max(0, asNumber(item.output)) +
    Math.max(0, asNumber(item.cache_read)) +
    Math.max(0, asNumber(item.cache_write))
  );
}

/** 归一化单个额度窗口。 */
export function normalizeWindow(raw: RawQuotaWindow): QuotaWindow {
  const name = asString(raw.name);
  const used = roundTo(clampPct(asNumber(raw.used)), 1);
  const remainingRaw = raw.remaining;
  const remaining = typeof remainingRaw === 'number' && Number.isFinite(remainingRaw)
    ? roundTo(clampPct(remainingRaw), 1)
    : roundTo(clampPct(100 - used), 1);
  const resetRaw = typeof raw.resetsAt === 'string' ? raw.resetsAt.trim() : '';
  const resetsAt = resetRaw && Number.isFinite(Date.parse(resetRaw)) ? resetRaw : null;
  return {
    key: windowKey(name),
    name,
    label: mapWindowLabel(name),
    used,
    remaining,
    resetsAt,
  };
}

/** 归一化单个 provider（保持接口顺序与通用结构，不硬编码品牌/数量）。 */
export function normalizeProvider(raw: RawQuotaProvider, index = 0): QuotaProvider {
  const provider = asString(raw.provider).trim();
  const name = asString(raw.name).trim() || provider || `Provider ${index + 1}`;
  const id = provider || name;
  const kind: QuotaProvider['kind'] = raw.kind === 'balance' ? 'balance' : 'plan';
  const windows = Array.isArray(raw.windows) ? raw.windows.filter((w) => w && typeof w === 'object').map(normalizeWindow) : [];
  const balanceRaw = raw.balance;
  const balance =
    typeof balanceRaw === 'string'
      ? balanceRaw.trim() || null
      : typeof balanceRaw === 'number' && Number.isFinite(balanceRaw)
        ? String(balanceRaw)
        : null;
  const readAt = asString(raw.readAt) || null;
  const lastServedAt = asString(raw.lastServedAt) || null;
  return { id, provider, name, kind, windows, balance, readAt, lastServedAt };
}

export function normalizeQuotas(data: unknown): QuotaProvider[] {
  if (!Array.isArray(data)) return [];
  return data
    .filter((item): item is RawQuotaProvider => !!item && typeof item === 'object')
    .map((item, i) => normalizeProvider(item, i));
}

function normalizeDimensionItem(raw: RawUsageItem, kind: 'agent' | 'model'): UsageDimensionItem {
  const id = asString(raw.id) || asString(raw.name) || (kind === 'model' ? asString(raw.model) : '');
  const name =
    asString(raw.name) ||
    (kind === 'model' ? asString(raw.model) : '') ||
    id ||
    '未知';
  return {
    id: id || name,
    name,
    value: totalTokens(raw),
    calls: Math.max(0, asNumber(raw.calls)),
    cost: asNumber(raw.cost),
  };
}

function sortAndFilterDimensions(items: RawUsageItem[] | undefined, kind: 'agent' | 'model'): UsageDimensionItem[] {
  if (!Array.isArray(items)) return [];
  return items
    .filter((item): item is RawUsageItem => !!item && typeof item === 'object')
    .map((item) => normalizeDimensionItem(item, kind))
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'zh'));
}

export function normalizeUsageSeries(items: RawUsageSeriesItem[] | undefined): UsageSeriesPoint[] {
  if (!Array.isArray(items)) return [];
  return items
    .filter((item) => !!item && typeof item === 'object')
    .map((item) => ({
      label: asString(item.label) || asString(item.time).slice(5, 10),
      time: asString(item.time),
      value: totalTokens(item),
      input: Math.max(0, asNumber(item.input)),
      output: Math.max(0, asNumber(item.output)),
      cacheRead: Math.max(0, asNumber(item.cache_read)),
      cacheWrite: Math.max(0, asNumber(item.cache_write)),
      calls: Math.max(0, asNumber(item.calls)),
      errors: Math.max(0, asNumber(item.errors)),
      cost: asNumber(item.cost),
    }));
}

/**
 * 今日对比：用 7 天序列中早于今天的活跃日（value > 0）计算日均与涨跌幅。
 * 没有历史活跃日时返回 null。
 */
export function computeCompare(todayTotal: number, raw7d: RawUsage | undefined, today: string): UsageCompare | null {
  const series = Array.isArray(raw7d?.series) ? raw7d.series : [];
  const activeValues: number[] = [];
  for (const item of series) {
    if (!item || typeof item !== 'object') continue;
    const date = asString(item.time).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date >= today) continue;
    const value = totalTokens(item);
    if (value > 0) activeValues.push(value);
  }
  if (activeValues.length === 0) return null;
  const sum = activeValues.reduce((acc, v) => acc + v, 0);
  const avg = sum / activeValues.length;
  const deltaPct = avg > 0 ? roundTo(((todayTotal - avg) / avg) * 100, 1) : 0;
  return { days: activeValues.length, avg: Math.round(avg), deltaPct };
}

export interface NormalizeUsageOptions {
  range: UsagePeriod;
  raw7d?: RawUsage;
  today?: string;
}

/** 归一化 Magpie usage 响应为前端使用结构。 */
export function normalizeUsage(raw: RawUsage, options: NormalizeUsageOptions): UsageView {
  const input = Math.max(0, asNumber(raw.input));
  const output = Math.max(0, asNumber(raw.output));
  const cacheRead = Math.max(0, asNumber(raw.cache_read));
  const cacheWrite = Math.max(0, asNumber(raw.cache_write));
  const total = input + output + cacheRead + cacheWrite;
  const series = normalizeUsageSeries(raw.series);
  let compare: UsageCompare | null = null;
  if (options.range === 'today' && options.raw7d) {
    const today = options.today ?? localDateStr();
    compare = computeCompare(total, options.raw7d, today);
  }
  return {
    range: options.range,
    period: asString(raw.period) || options.range,
    since: asString(raw.since) || null,
    total,
    input,
    output,
    cacheRead,
    cacheWrite,
    reasoning: Math.max(0, asNumber(raw.reasoning)),
    calls: Math.max(0, asNumber(raw.calls)),
    errors: Math.max(0, asNumber(raw.errors)),
    cost: asNumber(raw.cost),
    series,
    agents: sortAndFilterDimensions(raw.agents, 'agent'),
    models: sortAndFilterDimensions(raw.models, 'model'),
    compare,
  };
}

export interface MagpieServiceOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

function parseMagpieRoot(data: unknown): MagpieRootInfo {
  if (!data || typeof data !== 'object') throw new UpstreamError('Magpie 返回数据格式异常');
  const obj = data as Record<string, unknown>;
  const version = typeof obj.version === 'string' ? obj.version : '';
  if (!version) throw new UpstreamError('Magpie 版本信息缺失');
  return {
    name: typeof obj.name === 'string' ? obj.name : 'magpie',
    version,
    models: typeof obj.models === 'number' && Number.isFinite(obj.models) ? obj.models : 0,
  };
}

export class MagpieService {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => Date;
  private readonly rootCache: AsyncCache<MagpieRootInfo>;
  private readonly quotasCache: AsyncCache<QuotasSnapshot>;
  private readonly usageCache: AsyncCache<RawUsage>;
  private syncInflight: Promise<boolean> | null = null;

  constructor(options: MagpieServiceOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? (() => new Date());
    const now = () => this.now().getTime();
    this.rootCache = new AsyncCache<MagpieRootInfo>(MAGPIE_CACHE_TTL.root, { now });
    this.quotasCache = new AsyncCache<QuotasSnapshot>(MAGPIE_CACHE_TTL.quotas, { now });
    this.usageCache = new AsyncCache<RawUsage>(MAGPIE_CACHE_TTL.usage, { now });
  }

  private async request(path: string): Promise<unknown> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new UpstreamError('Magpie 请求超时');
      }
      throw new UpstreamError('无法连接 Magpie 服务');
    }
    if (!res.ok) throw new UpstreamError(`Magpie 返回 HTTP ${res.status}`);
    try {
      const text = await res.text();
      return JSON.parse(text);
    } catch {
      throw new UpstreamError('Magpie 返回数据格式异常');
    }
  }

  async getRoot(): Promise<MagpieRootInfo> {
    return this.rootCache.get('root', async () => parseMagpieRoot(await this.request('/')));
  }

  /** 原始 quotas 列表（未归一化）。 */
  private async getRawQuotas(): Promise<RawQuotaProvider[]> {
    const json = (await this.request('/v1/magpie/quotas')) as { data?: unknown } | undefined;
    if (!json || !Array.isArray(json.data)) throw new UpstreamError('Magpie 额度数据格式异常');
    return json.data as RawQuotaProvider[];
  }

  async getQuotas(): Promise<QuotasSnapshot> {
    return this.quotasCache.get('quotas', async () => {
      const raw = await this.getRawQuotas();
      return { providers: normalizeQuotas(raw), fetchedAt: this.now().toISOString() };
    });
  }

  private async fetchRawUsage(period: UsagePeriod | 'all'): Promise<RawUsage> {
    return this.usageCache.get(period, async () => {
      const json = (await this.request(`/v1/magpie/usage?period=${encodeURIComponent(period)}`)) as RawUsage | undefined;
      if (!json || typeof json !== 'object' || Array.isArray(json)) {
        throw new UpstreamError('Magpie 用量数据格式异常');
      }
      return json;
    });
  }

  async getUsage(period: UsagePeriod): Promise<UsageView> {
    const now = this.now();
    if (period === 'today') {
      const [raw, raw7d] = await Promise.all([this.fetchRawUsage('today'), this.fetchRawUsage('7d')]);
      return normalizeUsage(raw, { range: 'today', raw7d, today: localDateStr(now) });
    }
    const raw = await this.fetchRawUsage(period);
    return normalizeUsage(raw, { range: period });
  }

  async getUsageAll(): Promise<RawUsage> {
    return this.fetchRawUsage('all');
  }

  /**
   * 同步 period=all 的每日用量到 daily_usage。
   * 节流：距上次同步 ≤ 60s 时跳过（force 可强制）；并发调用合并。
   * 返回是否实际拉取并写入。
   */
  async syncDailyUsage(store: Store, options: { force?: boolean } = {}): Promise<boolean> {
    if (!options.force) {
      const last = store.getKv(HEATMAP_KV_KEY);
      const lastMs = last ? Date.parse(last) : NaN;
      if (Number.isFinite(lastMs) && this.now().getTime() - lastMs < HEATMAP_SYNC_THROTTLE_MS) {
        return false;
      }
    }
    if (this.syncInflight) return this.syncInflight;
    const run = (async () => {
      try {
        const raw = await this.getUsageAll();
        const nowIso = this.now().toISOString();
        const rows: DailyUsageRow[] = [];
        const seen = new Set<string>();
        for (const item of Array.isArray(raw.series) ? raw.series : []) {
          if (!item || typeof item !== 'object') continue;
          const date = asString(item.time).slice(0, 10);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || seen.has(date)) continue;
          seen.add(date);
          rows.push({
            date,
            input: Math.max(0, Math.round(asNumber(item.input))),
            output: Math.max(0, Math.round(asNumber(item.output))),
            cacheRead: Math.max(0, Math.round(asNumber(item.cache_read))),
            cacheWrite: Math.max(0, Math.round(asNumber(item.cache_write))),
            reasoning: Math.max(0, Math.round(asNumber(item.reasoning))),
            calls: Math.max(0, Math.round(asNumber(item.calls))),
            errors: Math.max(0, Math.round(asNumber(item.errors))),
            cost: asNumber(item.cost),
            updatedAt: nowIso,
          });
        }
        store.upsertDailyUsage(rows);
        store.setKv(HEATMAP_KV_KEY, nowIso);
        return true;
      } finally {
        this.syncInflight = null;
      }
    })();
    this.syncInflight = run;
    return run;
  }

  /** 热力图：请求时尝试节流同步（失败但有本地数据时降级使用本地数据）。 */
  async getHeatmap(store: Store): Promise<HeatmapView> {
    try {
      await this.syncDailyUsage(store);
    } catch (err) {
      if (!store.hasDailyUsage()) throw err;
    }
    const today = localDateStr(this.now());
    const dates = lastNDates(365, today);
    const start = dates[0] ?? today;
    const end = dates[dates.length - 1] ?? today;
    const rows = store.getDailyUsageRange(start, end);
    const map = new Map<string, number>();
    for (const row of rows) {
      const value = row.input + row.output + row.cacheRead + row.cacheWrite;
      if (value > 0) map.set(row.date, value);
      else map.set(row.date, 0);
    }
    const days: HeatmapDay[] = dates.map((date) => ({ date, value: map.get(date) ?? 0 }));
    let activeDays = 0;
    let sumActive = 0;
    let peak = 0;
    for (const day of days) {
      if (day.value > 0) {
        activeDays += 1;
        sumActive += day.value;
        if (day.value > peak) peak = day.value;
      }
    }
    const avgActive = activeDays > 0 ? Math.round(sumActive / activeDays) : 0;
    const syncedAt = store.getKv(HEATMAP_KV_KEY) ?? null;
    return { days, activeDays, avgActive, peak, syncedAt };
  }

  async getStatus(): Promise<{ version: string; models: number }> {
    const root = await this.getRoot();
    return { version: root.version, models: root.models };
  }
}
