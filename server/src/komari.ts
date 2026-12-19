import { AsyncCache } from './cache.js';
import { localParts } from './dates.js';
import { UpstreamError, errorMessage } from './errors.js';

const BROWSER_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const REQUEST_TIMEOUT_MS = 3000;
const ONLINE_WINDOW_MS = 180_000;
const GiB = 1024 ** 3;
const MiB = 1024 ** 2;

export const KOMARI_CACHE_TTL = {
  nodes: 60_000,
  recent: 10_000,
  records: 60_000,
  version: 300_000,
  servers: 5_000,
} as const;

export interface RawKomariNode {
  uuid: string;
  name: string;
  cpu_name?: string;
  arch?: string;
  cpu_cores?: number;
  os?: string;
  mem_total?: number;
  disk_total?: number;
  updated_at?: string;
  [key: string]: unknown;
}

export interface RawKomariSample {
  cpu?: { usage?: number };
  ram?: { total?: number; used?: number };
  disk?: { total?: number; used?: number };
  load?: { load1?: number; load5?: number; load15?: number };
  network?: { up?: number; down?: number; totalUp?: number; totalDown?: number };
  uptime?: number;
  updated_at?: string;
  [key: string]: unknown;
}

export interface RawKomariRecord {
  time?: string;
  cpu?: number;
  ram?: number;
  ram_total?: number;
  disk?: number;
  disk_total?: number;
  [key: string]: unknown;
}

export interface ServerHistoryPoint {
  label: string;
  cpu: number;
  mem: number;
}

export interface ServerInfo {
  id: string;
  name: string;
  online: boolean;
  lastSeen: string | null;
  provider: string;
  region: string;
  countryCode: string;
  os: string;
  arch: string;
  cpuName: string;
  vcpu: number;
  cpuPct: number | null;
  memUsed: number | null;
  memTotal: number;
  memPct: number | null;
  diskUsed: number | null;
  diskTotal: number;
  diskPct: number | null;
  load: [number, number, number] | null;
  netUp: number | null;
  netDown: number | null;
  trafficIn: number | null;
  trafficOut: number | null;
  uptimeSeconds: number | null;
  history: ServerHistoryPoint[];
}

export interface NodeIdentity {
  provider: string;
  region: string;
  countryCode: string;
}

const IDENTITY_RULES: Array<{ test: RegExp; identity: NodeIdentity }> = [
  { test: /oracle/i, identity: { provider: 'Oracle Cloud', region: '美国 · 圣何塞', countryCode: 'us' } },
  { test: /instra/i, identity: { provider: 'Instra', region: '美国 · 俄勒冈', countryCode: 'us' } },
  { test: /tencent/i, identity: { provider: '腾讯云', region: '中国 · 广州', countryCode: 'cn' } },
  {
    test: /aliyun.*(us-sv|-sv\b|silicon)/i,
    identity: { provider: '阿里云', region: '美国 · 硅谷', countryCode: 'us' },
  },
  { test: /aliyun.*(-kr\b|korea)/i, identity: { provider: '阿里云', region: '韩国', countryCode: 'kr' } },
  {
    test: /(^|[\s_-])us[-_ ]?sv($|[\s_-])/i,
    identity: { provider: '阿里云', region: '美国 · 硅谷', countryCode: 'us' },
  },
  {
    test: /(^|[\s_-])(kr|korea)($|[\s_-])/i,
    identity: { provider: '阿里云', region: '韩国', countryCode: 'kr' },
  },
  { test: /aliyun/i, identity: { provider: '阿里云', region: '中国', countryCode: 'cn' } },
  { test: /(azure|microsoft)/i, identity: { provider: 'Microsoft Azure', region: '印度尼西亚', countryCode: 'id' } },
  { test: /baidu/i, identity: { provider: '百度云', region: '中国 · 北京', countryCode: 'cn' } },
];

