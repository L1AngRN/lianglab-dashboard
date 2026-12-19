import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Hono } from 'hono';
import { createApp } from '../src/app.js';
import type { AccessVerifier } from '../src/auth.js';
import { loadConfig, type Config } from '../src/config.js';
import { Store } from '../src/db.js';
import { EmailNotifier, type OutgoingMail } from '../src/email.js';
import { KomariService, type RawKomariNode, type RawKomariRecord, type RawKomariSample } from '../src/komari.js';
import { MagpieService } from '../src/magpie.js';
import { ProbeService } from '../src/probes.js';

const NOW = new Date('2026-12-18T07:35:00Z'); // 15:35 Asia/Shanghai
const GiB = 1024 ** 3;
const ONLINE_ID = 'uuid-online-0001';
const OFFLINE_ID = 'uuid-offline-0002';

const webRoot = mkdtempSync(path.join(tmpdir(), 'lianglab-web-'));
mkdirSync(path.join(webRoot, 'assets'), { recursive: true });
writeFileSync(path.join(webRoot, 'index.html'), '<!doctype html><html><body>LANDING __HOMEPAGE_URL__</body></html>');
writeFileSync(path.join(webRoot, 'app.html'), '<!doctype html><html><body>APP</body></html>');
writeFileSync(path.join(webRoot, 'assets', 'main.js'), 'console.log("ok");');
writeFileSync(path.join(webRoot, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');

process.on('exit', () => {
  try {
    rmSync(webRoot, { recursive: true, force: true });
  } catch {
    // ignore
  }
});

function komariFetch(): typeof fetch {
  const nodes: RawKomariNode[] = [
    {
      uuid: ONLINE_ID,
      name: 'Tencent-Guangzhou',
      cpu_name: 'Xeon',
      arch: 'amd64',
      cpu_cores: 4,
      os: 'Ubuntu 24.04',
      mem_total: 4 * GiB,
      disk_total: 100 * GiB,
      updated_at: '2026-12-18T07:34:59Z',
    },
    {
      uuid: OFFLINE_ID,
      name: 'Instra-Oregon',
      cpu_name: 'EPYC',
      arch: 'amd64',
      cpu_cores: 4,
      os: 'Debian 13',
      mem_total: 8 * GiB,
      disk_total: 40 * GiB,
      updated_at: '2026-10-27T14:32:14Z',
    },
  ];
  const samples: RawKomariSample[] = [
    {
      cpu: { usage: 25.5 },
      ram: { total: 4 * GiB, used: 2 * GiB },
      disk: { total: 100 * GiB, used: 50 * GiB },
      load: { load1: 0.5, load5: 0.4, load15: 0.3 },
      network: { up: 1024 ** 2, down: 0.5 * 1024 ** 2, totalUp: 10 * GiB, totalDown: 20 * GiB },
      uptime: 3600,
      updated_at: '2026-12-18T07:34:50Z',
    },
  ];
  const records: RawKomariRecord[] = [{ time: '2026-12-18T07:05:00Z', cpu: 25.5, ram: 2 * GiB, ram_total: 0 }];
  return (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/version') return new Response(JSON.stringify({ status: 'success', data: { version: '1.6.0' } }));
    if (url.pathname === '/api/nodes') return new Response(JSON.stringify({ status: 'success', data: nodes }));
    if (url.pathname === `/api/recent/${ONLINE_ID}`) return new Response(JSON.stringify({ status: 'success', data: samples }));
    if (url.pathname === `/api/recent/${OFFLINE_ID}`) return new Response(JSON.stringify({ status: 'success', data: [] }));
    if (url.pathname === '/api/records/load') {
      const uuid = url.searchParams.get('uuid');
      return new Response(JSON.stringify({ status: 'success', data: { records: uuid === ONLINE_ID ? records : [] } }));
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
}

const RAW_TODAY = {
  period: 'today',
  bucket: 'hour',
  since: '2026-12-18T00:00:00+08:00',
  calls: 5,
  errors: 0,
  input: 1000,
  output: 500,
  cache_read: 2500,
  cache_write: 0,
  reasoning: 10,
  cost: 0.5,
  series: [
    { label: '00', time: '2026-12-18T00:00:00+08:00', calls: 2, input: 400, output: 200, cache_read: 1000, cache_write: 0, cost: 0.2 },
    { label: '15', time: '2026-12-18T15:00:00+08:00', calls: 3, input: 600, output: 300, cache_read: 1500, cache_write: 0, cost: 0.3 },
  ],
  agents: [
    { id: 'claude', name: 'Claude Code', calls: 5, input: 1000, output: 500, cache_read: 2500, cache_write: 0, cost: 0.5 },
    { id: 'zero', name: 'Zero', calls: 0, input: 0, output: 0, cache_read: 0, cache_write: 0, cost: 0 },
  ],
  models: [
    { id: 'example-plan/model-x', model: 'model-x', calls: 5, input: 1000, output: 500, cache_read: 2500, cache_write: 0, cost: 0.5 },
  ],
};

const RAW_7D = {
  period: '7d',
  series: [
    { time: '2026-12-16T00:00:00+08:00', input: 2000, output: 1000, cache_read: 1000, cache_write: 0 },
    { time: '2026-12-17T00:00:00+08:00', input: 2000, output: 1000, cache_read: 1000, cache_write: 0 },
    { time: '2026-12-18T00:00:00+08:00', input: 1000, output: 500, cache_read: 2500, cache_write: 0 },
  ],
};

const RAW_ALL = {
  period: 'all',
  series: [
    { time: '2026-12-16T00:00:00+08:00', input: 2000, output: 1000, cache_read: 1000, cache_write: 0, calls: 4, errors: 0, cost: 0.4 },
    { time: '2026-12-17T00:00:00+08:00', input: 2000, output: 1000, cache_read: 1000, cache_write: 0, calls: 6, errors: 0, cost: 0.6 },
    { time: '2026-12-18T00:00:00+08:00', input: 1000, output: 500, cache_read: 2500, cache_write: 0, calls: 5, errors: 0, cost: 0.5 },
  ],
};

function magpieFetch(): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname === '/') {
      return new Response(JSON.stringify({ name: 'magpie', version: '0.1.6649', models: 7 }));
    }
    if (url.pathname === '/v1/magpie/quotas') {
      return new Response(
        JSON.stringify({
          data: [
            {
              provider: 'example-plan',
              name: 'Example Plan',
              kind: 'plan',
              windows: [
                { name: '5 hours', used: 85, remaining: 15, resetsAt: '2026-12-18T18:24:17Z' },
                { name: '7 days', used: 8, remaining: 92, resetsAt: '2026-12-21T00:00:00Z' },
                { name: 'Month', used: 13, remaining: 87 },
              ],
              readAt: '2026-12-18T23:37:07+08:00',
            },
            { provider: 'apikey', name: '按量账户', kind: 'balance', windows: [], balance: '$12.34', readAt: '2026-12-18T23:37:07+08:00' },
          ],
          object: 'list',
        }),
      );
    }
    if (url.pathname === '/v1/magpie/usage') {
      const period = url.searchParams.get('period');
      const body = period === 'today' ? RAW_TODAY : period === '7d' ? RAW_7D : period === 'all' ? RAW_ALL : period === '30d' ? RAW_7D : null;
      if (!body) return new Response('not found', { status: 404 });
      return new Response(JSON.stringify(body));
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
}

function probeFetch(): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('offline')) return new Response('', { status: 503 });
    return new Response('', { status: 200 });
  }) as typeof fetch;
}

