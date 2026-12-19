import { AsyncCache } from './cache.js';

const PROBE_TIMEOUT_MS = 2500;
const PROBE_TTL_MS = 30_000;
const PROBE_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export interface ProbeServiceOptions {
  fetchImpl?: typeof fetch;
  now?: () => Date;
  ttlMs?: number;
}

/**
 * 应用入口健康探测：GET（不跟随重定向，超时 2.5s），状态码 < 500 视为在线。
 * 结果缓存 30s；失败（网络/超时/异常）视为离线，不抛出。
 */
export class ProbeService {
  private readonly fetchImpl: typeof fetch;
  private readonly cache: AsyncCache<boolean>;

  constructor(options: ProbeServiceOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.cache = new AsyncCache<boolean>(options.ttlMs ?? PROBE_TTL_MS, { now: options.now ? () => options.now!().getTime() : Date.now });
  }

  async probe(url: string): Promise<boolean> {
    const target = String(url ?? '').trim();
    if (!/^https?:\/\//i.test(target)) return false;
    return this.cache.get(target, async () => {
      try {
        const res = await this.fetchImpl(target, {
          method: 'GET',
          redirect: 'manual',
          headers: { 'User-Agent': PROBE_UA, Accept: '*/*' },
          signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
        });
        return res.status < 500;
      } catch {
        return false;
      }
    });
  }

  /** 使某个 URL 的缓存失效（应用新增/编辑后调用）并在之后重新探测。 */
  invalidate(url?: string): void {
    this.cache.invalidate(url);
  }

  async refresh(url: string): Promise<boolean> {
    this.invalidate(url);
    return this.probe(url);
  }

  /** 并行探测多个 URL，返回 URL → 在线 的映射（重复 URL 合并）。 */
  async probeMany(urls: string[]): Promise<Map<string, boolean>> {
    const unique = Array.from(new Set(urls.map((u) => String(u ?? '').trim())));
    const results = await Promise.all(unique.map(async (url) => [url, await this.probe(url)] as const));
    return new Map(results);
  }
}
