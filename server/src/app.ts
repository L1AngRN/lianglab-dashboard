import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { ZodType, ZodTypeDef } from 'zod';
import { extractAccessToken, createAccessVerifier, type AccessVerifier } from './auth.js';
import type { Config } from './config.js';
import { attachAssetStatus, type AppView, type AssetView, type Store } from './db.js';
import { localDateStr } from './dates.js';
import { EmailNotifier, mailErrorCode, mailErrorMessage } from './email.js';
import { ApiError, UpstreamError, errorMessage } from './errors.js';
import type { KomariService, ServerInfo } from './komari.js';
import type { MagpieService, UsagePeriod } from './magpie.js';
import type { ProbeService } from './probes.js';
import {
  appCreateSchema,
  appMoveSchema,
  appUpdateSchema,
  assetCreateSchema,
  assetUpdateSchema,
  formatZodError,
  ordersSchema,
  readNotifsSchema,
  settingsUpdateSchema,
} from './schemas.js';

const MAX_BODY_BYTES = 256 * 1024;

export interface SourceStatus {
  name: string;
  url: string;
  configured: boolean;
  ok: boolean;
  version: string | null;
  detail: string;
  error: string | null;
  checkedAt: string;
}

export interface AppDeps {
  config: Config;
  store: Store;
  komari: KomariService;
  magpie: MagpieService;
  probes: ProbeService;
  /** 测试注入的 Access 校验器（未提供且启用 Access 时按配置创建远程 JWKS 校验器） */
  verifier?: AccessVerifier;
  /** 测试注入的邮件服务（未提供时按配置创建） */
  email?: EmailNotifier;
  now?: () => Date;
}

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