interface SetupOptions {
  webDist?: string;
  accessEnabled?: boolean;
  verifier?: AccessVerifier;
  email?: (store: Store, config: Config) => EmailNotifier;
  komariUrl?: string;
  magpieUrl?: string;
  homepageUrl?: string;
  fetchCounts?: { komari: number; magpie: number };
}

function setup(options: SetupOptions = {}) {
  const env: NodeJS.ProcessEnv = {
    WEB_DIST: options.webDist ?? webRoot,
    KOMARI_URL: options.komariUrl ?? 'https://komari.test',
    MAGPIE_URL: options.magpieUrl ?? 'http://magpie.test',
  };
  if (options.accessEnabled) {
    env.ACCESS_TEAM_DOMAIN = 'team-name.cloudflareaccess.com';
    env.ACCESS_AUD = 'aud-tag';
  }
  if (options.homepageUrl !== undefined) env.HOMEPAGE_URL = options.homepageUrl;
  const config: Config = loadConfig(env, '/tmp/root');
  const store = new Store(':memory:');
  const komariBase = komariFetch();
  const magpieBase = magpieFetch();
  const counts = options.fetchCounts;
  const komariImpl = counts
    ? ((input: string | URL | Request, init?: RequestInit) => {
        counts.komari += 1;
        return komariBase(input, init);
      }) as typeof fetch
    : komariBase;
  const magpieImpl = counts
    ? ((input: string | URL | Request, init?: RequestInit) => {
        counts.magpie += 1;
        return magpieBase(input, init);
      }) as typeof fetch
    : magpieBase;
  const komari = new KomariService({ baseUrl: config.komariUrl, fetchImpl: komariImpl, now: () => NOW });
  const magpie = new MagpieService({ baseUrl: config.magpieUrl, fetchImpl: magpieImpl, now: () => NOW });
  const probes = new ProbeService({ fetchImpl: probeFetch(), now: () => NOW });
  const email = options.email ? options.email(store, config) : undefined;
  const app = createApp({ config, store, komari, magpie, probes, verifier: options.verifier, email, now: () => NOW });
  return { app, store, config };
}

async function call(app: Hono, method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
  const init: RequestInit = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
    (init.headers as Record<string, string>)['content-type'] = 'application/json';
  }
  const res = await app.request(url, init);
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { res, text, json: json as any };
}