/** 由 Komari 节点名推导服务商 / 地区 / 国家码（Komari 接口未提供该字段）。 */
export function nodeIdentity(name: string): NodeIdentity {
  const raw = String(name ?? '').trim();
  for (const rule of IDENTITY_RULES) {
    if (rule.test.test(raw)) return { ...rule.identity };
  }
  const parts = raw.split(/[-_]/).filter(Boolean);
  const provider = parts[0] ?? raw ?? '';
  const region = parts.length > 1 ? parts.slice(1).join(' ') : '未知地区';
  return { provider: provider || '未知服务商', region, countryCode: '' };
}

export function normalizeArch(arch: string | undefined): string {
  const value = String(arch ?? '').trim().toLowerCase();
  if (value === 'amd64' || value === 'x86_64' || value === 'x64') return 'x86_64';
  if (value === 'arm64' || value === 'aarch64') return 'ARM64';
  return String(arch ?? '').trim() || '未知';
}

function numOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** 最新采样：按 updated_at 取时间最大的一条（实际数组顺序可能新旧不定）。 */
export function pickLatestSample(samples: RawKomariSample[] | undefined): RawKomariSample | undefined {
  if (!Array.isArray(samples) || samples.length === 0) return undefined;
  let best: RawKomariSample | undefined;
  let bestMs = -Infinity;
  for (const sample of samples) {
    if (!sample || typeof sample !== 'object') continue;
    const ms = Date.parse(String(sample.updated_at ?? ''));
    if (Number.isFinite(ms) && ms > bestMs) {
      bestMs = ms;
      best = sample;
    }
  }
  return best;
}

/** 在线判定：最新采样 updated_at 距今 < 180 秒。 */
export function isSampleOnline(sample: RawKomariSample | undefined, now: Date = new Date()): boolean {
  if (!sample) return false;
  const ms = Date.parse(String(sample.updated_at ?? ''));
  if (!Number.isFinite(ms)) return false;
  return now.getTime() - ms < ONLINE_WINDOW_MS;
}

function localHourKey(value: Date): { key: string; label: string } {
  const p = localParts(value);
  return {
    key: `${p.year}-${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hour)}`,
    label: `${pad2(p.hour)}:00`,
  };
}

/**
 * 将 Komari 5 分钟记录按 Asia/Shanghai 本地小时聚合为 24 个点（结尾为当前小时）。
 * 无数据时段用相邻有效值补齐；完全无有效记录或内存总量无效时返回空数组。
 * mem% 使用节点 mem_total 计算（records 中的 ram_total 可能为 0）。
 */
