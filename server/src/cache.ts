interface Entry<T> {
  value: T;
  expiresAt: number;
}

export interface CacheOptions {
  now?: () => number;
}

/**
 * 带 TTL 的异步缓存：
 * - 同 key 并发请求合并为一次加载；
 * - 加载失败时不写入缓存（并清理进行中的记录），便于下次重试；
 * - 过期条目不会返回。
 */
export class AsyncCache<T> {
  private entries = new Map<string, Entry<T>>();
  private inflight = new Map<string, Promise<T>>();
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(ttlMs: number, options: CacheOptions = {}) {
    this.ttlMs = ttlMs;
    this.now = options.now ?? Date.now;
  }

  getTtlMs(): number {
    return this.ttlMs;
  }

  async get(key: string, loader: () => Promise<T>): Promise<T> {
    const now = this.now();
    const hit = this.entries.get(key);
    if (hit && hit.expiresAt > now) return hit.value;
    if (hit) this.entries.delete(key);
    const pending = this.inflight.get(key);
    if (pending) return pending;
    const promise = (async () => {
      try {
        const value = await loader();
        this.entries.set(key, { value, expiresAt: this.now() + this.ttlMs });
        return value;
      } catch (err) {
        this.entries.delete(key);
        throw err;
      } finally {
        this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, promise);
    return promise;
  }

  /** 读取未过期的缓存值；不会触发加载。 */
  peek(key: string): T | undefined {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    if (hit.expiresAt <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return hit.value;
  }

  invalidate(key?: string): void {
    if (key === undefined) this.entries.clear();
    else this.entries.delete(key);
  }
}