test('API：健康检查、Bootstrap 与数据源状态', async () => {
  const { app } = setup();
  const health = await call(app, 'GET', '/api/health');
  assert.equal(health.res.status, 200);
  assert.equal(health.json.ok, true);
  assert.equal(health.json.name, 'LiangLab Dashboard');
  assert.equal(health.json.time, NOW.toISOString());
  assert.equal(health.res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(health.res.headers.get('x-frame-options'), 'DENY');

  const onlineCreated = await call(app, 'POST', '/api/apps', { name: '在线服务', url: 'https://online.example.com' });
  assert.equal(onlineCreated.res.status, 201);
  const offlineCreated = await call(app, 'POST', '/api/apps', { name: '离线服务', url: 'https://offline.example.com' });
  assert.equal(offlineCreated.res.status, 201);

  const boot = await call(app, 'GET', '/api/bootstrap');
  assert.equal(boot.res.status, 200);
  assert.deepEqual(boot.json.assets, []);
  assert.deepEqual(boot.json.assetOrder, []);
  assert.equal(boot.json.apps.length, 2);
  const offlineApp = boot.json.apps.find((a: any) => a.name === '离线服务');
  assert.equal(offlineApp.status, 'offline');
  const onlineApp = boot.json.apps.find((a: any) => a.name === '在线服务');
  assert.equal(onlineApp.status, 'online');
  assert.deepEqual(boot.json.settings, {
    defaultRemindDays: [7],
    notifyEnabled: true,
    serverMonitorEnabled: true,
    aiUsageEnabled: true,
  });
  assert.deepEqual(boot.json.readNotifs, []);
  assert.deepEqual(boot.json.serverOrder, []);
  assert.equal(boot.json.sources.komari.configured, true);
  assert.equal(boot.json.sources.komari.ok, true);
  assert.equal(boot.json.sources.komari.version, '1.6.0');
  assert.equal(boot.json.sources.komari.detail, '2 个节点');
  assert.equal(boot.json.sources.magpie.configured, true);
  assert.equal(boot.json.sources.magpie.ok, true);
  assert.equal(boot.json.sources.magpie.version, '0.1.6649');
  assert.equal(boot.json.sources.magpie.detail, '7 个模型');
  assert.equal(boot.json.sources.access.enabled, false);
  assert.equal(boot.json.sources.access.mode, 'open');
  assert.deepEqual(boot.json.email, { configured: false, sendHour: 9 });
  assert.equal('app' in boot.json, false);

  const status = await call(app, 'GET', '/api/sources/status');
  assert.equal(status.res.status, 200);
  assert.equal(status.json.komari.configured, true);
  assert.equal(status.json.komari.ok, true);
  assert.equal(status.json.magpie.configured, true);
  assert.equal(status.json.magpie.ok, true);
});

test('API：资产 CRUD、校验、续费与删除', async () => {
  const { app } = setup();
  const badJson = await call(app, 'POST', '/api/assets', '{not-json');
  assert.equal(badJson.res.status, 400);
  assert.ok(badJson.json.error.message);

  const missing = await call(app, 'POST', '/api/assets', { name: '', nextDate: '2026-12-20' });
  assert.equal(missing.res.status, 400);
  const unknown = await call(app, 'POST', '/api/assets', { name: 'x', nextDate: '2026-12-20', extra: 1 });
  assert.equal(unknown.res.status, 400);
  assert.match(unknown.json.error.message, /不支持的字段/);
  const badDate = await call(app, 'POST', '/api/assets', { name: 'x', nextDate: '2026-02-30' });
  assert.equal(badDate.res.status, 400);

  const created = await call(app, 'POST', '/api/assets', {
    name: '我的域名',
    nextDate: '2026-12-20',
    category: '域名',
    amount: 68.8,
    provider: '注册商',
    url: 'https://example.com',
  });
  assert.equal(created.res.status, 201);
  const asset = created.json.asset;
  assert.match(asset.id, /^a-/);
  assert.equal(asset.icon, 'globe');
  assert.deepEqual(asset.remindDays, [7]);
  assert.equal(asset.status.key, 'urgent');
  assert.equal(asset.status.tag, '紧急 · 2 天');

  const updated = await call(app, 'PUT', `/api/assets/${asset.id}`, { note: '续费备注', autoRenew: true, remindDays: [3, 7, 3] });
  assert.equal(updated.res.status, 200);
  assert.equal(updated.json.asset.note, '续费备注');
  assert.equal(updated.json.asset.autoRenew, true);
  assert.equal(updated.json.asset.name, '我的域名');
  assert.deepEqual(updated.json.asset.remindDays, [7, 3]);
  const badRemind = await call(app, 'PUT', `/api/assets/${asset.id}`, { remindDays: [3, 366] });
  assert.equal(badRemind.res.status, 400);

  const putMissing = await call(app, 'PUT', '/api/assets/a-missing', { note: 'x' });
  assert.equal(putMissing.res.status, 404);
  assert.equal(putMissing.json.error.message, '资产不存在');
  const putInvalid = await call(app, 'PUT', `/api/assets/${asset.id}`, {});
  assert.equal(putInvalid.res.status, 400);

  const renewed = await call(app, 'POST', `/api/assets/${asset.id}/renew`);
  assert.equal(renewed.res.status, 200);
  assert.equal(renewed.json.previousDate, '2026-12-20');
  assert.equal(renewed.json.asset.nextDate, '2027-01-20');
  const renewMissing = await call(app, 'POST', '/api/assets/a-missing/renew');
  assert.equal(renewMissing.res.status, 404);

  const del = await call(app, 'DELETE', `/api/assets/${asset.id}`);
  assert.equal(del.res.status, 200);
  assert.equal(del.json.ok, true);
  assert.deepEqual(del.json.assetOrder, []);
  const delMissing = await call(app, 'DELETE', `/api/assets/${asset.id}`);
  assert.equal(delMissing.res.status, 404);

  const removedReset = await call(app, 'POST', '/api/assets/reset');
  assert.equal(removedReset.res.status, 404);
});

test('API：应用服务初始为空，支持 CRUD、移动、可见槽位合并与排序', async () => {
  const { app } = setup();
  const list = await call(app, 'GET', '/api/apps');
  assert.equal(list.res.status, 200);
  assert.deepEqual(list.json.apps, []);

  const bad = await call(app, 'POST', '/api/apps', { name: 'X', url: 'not-a-url' });
  assert.equal(bad.res.status, 400);

  const first = await call(app, 'POST', '/api/apps', { name: '服务一', url: 'https://one.example.com' });
  assert.equal(first.res.status, 201);
  assert.equal(first.json.apps.length, 1);
  const second = await call(app, 'POST', '/api/apps', { name: '服务二', url: 'https://two.example.com' });
  assert.equal(second.res.status, 201);
  assert.equal(second.json.apps.length, 2);

  const created = await call(app, 'POST', '/api/apps', { name: '新服务', url: 'https://new.example.com' });
  assert.equal(created.res.status, 201);
  assert.equal(created.json.apps.length, 3);
  const createdApp = created.json.apps[2];
  assert.equal(createdApp.name, '新服务');
  assert.equal(createdApp.order, 3);
  assert.equal(createdApp.group, '其他');
  assert.equal(createdApp.icon, 'layout-grid');
  assert.equal(createdApp.tone, 'blue');
  assert.equal(createdApp.status, 'online');

  const updated = await call(app, 'PUT', `/api/apps/${createdApp.id}`, { desc: '描述', tone: 'violet', order: 1, group: '工具' });
  assert.equal(updated.res.status, 200);
  assert.equal(updated.json.apps[0].id, createdApp.id);
  assert.equal(updated.json.apps[0].desc, '描述');
  assert.equal(updated.json.apps[0].group, '工具');
  assert.equal(updated.json.apps[0].tone, 'violet');

  const moved = await call(app, 'POST', `/api/apps/${createdApp.id}/move`, { dir: 1 });
  assert.equal(moved.res.status, 200);
  assert.equal(moved.json.apps[1].id, createdApp.id);
  const badMove = await call(app, 'POST', `/api/apps/${createdApp.id}/move`, { dir: 3 });
  assert.equal(badMove.res.status, 400);
  const moveMissing = await call(app, 'POST', '/api/apps/app-missing/move', { dir: 1 });
  assert.equal(moveMissing.res.status, 404);

  // 可见槽位合并：交换前两个
  const before = (await call(app, 'GET', '/api/apps')).json.apps;
  assert.equal(before.length, 3);
  const reordered = await call(app, 'PUT', '/api/orders/apps', { ids: [before[1].id, before[0].id] });
  assert.equal(reordered.res.status, 200);
  assert.equal(reordered.json.type, 'apps');
  assert.equal(reordered.json.apps[0].id, before[1].id);
  assert.equal(reordered.json.apps[1].id, before[0].id);
  assert.equal(reordered.json.apps[2].id, before[2].id);

  const del = await call(app, 'DELETE', `/api/apps/${createdApp.id}`);
  assert.equal(del.res.status, 200);
  assert.equal(del.json.apps.length, 2);
  const delMissing = await call(app, 'DELETE', `/api/apps/${createdApp.id}`);
  assert.equal(delMissing.res.status, 404);
  const delBad = await call(app, 'DELETE', '/api/apps/app-missing');
  assert.equal(delBad.res.status, 404);
  const oldReset = await call(app, 'POST', '/api/apps/reset');
  assert.equal(oldReset.res.status, 404);
});

test('API：排序接口、设置与已读通知', async () => {
  const { app } = setup();
  const createdApp = await call(app, 'POST', '/api/apps', { name: '应用', url: 'https://app.example.com' });
  assert.equal(createdApp.res.status, 201);
  const a1 = (await call(app, 'POST', '/api/assets', { name: 'A', nextDate: '2027-03-01' })).json.asset;
  const a2 = (await call(app, 'POST', '/api/assets', { name: 'B', nextDate: '2027-01-01' })).json.asset;

  const putAssets = await call(app, 'PUT', '/api/orders/assets', { ids: [a2.id, a1.id] });
  assert.equal(putAssets.res.status, 200);
  assert.deepEqual(putAssets.json, { type: 'assets', order: [a2.id, a1.id] });
  const boot1 = await call(app, 'GET', '/api/bootstrap');
  assert.equal(boot1.json.assetOrder[0], a2.id);
  assert.equal(boot1.json.assets[0].id, a2.id);
  const delAssets = await call(app, 'DELETE', '/api/orders/assets');
  assert.deepEqual(delAssets.json, { type: 'assets', order: [] });
  const boot2 = await call(app, 'GET', '/api/bootstrap');
  assert.equal(boot2.json.assetOrder.length, 0);
  assert.equal(boot2.json.assets[0].id, a2.id); // 按到期日：B 在前

  const putServers = await call(app, 'PUT', '/api/orders/servers', { ids: [OFFLINE_ID, ONLINE_ID] });
  assert.equal(putServers.res.status, 200);
  assert.deepEqual(putServers.json, { type: 'servers', order: [OFFLINE_ID, ONLINE_ID] });
  const servers = await call(app, 'GET', '/api/servers');
  assert.equal(servers.res.status, 200);
  assert.equal(servers.json.order[0], OFFLINE_ID);
  assert.equal(servers.json.servers[0].id, OFFLINE_ID);
  assert.equal(servers.json.servers[0].online, false);
  assert.equal(servers.json.servers[0].provider, 'Instra');
  assert.equal(servers.json.servers[1].id, ONLINE_ID);
  assert.equal(servers.json.servers[1].online, true);
  assert.equal(servers.json.servers[1].cpuPct, 25.5);
  assert.equal(servers.json.servers[1].history.length, 24);
  const badServers = await call(app, 'PUT', '/api/orders/servers', { ids: 'nope' });
  assert.equal(badServers.res.status, 400);
  const delServers = await call(app, 'DELETE', '/api/orders/servers');
  assert.deepEqual(delServers.json, { type: 'servers', order: [] });

  const badSettings = await call(app, 'PUT', '/api/settings', { defaultRemindDays: [400] });
  assert.equal(badSettings.res.status, 400);
  const emptySettings = await call(app, 'PUT', '/api/settings', {});
  assert.equal(emptySettings.res.status, 400);
  const oldSettings = await call(app, 'PUT', '/api/settings', { browserNotify: true, quotaAlert: false });
  assert.equal(oldSettings.res.status, 400);
  const settings = await call(app, 'PUT', '/api/settings', { defaultRemindDays: [3, 15, 3], serverMonitorEnabled: false, aiUsageEnabled: false });
  assert.equal(settings.res.status, 200);
  assert.deepEqual(settings.json.settings, {
    defaultRemindDays: [15, 3],
    notifyEnabled: true,
    serverMonitorEnabled: false,
    aiUsageEnabled: false,
  });
  const disabledServers = await call(app, 'GET', '/api/servers');
  assert.equal(disabledServers.res.status, 503);
  assert.equal(disabledServers.json.error.message, '服务器监控已关闭');
  for (const url of ['/api/ai/quotas', '/api/ai/usage', '/api/ai/heatmap']) {
    const disabledAi = await call(app, 'GET', url);
    assert.equal(disabledAi.res.status, 503, url);
    assert.equal(disabledAi.json.error.message, 'AI 用量已关闭', url);
  }
  const reenabled = await call(app, 'PUT', '/api/settings', { serverMonitorEnabled: true, aiUsageEnabled: true });
  assert.equal(reenabled.res.status, 200);
  assert.equal(reenabled.json.settings.serverMonitorEnabled, true);
  assert.equal(reenabled.json.settings.aiUsageEnabled, true);

  const read = await call(app, 'PUT', '/api/read-notifs', { ids: ['asset:a:2027-01-01', 'asset:a:2027-01-01', 'server:x:offline'] });
  assert.equal(read.res.status, 200);
  assert.deepEqual(read.json.readNotifs, ['asset:a:2027-01-01', 'server:x:offline']);
  const badRead = await call(app, 'PUT', '/api/read-notifs', { ids: 123 });
  assert.equal(badRead.res.status, 400);

  // 触发热力图同步，确保 daily_usage 有数据
  const heatmap = await call(app, 'GET', '/api/ai/heatmap');
  assert.equal(heatmap.res.status, 200);
  assert.equal(heatmap.json.heatmap.days.length, 365);
  assert.equal(heatmap.json.heatmap.activeDays, 3);

  const removedReset = await call(app, 'POST', '/api/reset-all');
  assert.equal(removedReset.res.status, 404);
  const boot = await call(app, 'GET', '/api/bootstrap');
  assert.equal(boot.json.assets.length, 2);
  assert.equal(boot.json.apps.length, 1);
  assert.deepEqual(boot.json.settings, {
    defaultRemindDays: [15, 3],
    notifyEnabled: true,
    serverMonitorEnabled: true,
    aiUsageEnabled: true,
  });
  assert.deepEqual(boot.json.readNotifs, ['asset:a:2027-01-01', 'server:x:offline']);
});

test('API：邮件提醒状态与测试发送', async () => {
  const plain = setup();
  const boot = await call(plain.app, 'GET', '/api/bootstrap');
  assert.deepEqual(boot.json.email, { configured: false, sendHour: 9 });
  const notConfigured = await call(plain.app, 'POST', '/api/email/test');
  assert.equal(notConfigured.res.status, 400);
  assert.match(notConfigured.json.error.message, /未配置/);

  const sent: OutgoingMail[] = [];
  let failCode = '';
  const { app } = setup({
    email: (store, config) =>
      new EmailNotifier({
        config: {
          ...config.email,
          enabled: true,
          host: 'smtp.test',
          port: 465,
          secure: true,
          user: 'sender@test',
          pass: 'secret-pass',
          from: 'sender@test',
          to: ['me@test'],
          sendHour: 8,
        },
        store,
        sender: {
          async send(mail) {
            if (failCode) throw Object.assign(new Error('secret-pass login failed'), { code: failCode });
            sent.push(mail);
          },
        },
        now: () => NOW,
      }),
  });

  const bootEnabled = await call(app, 'GET', '/api/bootstrap');
  assert.deepEqual(bootEnabled.json.email, { configured: true, sendHour: 8 });
  const ok = await call(app, 'POST', '/api/email/test');
  assert.equal(ok.res.status, 200);
  assert.deepEqual(ok.json, { ok: true });
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.subject, '[LiangLab Dashboard] 邮件提醒测试');
  assert.deepEqual(sent[0]?.to, ['me@test']);

  failCode = 'EAUTH';
  const failed = await call(app, 'POST', '/api/email/test');
  assert.equal(failed.res.status, 502);
  assert.equal(failed.json.error.message, 'SMTP 认证失败，请检查账号与授权码');
  assert.ok(!failed.text.includes('secret-pass'));
  assert.ok(!failed.text.includes('sender@test'));
});