function mimeFor(filePath: string): string {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function jsonError(c: Context, status: number, message: string) {
  return c.json({ error: { message } }, status as ContentfulStatusCode);
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const SAME_ORIGIN_FETCH_SITES = new Set(['same-origin', 'none']);

/**
 * 写请求同源校验（CSRF 防护）。
 * Access 启用后鉴权依赖 Cookie，浏览器跨站发起的写请求会自动携带 Cookie；
 * 优先依据浏览器不可伪造的 Sec-Fetch-Site，缺失时回退比较 Origin 与 Host。
 * curl 等非浏览器客户端不携带这两个请求头，保持放行。
 */
function isSameOriginWrite(headers: Headers, requestUrl: string): boolean {
  const fetchSite = headers.get('sec-fetch-site');
  if (fetchSite !== null) {
    return SAME_ORIGIN_FETCH_SITES.has(fetchSite.trim().toLowerCase());
  }
  const origin = headers.get('origin');
  if (origin === null) return true;
  let host = headers.get('host');
  if (!host) {
    try {
      host = new URL(requestUrl).host;
    } catch {
      return false;
    }
  }
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return parsed.host.toLowerCase() === host.trim().toLowerCase();
  } catch {
    return false;
  }
}

async function parseBody<T>(c: Context, schema: ZodType<T, ZodTypeDef, unknown>): Promise<T> {
  const raw = await c.req.text();
  if (!raw.trim()) throw new ApiError(400, '请求体不能为空');
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new ApiError(400, '请求体需为合法 JSON');
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new ApiError(400, formatZodError(parsed.error));
  return parsed.data;
}

/** 将成功解析的请求体包成 ApiError 风格处理；zod 错误转 400。 */
async function bodyOrThrow<T>(c: Context, schema: ZodType<T, ZodTypeDef, unknown>): Promise<T> {
  try {
    return await parseBody(c, schema);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(400, '请求参数不合法');
  }
}

export function createApp(deps: AppDeps): Hono {
  const { config, store, komari, magpie, probes } = deps;
  const now = deps.now ?? (() => new Date());
  const email = deps.email ?? new EmailNotifier({ config: config.email, store, now });
  const app = new Hono();

  // 安全响应头：在 next 之前写入上下文，c.json/c.body 生成响应时会自动合并
  app.use('*', async (c, next) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) c.header(k, v);
    await next();
  });

  // Access 鉴权：/api/health 免鉴权，其余（API + 静态页面）全部要求有效 JWT
  if (config.access.enabled) {
    const verifier = deps.verifier ?? createAccessVerifier(config.access);
    app.use('*', async (c, next) => {
      if (c.req.method === 'GET' && c.req.path === '/api/health') return next();
      const token = extractAccessToken(c.req.raw.headers);
      if (!token) {
        if (c.req.path.startsWith('/api/')) return jsonError(c, 401, '未授权访问');
        return c.text('401 Unauthorized', 401);
      }
      const payload = await verifier.verify(token);
      if (!payload) {
        if (c.req.path.startsWith('/api/')) return jsonError(c, 401, '未授权访问');
        return c.text('401 Unauthorized', 401);
      }
      return next();
    });

    // CSRF 防护：Cookie 鉴权下，写操作必须来自同源页面
    app.use('*', async (c, next) => {
      if (SAFE_METHODS.has(c.req.method.toUpperCase())) return next();
      if (!isSameOriginWrite(c.req.raw.headers, c.req.url)) {
        if (c.req.path.startsWith('/api/')) return jsonError(c, 403, '跨站请求已被拒绝');
        return c.text('403 Forbidden', 403);
      }
      return next();
    });
  }

  app.use(
    '/api/*',
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => c.json({ error: { message: '请求体过大' } }, 413),
    }),
  );

  // ---------- 辅助 ----------

  const today = () => localDateStr(now());

  function toAssetView(record: Parameters<typeof attachAssetStatus>[0]): AssetView {
    return attachAssetStatus(record, today());
  }

  async function appsWithStatus(): Promise<AppView[]> {
    const apps = store.listApps();
    const statusMap = await probes.probeMany(apps.map((a) => a.url));
    return apps.map((a) => ({ ...a, status: statusMap.get(a.url) ? 'online' : 'offline' }));
  }

  function orderServers(servers: ServerInfo[], order: string[]): ServerInfo[] {
    if (order.length === 0) return servers;
    const rank = new Map(order.map((id, i) => [id, i]));
    return servers
      .map((server, index) => ({ server, index }))
      .sort((a, b) => {
        const ra = rank.get(a.server.id) ?? Number.MAX_SAFE_INTEGER;
        const rb = rank.get(b.server.id) ?? Number.MAX_SAFE_INTEGER;
        return ra - rb || a.index - b.index;
      })
      .map((entry) => entry.server);
  }

  // 已关闭的数据源不探测上游；保留最近一次探测结果，仅供关闭时兜底返回。
  let lastKomariStatus: SourceStatus | null = null;
  let lastMagpieStatus: SourceStatus | null = null;

  async function buildSourceStatuses(): Promise<{ komari: SourceStatus; magpie: SourceStatus }> {
    const checkedAt = now().toISOString();
    const settings = store.getSettings();
    const unconfigured = (name: string): SourceStatus => ({
      name,
      url: '',
      configured: false,
      ok: false,
      version: null,
      detail: '',
      error: null,
      checkedAt,
    });
    const disabled = (name: string, url: string, last: SourceStatus | null): SourceStatus =>
      last ?? {
        name,
        url,
        configured: true,
        ok: false,
        version: null,
        detail: '',
        error: null,
        checkedAt,
      };
    const [komariStatus, magpieStatus] = await Promise.all([
      (async (): Promise<SourceStatus> => {
        if (!config.komariUrl) return unconfigured('Komari');
        if (settings.serverMonitorEnabled === false) return disabled('Komari', config.komariUrl, lastKomariStatus);
        try {
          const info = await komari.getStatus();
          lastKomariStatus = {
            name: 'Komari',
            url: config.komariUrl,
            configured: true,
            ok: true,
            version: info.version,
            detail: `${info.nodeCount} 个节点`,
            error: null,
            checkedAt,
          };
        } catch (err) {
          lastKomariStatus = {
            name: 'Komari',
            url: config.komariUrl,
            configured: true,
            ok: false,
            version: null,
            detail: '',
            error: errorMessage(err),
            checkedAt,
          };
        }
        return lastKomariStatus;
      })(),
      (async (): Promise<SourceStatus> => {
        if (!config.magpieUrl) return unconfigured('Magpie');
        if (settings.aiUsageEnabled === false) return disabled('Magpie', config.magpieUrl, lastMagpieStatus);
        try {
          const info = await magpie.getStatus();
          lastMagpieStatus = {
            name: 'Magpie',
            url: config.magpieUrl,
            configured: true,
            ok: true,
            version: info.version,
            detail: `${info.models} 个模型`,
            error: null,
            checkedAt,
          };
        } catch (err) {
          lastMagpieStatus = {
            name: 'Magpie',
            url: config.magpieUrl,
            configured: true,
            ok: false,
            version: null,
            detail: '',
            error: errorMessage(err),
            checkedAt,
          };
        }
        return lastMagpieStatus;
      })(),
    ]);
    return { komari: komariStatus, magpie: magpieStatus };
  }

  // ---------- 健康检查 ----------

  app.get('/api/health', (c) =>
    c.json({
      ok: true,
      name: config.name,
      version: config.version,
      time: now().toISOString(),
    }),
  );

  // ---------- Bootstrap ----------

  app.get('/api/bootstrap', async (c) => {
    const { assets: rawAssets, assetOrder } = store.listAssetsRaw();
    const assets = rawAssets.map(toAssetView);
    const [apps, sourceStatuses] = await Promise.all([appsWithStatus(), buildSourceStatuses()]);
    return c.json({
      assets,
      assetOrder,
      apps,
      settings: store.getSettings(),
      readNotifs: store.getReadNotifs(),
      serverOrder: store.getServerOrder(),
      sources: {
        komari: sourceStatuses.komari,
        magpie: sourceStatuses.magpie,
        access: { enabled: config.access.enabled, mode: config.access.enabled ? 'cloudflare-access' : 'open' },
      },
      email: { configured: email.configured, sendHour: email.sendHour },
    });
  });

  // ---------- 邮件提醒 ----------

  app.post('/api/email/test', async (c) => {
    if (!email.configured) return jsonError(c, 400, '邮件提醒未配置 SMTP');
    try {
      await email.sendTest();
      return c.json({ ok: true });
    } catch (err) {
      const code = mailErrorCode(err);
      console.warn(`[lianglab-dashboard] 测试邮件发送失败${code ? `（${code}）` : ''}`);
      throw new ApiError(502, mailErrorMessage(err));
    }
  });

  // ---------- 资产 ----------

  app.post('/api/assets', async (c) => {
    const input = await bodyOrThrow(c, assetCreateSchema);
    const asset = store.createAsset(input, now());
    return c.json({ asset: toAssetView(asset) }, 201);
  });

  app.put('/api/assets/:id', async (c) => {
    const id = c.req.param('id');
    const input = await bodyOrThrow(c, assetUpdateSchema);
    const asset = store.updateAsset(id, input, now());
    if (!asset) return jsonError(c, 404, '资产不存在');
    return c.json({ asset: toAssetView(asset) });
  });

  app.delete('/api/assets/:id', (c) => {
    const id = c.req.param('id');
    const result = store.deleteAsset(id);
    if (!result.deleted) return jsonError(c, 404, '资产不存在');
    return c.json({ ok: true, assetOrder: result.assetOrder });
  });

  app.post('/api/assets/:id/renew', (c) => {
    const id = c.req.param('id');
    const result = store.renewAsset(id, now());
    if (!result) return jsonError(c, 404, '资产不存在');
    return c.json({ asset: toAssetView(result.asset), previousDate: result.previousDate });
  });

  // ---------- 应用服务 ----------

  app.get('/api/apps', async (c) => {
    const apps = await appsWithStatus();
    return c.json({ apps });
  });

  app.post('/api/apps', async (c) => {
    const input = await bodyOrThrow(c, appCreateSchema);
    const created = store.createApp(input, now());
    probes.invalidate(created.url);
    const apps = await appsWithStatus();
    return c.json({ apps }, 201);
  });

  app.put('/api/apps/:id', async (c) => {
    const id = c.req.param('id');
    const existing = store.getApp(id);
    if (!existing) return jsonError(c, 404, '应用不存在');
    const input = await bodyOrThrow(c, appUpdateSchema);
    const updated = store.updateApp(id, input, now());
    if (!updated) return jsonError(c, 404, '应用不存在');
    probes.invalidate(existing.url);
    if (updated.url !== existing.url) probes.invalidate(updated.url);
    const apps = await appsWithStatus();
    return c.json({ apps });
  });

  app.delete('/api/apps/:id', async (c) => {
    const id = c.req.param('id');
    const existing = store.getApp(id);
    if (!existing) return jsonError(c, 404, '应用不存在');
    store.deleteApp(id);
    probes.invalidate(existing.url);
    const apps = await appsWithStatus();
    return c.json({ apps });
  });

  app.post('/api/apps/:id/move', async (c) => {
    const id = c.req.param('id');
    if (!store.getApp(id)) return jsonError(c, 404, '应用不存在');
    const input = await bodyOrThrow(c, appMoveSchema);
    store.moveApp(id, input.dir);
    const apps = await appsWithStatus();
    return c.json({ apps });
  });

  // ---------- 排序 ----------

  app.put('/api/orders/assets', async (c) => {
    const input = await bodyOrThrow(c, ordersSchema);
    const order = store.setAssetOrder(input.ids);
    return c.json({ type: 'assets', order });
  });

  app.delete('/api/orders/assets', (c) => {
    store.resetAssetOrder();
    return c.json({ type: 'assets', order: [] });
  });

  app.put('/api/orders/servers', async (c) => {
    const input = await bodyOrThrow(c, ordersSchema);
    const order = store.setServerOrder(input.ids);
    return c.json({ type: 'servers', order });
  });

  app.delete('/api/orders/servers', (c) => {
    store.resetServerOrder();
    return c.json({ type: 'servers', order: [] });
  });

  app.put('/api/orders/apps', async (c) => {
    const input = await bodyOrThrow(c, ordersSchema);
    store.reorderApps(input.ids);
    const apps = await appsWithStatus();
    return c.json({ type: 'apps', apps });
  });

  // ---------- 设置 / 已读通知 ----------

  app.put('/api/settings', async (c) => {
    const input = await bodyOrThrow(c, settingsUpdateSchema);
    const settings = store.updateSettings(input);
    return c.json({ settings });
  });

  app.put('/api/read-notifs', async (c) => {
    const input = await bodyOrThrow(c, readNotifsSchema);
    const readNotifs = store.setReadNotifs(input.ids);
    return c.json({ readNotifs });
  });

  // ---------- 服务器 ----------

  app.get('/api/servers', async (c) => {
    if (!config.komariUrl) return jsonError(c, 503, '服务器监控未接入');
    if (store.getSettings().serverMonitorEnabled === false) return jsonError(c, 503, '服务器监控已关闭');
    const snapshot = await komari.getServers();
    const order = store.getServerOrder();
    const servers = orderServers(snapshot.servers, order);
    return c.json({ servers, fetchedAt: snapshot.fetchedAt, order });
  });

  // ---------- AI ----------

  function aiUnavailableMessage(): string | null {
    if (!config.magpieUrl) return 'AI 用量未接入';
    if (store.getSettings().aiUsageEnabled === false) return 'AI 用量已关闭';
    return null;
  }

  app.get('/api/ai/quotas', async (c) => {
    const unavailable = aiUnavailableMessage();
    if (unavailable) return jsonError(c, 503, unavailable);
    const snapshot = await magpie.getQuotas();
    return c.json({ providers: snapshot.providers, fetchedAt: snapshot.fetchedAt });
  });

  app.get('/api/ai/usage', async (c) => {
    const unavailable = aiUnavailableMessage();
    if (unavailable) return jsonError(c, 503, unavailable);
    const raw = c.req.query('period');
    const period: UsagePeriod = raw === undefined || raw === '' ? 'today' : (raw as UsagePeriod);
    if (period !== 'today' && period !== '7d' && period !== '30d') {
      return jsonError(c, 400, 'period 参数需为 today、7d 或 30d');
    }
    const usage = await magpie.getUsage(period);
    return c.json({ usage });
  });

  app.get('/api/ai/heatmap', async (c) => {
    const unavailable = aiUnavailableMessage();
    if (unavailable) return jsonError(c, 503, unavailable);
    const heatmap = await magpie.getHeatmap(store);
    return c.json({ heatmap });
  });

  // ---------- 数据源状态 ----------

  app.get('/api/sources/status', async (c) => {
    const statuses = await buildSourceStatuses();
    return c.json(statuses);
  });

  // ---------- API 404 ----------

  app.all('/api/*', (c) => jsonError(c, 404, '接口不存在'));
  app.all('/api', (c) => jsonError(c, 404, '接口不存在'));

  // ---------- 静态资源与 SPA ----------

  const webDist = path.resolve(config.webDist);

  async function serveFile(c: Context, filePath: string, cacheControl: string, status: 200 | 404 = 200) {
    try {
      const data = await readFile(filePath);
      return c.body(new Uint8Array(data), status, {
        'Content-Type': mimeFor(filePath),
        'Cache-Control': cacheControl,
      });
    } catch {
      return c.text('Not Found', 404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    }
  }

  function missingBuild(c: Context) {
    return c.text('前端构建产物缺失，请先执行 npm run build', 503, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    });
  }

  app.all('*', async (c) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
      return jsonError(c, 404, '资源不存在');
    }
    const url = new URL(c.req.url);
    let decoded: string;
    try {
      decoded = decodeURIComponent(url.pathname);
    } catch {
      return c.text('Bad Request', 400, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    if (decoded.includes('\0') || decoded.includes('\\')) {
      return c.text('Bad Request', 400, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    const segments = decoded.split('/');
    if (segments.some((seg) => seg === '..')) {
      return c.text('Bad Request', 400, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    if (!existsSync(webDist)) return missingBuild(c);

    const HTML_NO_CACHE = 'no-cache, no-store, must-revalidate';
    const IMMUTABLE = 'public, max-age=31536000, immutable';
    const PUBLIC_SHORT = 'public, max-age=3600';

    const serveHtml = async (name: string) => {
      const filePath = path.join(webDist, name);
      if (!existsSync(filePath)) return missingBuild(c);
      if (name === 'index.html') {
        try {
          const raw = await readFile(filePath, 'utf8');
          const html = raw.replaceAll('__HOMEPAGE_URL__', escapeHtmlAttr(config.homepageUrl));
          return c.body(html, 200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': HTML_NO_CACHE,
          });
        } catch {
          return c.text('Not Found', 404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        }
      }
      return serveFile(c, filePath, HTML_NO_CACHE);
    };

    if (decoded === '/' || decoded === '/index.html') return serveHtml('index.html');
    if (decoded === '/app' || decoded === '/app/' || decoded === '/app.html') return serveHtml('app.html');

    if (decoded.endsWith('/')) {
      return c.text('Not Found', 404, { 'Content-Type': 'text/plain; charset=utf-8' });
    }

    const rel = decoded.replace(/^\/+/, '');
    if (decoded.startsWith('/assets/')) {
      const resolved = path.resolve(webDist, rel);
      if (resolved !== webDist && !resolved.startsWith(webDist + path.sep)) {
        return c.text('Bad Request', 400, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      if (!existsSync(resolved)) {
        return c.text('Not Found', 404, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      return serveFile(c, resolved, IMMUTABLE);
    }

    const ext = path.extname(decoded);
    if (ext) {
      const resolved = path.resolve(webDist, rel);
      if (resolved !== webDist && !resolved.startsWith(webDist + path.sep)) {
        return c.text('Bad Request', 400, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      if (!existsSync(resolved)) {
        return c.text('Not Found', 404, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      return serveFile(c, resolved, PUBLIC_SHORT);
    }

    // 无扩展名未知路径：SPA 回退到控制台入口
    return serveHtml('app.html');
  });

  // ---------- 错误处理 ----------

  app.onError((err, c) => {
    if (err instanceof UpstreamError) {
      return c.json({ error: { message: err.message } }, err.status as ContentfulStatusCode);
    }
    if (err instanceof ApiError) {
      return c.json({ error: { message: err.message } }, err.status as ContentfulStatusCode);
    }
    // 仅输出错误摘要，避免泄露堆栈/请求细节
    console.error('[lianglab-dashboard] internal error:', errorMessage(err));
    return c.json({ error: { message: '服务器内部错误' } }, 500);
  });

  app.notFound((c) => {
    if (c.req.path.startsWith('/api/')) return jsonError(c, 404, '接口不存在');
    return c.text('Not Found', 404, { 'Content-Type': 'text/plain; charset=utf-8' });
  });

  return app;
}