export function buildHistory(
  records: RawKomariRecord[] | undefined,
  memTotalBytes: number,
  now: Date = new Date(),
): ServerHistoryPoint[] {
  if (!Array.isArray(records) || records.length === 0) return [];
  if (!Number.isFinite(memTotalBytes) || memTotalBytes <= 0) return [];

  const sums = new Map<string, { cpuSum: number; cpuN: number; memSum: number; memN: number }>();
  for (const rec of records) {
    if (!rec || typeof rec !== 'object') continue;
    const timeMs = Date.parse(String(rec.time ?? ''));
    if (!Number.isFinite(timeMs)) continue;
    const { key } = localHourKey(new Date(timeMs));
    const bucket = sums.get(key) ?? { cpuSum: 0, cpuN: 0, memSum: 0, memN: 0 };
    const cpu = numOrNull(rec.cpu);
    if (cpu !== null) {
      bucket.cpuSum += clampPct(cpu);
      bucket.cpuN += 1;
    }
    const ram = numOrNull(rec.ram);
    if (ram !== null) {
      bucket.memSum += clampPct((ram / memTotalBytes) * 100);
      bucket.memN += 1;
    }
    sums.set(key, bucket);
  }

  // 当前本地小时作为锚点，回溯 24 个整点
  const endParts = localParts(now);
  const anchor = Date.UTC(endParts.year, endParts.month - 1, endParts.day, endParts.hour);
  const buckets: Array<{ key: string; label: string; cpu: number | null; mem: number | null }> = [];
  for (let i = -23; i <= 0; i++) {
    const d = new Date(anchor + i * 3_600_000);
    const label = `${pad2(d.getUTCHours())}:00`;
    const key = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}`;
    const agg = sums.get(key);
    const hasCpu = agg && agg.cpuN > 0;
    const hasMem = agg && agg.memN > 0;
    buckets.push({
      key,
      label,
      cpu: hasCpu && agg ? round(clampPct(agg.cpuSum / agg.cpuN), 1) : null,
      mem: hasMem && agg ? round(clampPct(agg.memSum / agg.memN), 1) : null,
    });
  }

  // 两侧都按最近有效值补齐（优先前值，前值缺失取后值）
  const filled: Array<{ label: string; cpu: number; mem: number } | null> = buckets.map((b) =>
    b.cpu !== null && b.mem !== null ? { label: b.label, cpu: b.cpu, mem: b.mem } : null,
  );
  const hasAnyValid = buckets.some((b) => b.cpu !== null || b.mem !== null);
  if (!hasAnyValid) return [];

  // 分别补齐 cpu / mem 后合并，避免某一指标缺失导致整点被丢弃
  const fillSeries = (pick: (b: (typeof buckets)[number]) => number | null): Array<number | null> => {
    const values = buckets.map(pick);
    const out = values.slice();
    let last: number | null = null;
    for (let i = 0; i < out.length; i++) {
      const v = out[i];
      if (v !== null && v !== undefined) last = v;
      else out[i] = last;
    }
    let next: number | null = null;
    for (let i = out.length - 1; i >= 0; i--) {
      const original = values[i];
      if (original !== null && original !== undefined) next = original;
      else if (out[i] === null) out[i] = next;
    }
    return out;
  };
  const cpuSeries = fillSeries((b) => b.cpu);
  const memSeries = fillSeries((b) => b.mem);

  const result: ServerHistoryPoint[] = [];
  for (let i = 0; i < buckets.length; i++) {
    const b = buckets[i];
    const cpu = cpuSeries[i];
    const mem = memSeries[i];
    if (!b || cpu === null || cpu === undefined || mem === null || mem === undefined) continue;
    result.push({ label: b.label, cpu, mem });
  }
  return result;
}

export interface NormalizeNodeOptions {
  now?: Date;
}

/**
 * 归一化单个 Komari 节点。
 * 在线：最新采样 updated_at 距今 < 180s；离线节点指标为 null、history 为空，lastSeen 回退节点 updated_at。
 */
export function normalizeNode(
  node: RawKomariNode,
  samples: RawKomariSample[] | undefined,
  records: RawKomariRecord[] | undefined,
  options: NormalizeNodeOptions = {},
): ServerInfo {
  const now = options.now ?? new Date();
  const identity = nodeIdentity(node.name);
  const latest = pickLatestSample(samples);
  const latestMs = latest ? Date.parse(String(latest.updated_at ?? '')) : NaN;
  const nodeUpdatedMs = Date.parse(String(node.updated_at ?? ''));
  const hasLatest = Number.isFinite(latestMs);
  const online = isSampleOnline(latest, now);

  const lastSeen = hasLatest
    ? String(latest?.updated_at)
    : Number.isFinite(nodeUpdatedMs)
      ? String(node.updated_at)
      : null;

  const base: ServerInfo = {
    id: String(node.uuid ?? ''),
    name: String(node.name ?? node.uuid ?? ''),
    online,
    lastSeen,
    provider: identity.provider,
    region: identity.region,
    countryCode: identity.countryCode,
    os: String(node.os ?? '未知系统'),
    arch: normalizeArch(node.arch),
    cpuName: String(node.cpu_name ?? ''),
    vcpu: Math.max(0, Math.round(Number(node.cpu_cores) || 0)),
    cpuPct: null,
    memUsed: null,
    memTotal: round(Math.max(0, Number(node.mem_total) || 0) / GiB, 1),
    memPct: null,
    diskUsed: null,
    diskTotal: round(Math.max(0, Number(node.disk_total) || 0) / GiB, 1),
    diskPct: null,
    load: null,
    netUp: null,
    netDown: null,
    trafficIn: null,
    trafficOut: null,
    uptimeSeconds: null,
    history: [],
  };

  if (!online || !latest) return base;

  const cpuRaw = numOrNull(latest.cpu?.usage);
  const cpuPct = cpuRaw === null ? null : round(clampPct(cpuRaw), 1);

  const memTotalBytes =
    Number(node.mem_total) > 0 ? Number(node.mem_total) : Number(latest.ram?.total) || 0;
  const memUsedRaw = numOrNull(latest.ram?.used);
  const memUsedBytes = memUsedRaw !== null && memUsedRaw >= 0 ? memUsedRaw : null;
  const memUsed = memUsedBytes === null ? null : round(memUsedBytes / GiB, 1);
  const memPct =
    memUsedBytes !== null && memTotalBytes > 0 ? round(clampPct((memUsedBytes / memTotalBytes) * 100), 1) : null;

  const diskTotalBytes = Number(node.disk_total) > 0 ? Number(node.disk_total) : Number(latest.disk?.total) || 0;
  const diskUsedRaw = numOrNull(latest.disk?.used);
  const diskUsedBytes = diskUsedRaw !== null && diskUsedRaw >= 0 ? diskUsedRaw : null;
  const diskUsed = diskUsedBytes === null ? null : round(diskUsedBytes / GiB, 1);
  const diskPct =
    diskUsedBytes !== null && diskTotalBytes > 0 ? round(clampPct((diskUsedBytes / diskTotalBytes) * 100), 1) : null;

  let load: [number, number, number] | null = null;
  const l1 = numOrNull(latest.load?.load1);
  const l5 = numOrNull(latest.load?.load5);
  const l15 = numOrNull(latest.load?.load15);
  if (l1 !== null || l5 !== null || l15 !== null) {
    load = [round(l1 ?? 0, 2), round(l5 ?? 0, 2), round(l15 ?? 0, 2)];
  }

  const upRaw = numOrNull(latest.network?.up);
  const downRaw = numOrNull(latest.network?.down);
  const totalUpRaw = numOrNull(latest.network?.totalUp);
  const totalDownRaw = numOrNull(latest.network?.totalDown);

  const uptimeRaw = numOrNull(latest.uptime);

  return {
    ...base,
    cpuPct,
    memUsed,
    memTotal: round(memTotalBytes / GiB, 1),
    memPct,
    diskUsed,
    diskTotal: round(diskTotalBytes / GiB, 1),
    diskPct,
    load,
    netUp: upRaw === null ? null : round(Math.max(0, upRaw) / MiB, 3),
    netDown: downRaw === null ? null : round(Math.max(0, downRaw) / MiB, 3),
    trafficIn: totalDownRaw === null ? null : round(Math.max(0, totalDownRaw) / GiB, 2),
    trafficOut: totalUpRaw === null ? null : round(Math.max(0, totalUpRaw) / GiB, 2),
    uptimeSeconds: uptimeRaw === null ? null : Math.max(0, Math.round(uptimeRaw)),
    history: buildHistory(records, memTotalBytes, now),
  };
}

export interface KomariServiceOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

export interface ServersSnapshot {
  servers: ServerInfo[];
  fetchedAt: string;
}

export class KomariService {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => Date;
  private readonly nodesCache: AsyncCache<RawKomariNode[]>;
  private readonly recentCache: AsyncCache<RawKomariSample[]>;
  private readonly recordsCache: AsyncCache<RawKomariRecord[]>;
  private readonly versionCache: AsyncCache<string>;
  private readonly serversCache: AsyncCache<ServersSnapshot>;
  private readonly lastGoodSamples = new Map<string, RawKomariSample[]>();
  private readonly lastGoodRecords = new Map<string, RawKomariRecord[]>();

  constructor(options: KomariServiceOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? (() => new Date());
    const now = () => this.now().getTime();
    this.nodesCache = new AsyncCache<RawKomariNode[]>(KOMARI_CACHE_TTL.nodes, { now });
    this.recentCache = new AsyncCache<RawKomariSample[]>(KOMARI_CACHE_TTL.recent, { now });
    this.recordsCache = new AsyncCache<RawKomariRecord[]>(KOMARI_CACHE_TTL.records, { now });
    this.versionCache = new AsyncCache<string>(KOMARI_CACHE_TTL.version, { now });
    this.serversCache = new AsyncCache<ServersSnapshot>(KOMARI_CACHE_TTL.servers, { now });
  }

  private async request(path: string): Promise<unknown> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: 'GET',
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'application/json',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new UpstreamError('Komari 请求超时');
      }
      throw new UpstreamError('无法连接 Komari 服务');
    }
    if (!res.ok) {
      throw new UpstreamError(`Komari 返回 HTTP ${res.status}`);
    }
    let json: unknown;
    try {
      const text = await res.text();
      json = JSON.parse(text);
    } catch {
      throw new UpstreamError('Komari 返回数据格式异常');
    }
    if (!json || typeof json !== 'object') {
      throw new UpstreamError('Komari 返回数据格式异常');
    }
    const envelope = json as { status?: unknown; data?: unknown };
    if (envelope.status !== undefined && envelope.status !== 'success') {
      throw new UpstreamError('Komari 返回状态异常');
    }
    return envelope.data;
  }

  async getVersion(): Promise<string> {
    return this.versionCache.get('version', async () => {
      const data = (await this.request('/api/version')) as { version?: unknown } | undefined;
      const version = data && typeof data.version === 'string' ? data.version : '';
      if (!version) throw new UpstreamError('Komari 版本信息缺失');
      return version;
    });
  }

  async getNodes(): Promise<RawKomariNode[]> {
    return this.nodesCache.get('nodes', async () => {
      const data = await this.request('/api/nodes');
      if (!Array.isArray(data)) throw new UpstreamError('Komari 节点数据格式异常');
      return data
        .filter((item): item is RawKomariNode => !!item && typeof item === 'object' && typeof (item as RawKomariNode).uuid === 'string')
        .map((item) => item as RawKomariNode);
    });
  }

  private async loadRecentSafe(uuid: string): Promise<RawKomariSample[]> {
    try {
      const samples = await this.recentCache.get(uuid, async () => {
        const data = await this.request(`/api/recent/${encodeURIComponent(uuid)}`);
        if (!Array.isArray(data)) throw new UpstreamError('Komari 采样数据格式异常');
        return data as RawKomariSample[];
      });
      this.lastGoodSamples.set(uuid, samples);
      return samples;
    } catch {
      return this.lastGoodSamples.get(uuid) ?? [];
    }
  }

  private async loadRecordsSafe(uuid: string): Promise<RawKomariRecord[]> {
    try {
      const records = await this.recordsCache.get(uuid, async () => {
        const data = (await this.request(
          `/api/records/load?uuid=${encodeURIComponent(uuid)}&hours=24`,
        )) as { records?: unknown } | undefined;
        if (!data || !Array.isArray(data.records)) throw new UpstreamError('Komari 历史记录格式异常');
        return data.records as RawKomariRecord[];
      });
      this.lastGoodRecords.set(uuid, records);
      return records;
    } catch {
      return this.lastGoodRecords.get(uuid) ?? [];
    }
  }

  /** 获取全部节点归一化结果（整体缓存 5s）。节点列表失败时抛出 UpstreamError。 */
  async getServers(): Promise<ServersSnapshot> {
    return this.serversCache.get('all', async () => {
      const nodes = await this.getNodes();
      const now = this.now();
      const servers = await Promise.all(
        nodes.map(async (node) => {
          const uuid = String(node.uuid);
          const [samples, records] = await Promise.all([this.loadRecentSafe(uuid), this.loadRecordsSafe(uuid)]);
          return normalizeNode(node, samples, records, { now });
        }),
      );
      return { servers, fetchedAt: now.toISOString() };
    });
  }

  async getStatus(): Promise<{ version: string; nodeCount: number }> {
    const [version, nodes] = await Promise.all([this.getVersion(), this.getNodes()]);
    return { version, nodeCount: nodes.length };
  }
}

export { errorMessage };