test('API：未配置 Komari / Magpie 时保持关闭', async () => {
  const { app } = setup({ komariUrl: '', magpieUrl: '' });
  const boot = await call(app, 'GET', '/api/bootstrap');
  assert.equal(boot.res.status, 200);
  assert.equal(boot.json.sources.komari.configured, false);
  assert.equal(boot.json.sources.komari.ok, false);
  assert.equal(boot.json.sources.komari.url, '');
  assert.equal(boot.json.sources.komari.error, null);
  assert.equal(boot.json.sources.magpie.configured, false);
  assert.equal(boot.json.sources.magpie.ok, false);
  assert.equal(boot.json.sources.magpie.url, '');
  assert.equal(boot.json.sources.magpie.error, null);
  assert.equal(boot.json.settings.serverMonitorEnabled, true);
  assert.equal(boot.json.settings.aiUsageEnabled, true);

  const status = await call(app, 'GET', '/api/sources/status');
  assert.equal(status.res.status, 200);
  assert.equal(status.json.komari.configured, false);
  assert.equal(status.json.magpie.configured, false);

  const servers = await call(app, 'GET', '/api/servers');
  assert.equal(servers.res.status, 503);
  assert.equal(servers.json.error.message, '服务器监控未接入');
  for (const url of ['/api/ai/quotas', '/api/ai/usage', '/api/ai/heatmap']) {
    const ai = await call(app, 'GET', url);
    assert.equal(ai.res.status, 503, url);
    assert.equal(ai.json.error.message, 'AI 用量未接入', url);
  }
});

test('API：页面功能关闭后不再探测对应数据源', async () => {
  const fetchCounts = { komari: 0, magpie: 0 };
  const { app } = setup({ fetchCounts });
  const off = await call(app, 'PUT', '/api/settings', { serverMonitorEnabled: false, aiUsageEnabled: false });
  assert.equal(off.res.status, 200);

  const boot = await call(app, 'GET', '/api/bootstrap');
  assert.equal(boot.res.status, 200);
  assert.equal(boot.json.sources.komari.configured, true);
  assert.equal(boot.json.sources.magpie.configured, true);

  const status = await call(app, 'GET', '/api/sources/status');
  assert.equal(status.res.status, 200);
  assert.equal(status.json.komari.configured, true);
  assert.equal(status.json.magpie.configured, true);
  assert.equal(fetchCounts.komari, 0);
  assert.equal(fetchCounts.magpie, 0);

  // 只重新开启服务器监控时，仅探测 Komari，不探测仍关闭的 Magpie
  const half = await call(app, 'PUT', '/api/settings', { serverMonitorEnabled: true });
  assert.equal(half.res.status, 200);
  const status2 = await call(app, 'GET', '/api/sources/status');
  assert.equal(status2.res.status, 200);
  assert.equal(status2.json.komari.ok, true);
  assert.equal(status2.json.komari.version, '1.6.0');
  assert.ok(fetchCounts.komari > 0);
  assert.equal(fetchCounts.magpie, 0);
});

test('API：Magpie 额度、用量与参数校验', async () => {
  const { app } = setup();
  const quotas = await call(app, 'GET', '/api/ai/quotas');
  assert.equal(quotas.res.status, 200);
  assert.equal(quotas.json.providers.length, 2);
  assert.equal(quotas.json.providers[0].kind, 'plan');
  assert.equal(quotas.json.providers[0].windows[0].label, '5 小时额度');
  assert.equal(quotas.json.providers[0].windows[2].resetsAt, null);
  assert.equal(quotas.json.providers[1].kind, 'balance');
  assert.equal(quotas.json.providers[1].balance, '$12.34');
  assert.equal(quotas.json.fetchedAt, NOW.toISOString());

  const today = await call(app, 'GET', '/api/ai/usage?period=today');
  assert.equal(today.res.status, 200);
  assert.equal(today.json.usage.range, 'today');
  assert.equal(today.json.usage.total, 4000);
  assert.equal(today.json.usage.agents.length, 1);
  assert.equal(today.json.usage.compare.days, 2);
  assert.equal(today.json.usage.compare.avg, 4000);
  assert.equal(today.json.usage.compare.deltaPct, 0);

  const defaultPeriod = await call(app, 'GET', '/api/ai/usage');
  assert.equal(defaultPeriod.res.status, 200);
  assert.equal(defaultPeriod.json.usage.range, 'today');

  const d30 = await call(app, 'GET', '/api/ai/usage?period=30d');
  assert.equal(d30.res.status, 200);
  assert.equal(d30.json.usage.range, '30d');
  assert.equal(d30.json.usage.compare, null);

  const bad = await call(app, 'GET', '/api/ai/usage?period=all');
  assert.equal(bad.res.status, 400);
  assert.ok(bad.json.error.message.includes('period'));
  const bad2 = await call(app, 'GET', '/api/ai/usage?period=year');
  assert.equal(bad2.res.status, 400);
});

test('API：未知接口与错误格式', async () => {
  const { app } = setup();
  const unknownGet = await call(app, 'GET', '/api/unknown');
  assert.equal(unknownGet.res.status, 404);
  assert.equal(unknownGet.json.error.message, '接口不存在');
  const unknownPost = await call(app, 'POST', '/api/unknown', { a: 1 });
  assert.equal(unknownPost.res.status, 404);
  assert.equal(unknownPost.json.error.message, '接口不存在');
  const unknownPut = await call(app, 'PUT', '/api/nope', {});
  assert.equal(unknownPut.res.status, 404);
  assert.equal(unknownPut.res.headers.get('x-content-type-options'), 'nosniff');
});

test('API：静态资源、SPA 回退、缓存头、穿越防护与构建缺失 503', async () => {
  const { app } = setup();
  const root = await call(app, 'GET', '/');
  assert.equal(root.res.status, 200);
  assert.equal(root.text, '<!doctype html><html><body>LANDING </body></html>');
  assert.match(root.res.headers.get('content-type') ?? '', /text\/html/);
  assert.match(root.res.headers.get('cache-control') ?? '', /no-cache/);
  assert.equal(root.res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(root.res.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(root.res.headers.get('x-frame-options'), 'DENY');

  const withHomepage = setup({ homepageUrl: 'https://me.example.com/path/?a=1&b=2' });
  const homePage = await call(withHomepage.app, 'GET', '/');
  assert.equal(homePage.text, '<!doctype html><html><body>LANDING https://me.example.com/path/?a=1&amp;b=2</body></html>');

  for (const p of ['/app', '/app/', '/app.html', '/dashboard', '/some/nested/path']) {
    const r = await call(app, 'GET', p);
    assert.equal(r.res.status, 200, p);
    assert.equal(r.text, '<!doctype html><html><body>APP</body></html>', p);
    assert.match(r.res.headers.get('cache-control') ?? '', /no-cache/, p);
  }

  const js = await call(app, 'GET', '/assets/main.js');
  assert.equal(js.res.status, 200);
  assert.equal(js.text, 'console.log("ok");');
  assert.match(js.res.headers.get('content-type') ?? '', /text\/javascript/);
  assert.match(js.res.headers.get('cache-control') ?? '', /immutable/);

  const svg = await call(app, 'GET', '/favicon.svg');
  assert.equal(svg.res.status, 200);
  assert.match(svg.res.headers.get('content-type') ?? '', /image\/svg\+xml/);
  assert.match(svg.res.headers.get('cache-control') ?? '', /max-age=3600/);

  assert.equal((await call(app, 'GET', '/assets/missing.js')).res.status, 404);
  assert.equal((await call(app, 'GET', '/missing.txt')).res.status, 404);
  // URL 解析器会把 /assets/%2e%2e/ 规范化为 /index.html（无法逃出 webDist，安全）；编码斜杠保留的穿越被拒绝
  assert.equal((await call(app, 'GET', '/assets/%2e%2e%2findex.html')).res.status, 400);
  assert.equal((await call(app, 'GET', '/assets/..%2findex.html')).res.status, 400);
  assert.equal((await call(app, 'GET', '/assets/..%2f..%2fpackage.json')).res.status, 400);
  assert.equal((await call(app, 'GET', '/%00/test')).res.status, 400);

  const missing = setup({ webDist: path.join(webRoot, 'does-not-exist') });
  for (const p of ['/', '/app', '/dashboard']) {
    const r = await call(missing.app, 'GET', p);
    assert.equal(r.res.status, 503, p);
    assert.match(r.text, /构建产物/);
  }
});

test('API：请求体大小限制 413', async () => {
  const { app } = setup();
  const huge = JSON.stringify({ name: 'x'.repeat(300 * 1024), nextDate: '2027-01-01' });
  const res = await call(app, 'POST', '/api/assets', huge);
  assert.equal(res.res.status, 413);
  assert.equal(res.json.error.message, '请求体过大');
});

test('API：Access 启用时 JWT 校验（health 免鉴权）', async () => {
  const verifier: AccessVerifier = {
    async verify(token: string) {
      return token === 'good-token' ? { sub: 'user-1', email: 'me@example.com' } : null;
    },
  };
  const { app } = setup({ accessEnabled: true, verifier });

  const health = await call(app, 'GET', '/api/health');
  assert.equal(health.res.status, 200);

  const noToken = await call(app, 'GET', '/api/bootstrap');
  assert.equal(noToken.res.status, 401);
  assert.ok(noToken.json.error.message);

  const badToken = await call(app, 'GET', '/api/bootstrap', undefined, { 'cf-access-jwt-assertion': 'bad-token' });
  assert.equal(badToken.res.status, 401);

  const goodHeader = await call(app, 'GET', '/api/bootstrap', undefined, { 'cf-access-jwt-assertion': 'good-token' });
  assert.equal(goodHeader.res.status, 200);
  assert.deepEqual(goodHeader.json.apps, []);

  const goodCookie = await call(app, 'GET', '/api/bootstrap', undefined, { cookie: 'foo=1; CF_Authorization=good-token' });
  assert.equal(goodCookie.res.status, 200);

  const badCookie = await call(app, 'POST', '/api/assets', { name: 'x', nextDate: '2027-01-01' }, { cookie: 'CF_Authorization=bad' });
  assert.equal(badCookie.res.status, 401);

  const pageNoToken = await call(app, 'GET', '/');
  assert.equal(pageNoToken.res.status, 401);
  const appNoToken = await call(app, 'GET', '/app');
  assert.equal(appNoToken.res.status, 401);
  const pageWithToken = await call(app, 'GET', '/', undefined, { cookie: 'CF_Authorization=good-token' });
  assert.equal(pageWithToken.res.status, 200);
  assert.ok(pageWithToken.text.includes('LANDING'));
});

test('API：Access 启用时写操作做同源校验（CSRF 防护）', async () => {
  const verifier: AccessVerifier = {
    async verify(token: string) {
      return token === 'good-token' ? { sub: 'user-1', email: 'me@example.com' } : null;
    },
  };
  const { app, store } = setup({ accessEnabled: true, verifier });
  const auth = { 'cf-access-jwt-assertion': 'good-token' };

  // 同源写请求正常通过
  const sameOrigin = await call(app, 'PUT', '/api/settings', { notifyEnabled: false }, { ...auth, 'sec-fetch-site': 'same-origin' });
  assert.equal(sameOrigin.res.status, 200);
  assert.equal(store.getSettings().notifyEnabled, false);

  // 跨站与同站不同源的写请求返回 403，且不修改数据
  const crossSite = await call(app, 'PUT', '/api/settings', { notifyEnabled: true }, { ...auth, 'sec-fetch-site': 'cross-site' });
  assert.equal(crossSite.res.status, 403);
  assert.ok(crossSite.json.error.message);
  assert.equal(store.getSettings().notifyEnabled, false);

  // 跨站简单 POST（无 body，依赖 Cookie 鉴权）同样被拒绝
  const crossPost = await call(app, 'POST', '/api/email/test', undefined, {
    cookie: 'CF_Authorization=good-token',
    'sec-fetch-site': 'cross-site',
  });
  assert.equal(crossPost.res.status, 403);

  const sameSite = await call(app, 'POST', '/api/email/test', undefined, {
    cookie: 'CF_Authorization=good-token',
    'sec-fetch-site': 'same-site',
  });
  assert.equal(sameSite.res.status, 403);

  // 无 Sec-Fetch-Site 时回退比较 Origin 与 Host
  const badOrigin = await call(app, 'POST', '/api/email/test', undefined, { ...auth, origin: 'https://evil.example' });
  assert.equal(badOrigin.res.status, 403);
  const nullOrigin = await call(app, 'POST', '/api/email/test', undefined, { ...auth, origin: 'null' });
  assert.equal(nullOrigin.res.status, 403);
  const goodOrigin = await call(app, 'PUT', '/api/settings', { notifyEnabled: true }, { ...auth, origin: 'http://localhost' });
  assert.equal(goodOrigin.res.status, 200);

  // 命令行客户端不带来源头仍可调用
  const cli = await call(app, 'PUT', '/api/settings', { notifyEnabled: false }, auth);
  assert.equal(cli.res.status, 200);

  // 读取请求不受影响
  const crossGet = await call(app, 'GET', '/api/bootstrap', undefined, { ...auth, 'sec-fetch-site': 'cross-site' });
  assert.equal(crossGet.res.status, 200);
});
