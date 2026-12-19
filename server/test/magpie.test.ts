import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/db.js';
import {
  MagpieService,
  computeCompare,
  mapWindowLabel,
  normalizeProvider,
  normalizeQuotas,
  normalizeUsage,
  normalizeWindow,
  totalTokens,
  windowKey,
  type RawUsage,
} from '../src/magpie.js';

test('mapWindowLabel 窗口名映射与未知保留', () => {
  assert.equal(mapWindowLabel('5 hours'), '5 小时额度');
  assert.equal(mapWindowLabel('7 days'), '每周额度');
  assert.equal(mapWindowLabel('Month'), '每月额度');
  assert.equal(mapWindowLabel('Daily'), 'Daily');
  assert.equal(mapWindowLabel(''), '额度');
});

test('windowKey 未知窗口生成可区分的稳定 key', () => {
  assert.equal(windowKey('5 hours'), '5h');
  assert.equal(windowKey('7 days'), '7d');
  assert.equal(windowKey('Month'), 'month');
  const daily = windowKey('每日额度');
  const extra = windowKey('每周额外');
  assert.ok(daily.length > 0 && extra.length > 0);
  assert.notEqual(daily, extra);
  assert.equal(daily, windowKey('每日额度'));
  assert.equal(windowKey(''), 'window');
});

test('normalizeWindow / normalizeProvider 通用结构', () => {
  const w = normalizeWindow({ name: '5 hours', used: 82.34, remaining: 17.66, resetsAt: '2026-12-18T18:24:17Z' });
  assert.equal(w.label, '5 小时额度');
  assert.equal(w.key, '5h');
  assert.equal(w.used, 82.3);
  assert.equal(w.remaining, 17.7);
  assert.equal(w.resetsAt, '2026-12-18T18:24:17Z');

  const noReset = normalizeWindow({ name: 'custom slot', used: 120 });
  assert.equal(noReset.resetsAt, null);
  assert.equal(noReset.used, 100);
  assert.equal(noReset.remaining, 0);
  assert.equal(noReset.label, 'custom slot');

  const plan = normalizeProvider({ provider: 'p1', name: 'Plan One', kind: 'plan', windows: [{ name: 'Month', used: 10 }] });
  assert.equal(plan.id, 'p1');
  assert.equal(plan.kind, 'plan');
  assert.equal(plan.windows.length, 1);

  const bal = normalizeProvider({ provider: 'apikey', name: '余额账户', kind: 'balance', balance: '$12.34', windows: [] });
  assert.equal(bal.kind, 'balance');
  assert.equal(bal.balance, '$12.34');

  const providers = normalizeQuotas([
    { provider: 'a', name: 'A', kind: 'plan', windows: [] },
    { provider: 'b', name: 'B', kind: 'balance', windows: [], balance: 12.5 },
  ]);
  assert.equal(providers.length, 2);
  assert.equal(providers[1]?.balance, '12.5');
  assert.deepEqual(normalizeQuotas(null), []);
});

test('totalTokens 为四项之和（不含 reasoning）', () => {
  assert.equal(totalTokens({ input: 10, output: 20, cache_read: 30, cache_write: 40 } as RawUsage), 100);
  assert.equal(totalTokens({}), 0);
});

const RAW_TODAY: RawUsage = {
  period: 'today',
  bucket: 'hour',
  since: '2026-12-18T00:00:00+08:00',
  calls: 12,
  errors: 1,
  input: 100,
  output: 200,
  cache_read: 300,
  cache_write: 50,
  reasoning: 30,
  cost: 1.25,
  series: [
    { label: '00', time: '2026-12-18T00:00:00+08:00', calls: 2, errors: 0, input: 10, output: 20, cache_read: 30, cache_write: 5, cost: 0.1 },
    { label: '01', time: '2026-12-18T01:00:00+08:00', calls: 10, errors: 1, input: 90, output: 180, cache_read: 270, cache_write: 45, cost: 1.15 },
  ],
  agents: [
    { id: 'zero', name: 'Zero Agent', calls: 1, input: 0, output: 0, cache_read: 0, cache_write: 0 },
    { id: 'b', name: 'Beta', calls: 2, input: 100, output: 0, cache_read: 0, cache_write: 0 },
    { id: 'a', name: 'Alpha', calls: 3, input: 100, output: 100, cache_read: 50, cache_write: 0 },
  ],
  models: [
    { id: 'p/m1', model: 'm1', calls: 4, input: 10, output: 10, cache_read: 0, cache_write: 0 },
    { id: 'p/m0', model: 'm0', calls: 1, input: 0, output: 0, cache_read: 0, cache_write: 0 },
    { id: 'p/m2', model: 'm2', calls: 5, input: 1000, output: 0, cache_read: 0, cache_write: 0 },
  ],
};

test('normalizeUsage 总量、序列、Agent/模型排序过滤', () => {
  const view = normalizeUsage(RAW_TODAY, { range: 'today', raw7d: { series: [] }, today: '2026-12-18' });
  assert.equal(view.range, 'today');
  assert.equal(view.period, 'today');
  assert.equal(view.since, '2026-12-18T00:00:00+08:00');
  assert.equal(view.total, 650);
  assert.equal(view.input, 100);
  assert.equal(view.output, 200);
  assert.equal(view.cacheRead, 300);
  assert.equal(view.cacheWrite, 50);
  assert.equal(view.reasoning, 30);
  assert.equal(view.calls, 12);
  assert.equal(view.errors, 1);
  assert.equal(view.cost, 1.25);
  assert.equal(view.series.length, 2);
  assert.equal(view.series[0]?.value, 65);
  assert.equal(view.series[1]?.value, 585);
  assert.equal(view.series[1]?.cacheRead, 270);
  assert.equal(view.agents.length, 2);
  assert.deepEqual(
    view.agents.map((a) => [a.name, a.value]),
    [
      ['Alpha', 250],
      ['Beta', 100],
    ],
  );
  assert.equal(view.models.length, 2);
  assert.equal(view.models[0]?.name, 'm2');
  assert.equal(view.models[0]?.value, 1000);
  assert.equal(view.models[1]?.value, 20);
  assert.equal(view.compare, null);
});

test('normalizeUsage 空数组与缺省字段容错', () => {
  const view = normalizeUsage({}, { range: '30d' });
  assert.equal(view.total, 0);
  assert.deepEqual(view.series, []);
  assert.deepEqual(view.agents, []);
  assert.deepEqual(view.models, []);
  assert.equal(view.compare, null);
  assert.equal(view.period, '30d');
  assert.equal(view.since, null);
});

test('computeCompare 仅统计早于今天的活跃日', () => {
  const raw7d: RawUsage = {
    series: [
      { time: '2026-12-12T00:00:00+08:00', input: 0, output: 0, cache_read: 0, cache_write: 0 },
      { time: '2026-12-13T00:00:00+08:00', input: 0, output: 0, cache_read: 0, cache_write: 0 },
      { time: '2026-12-16T00:00:00+08:00', input: 60, output: 40, cache_read: 0, cache_write: 0 },
      { time: '2026-12-17T00:00:00+08:00', input: 200, output: 100, cache_read: 0, cache_write: 0 },
      { time: '2026-12-18T00:00:00+08:00', input: 9999, output: 0, cache_read: 0, cache_write: 0 },
    ],
  };
  const cmp = computeCompare(600, raw7d, '2026-12-18');
  assert.deepEqual(cmp, { days: 2, avg: 200, deltaPct: 200 });
  const neg = computeCompare(100, raw7d, '2026-12-18');
  assert.deepEqual(neg, { days: 2, avg: 200, deltaPct: -50 });
  const none = computeCompare(100, { series: [{ time: '2026-12-18T00:00:00+08:00', input: 500 }] }, '2026-12-18');
  assert.equal(none, null);
});

function makeMagpieFetch(handlers: {
  root?: unknown;
  quotas?: unknown;
  usage?: Record<string, unknown>;
  calls?: string[];
}): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    handlers.calls?.push(url.pathname + url.search);
    if (url.pathname === '/') {
      return new Response(JSON.stringify(handlers.root ?? { name: 'magpie', version: '0.1.6649', models: 7 }), { status: 200 });
    }
    if (url.pathname === '/v1/magpie/quotas') {
      return new Response(JSON.stringify(handlers.quotas ?? { data: [], object: 'list' }), { status: 200 });
    }
    if (url.pathname === '/v1/magpie/usage') {
      const period = url.searchParams.get('period') ?? '';
      const body = handlers.usage?.[period];
      if (body === undefined) return new Response('not found', { status: 404 });
      return new Response(JSON.stringify(body), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
}

test('MagpieService 缓存、today 拉取 7d 对比与错误', async () => {
  let nowMs = new Date('2026-12-18T07:35:00Z').getTime();
  const calls: string[] = [];
  const usageAll: Record<string, unknown> = {
    today: RAW_TODAY,
    '7d': { period: '7d', series: [{ time: '2026-12-17T00:00:00+08:00', input: 600, output: 0 }] },
    '30d': { period: '30d', input: 1, output: 2, cache_read: 3, cache_write: 4 },
  };
  const fetchImpl = makeMagpieFetch({
    quotas: { data: [{ provider: 'example-plan', name: 'Example Plan', kind: 'plan', windows: [{ name: '5 hours', used: 50, remaining: 50 }] }] },
    usage: usageAll,
    calls,
  });
  const svc = new MagpieService({ baseUrl: 'http://magpie.test', fetchImpl, now: () => new Date(nowMs) });

  const root = await svc.getRoot();
  assert.deepEqual(root, { name: 'magpie', version: '0.1.6649', models: 7 });
  await svc.getRoot();
  assert.equal(calls.filter((c) => c === '/').length, 1);

  const q1 = await svc.getQuotas();
  assert.equal(q1.providers.length, 1);
  assert.equal(q1.providers[0]?.windows[0]?.label, '5 小时额度');
  const quotaCalls = calls.filter((c) => c === '/v1/magpie/quotas').length;
  assert.equal(quotaCalls, 1);
  nowMs += 3000;
  await svc.getQuotas();
  assert.equal(calls.filter((c) => c === '/v1/magpie/quotas').length, 1);
  nowMs += 3000;
  await svc.getQuotas();
  assert.equal(calls.filter((c) => c === '/v1/magpie/quotas').length, 2);

  nowMs = new Date('2026-12-18T07:35:00Z').getTime();
  const today = await svc.getUsage('today');
  assert.equal(today.total, 650);
  assert.deepEqual(today.compare, { days: 1, avg: 600, deltaPct: 8.3 });
  const todayReq = calls.filter((c) => c.includes('period=today')).length;
  const sevenReq = calls.filter((c) => c.includes('period=7d')).length;
  assert.equal(todayReq, 1);
  assert.equal(sevenReq, 1);
  await svc.getUsage('today');
  assert.equal(calls.filter((c) => c.includes('period=today')).length, 1);

  const d30 = await svc.getUsage('30d');
  assert.equal(d30.total, 10);
  assert.equal(d30.compare, null);

  const failing = new MagpieService({
    baseUrl: 'http://magpie.test',
    fetchImpl: (async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname === '/') return new Response(JSON.stringify({ name: 'magpie', version: '0.1.6649', models: 0 }));
      return new Response('not found', { status: 404 });
    }) as typeof fetch,
    now: () => new Date(nowMs),
  });
  await assert.rejects(() => failing.getQuotas(), /HTTP 404/);
  await assert.rejects(() => failing.getUsage('30d'), /HTTP 404/);
});

test('MagpieService 同步每日用量到 SQLite 并生成热力图', async () => {
  let nowMs = new Date('2026-12-18T07:35:00Z').getTime();
  const calls: string[] = [];
  const usageAll = {
    period: 'all',
    series: [
      { time: '2026-12-16T00:00:00+08:00', input: 50, output: 50, cache_read: 0, cache_write: 0, calls: 2, errors: 0, cost: 0.1 },
      { time: '2026-12-17T00:00:00+08:00', input: 100, output: 100, cache_read: 100, cache_write: 0, reasoning: 10, calls: 5, errors: 1, cost: 0.2 },
      { time: '2026-12-18T00:00:00+08:00', input: 0, output: 0, cache_read: 0, cache_write: 0, calls: 1 },
    ],
  };
  const fetchImpl = makeMagpieFetch({ usage: { all: usageAll }, calls });
  const svc = new MagpieService({ baseUrl: 'http://magpie.test', fetchImpl, now: () => new Date(nowMs) });
  const store = new Store(':memory:');

  const synced = await svc.syncDailyUsage(store);
  assert.equal(synced, true);
  assert.equal(store.getDailyUsageRange('2026-12-01', '2026-12-31').length, 3);
  const rows = store.getDailyUsageRange('2026-12-16', '2026-12-17');
  assert.equal(rows[0]?.input, 50);
  assert.equal(rows[1]?.cacheRead, 100);
  assert.equal(rows[1]?.calls, 5);
  assert.equal(rows[1]?.errors, 1);

  // 60 秒节流
  const allCalls = () => calls.filter((c) => c.includes('period=all')).length;
  assert.equal(allCalls(), 1);
  assert.equal(await svc.syncDailyUsage(store), false);
  assert.equal(allCalls(), 1);
  nowMs += 59_000;
  assert.equal(await svc.syncDailyUsage(store), false);
  nowMs += 2000;
  assert.equal(await svc.syncDailyUsage(store), true);
  assert.equal(allCalls(), 2);
  assert.equal(await svc.syncDailyUsage(store, { force: true }), true);

  const heatmap = await svc.getHeatmap(store);
  assert.equal(heatmap.days.length, 365);
  assert.equal(heatmap.days[heatmap.days.length - 1]?.date, '2026-12-18');
  assert.equal(heatmap.days[heatmap.days.length - 1]?.value, 0);
  assert.equal(heatmap.activeDays, 2);
  assert.equal(heatmap.avgActive, 200);
  assert.equal(heatmap.peak, 300);
  assert.equal(typeof heatmap.syncedAt, 'string');
  const day17 = heatmap.days.find((d) => d.date === '2026-12-17');
  assert.equal(day17?.value, 300);

  // 同步失败但已有本地数据时降级返回
  const failing = new MagpieService({
    baseUrl: 'http://magpie.test',
    fetchImpl: (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch,
    now: () => new Date(nowMs + 120_000),
  });
  const degraded = await failing.getHeatmap(store);
  assert.equal(degraded.activeDays, 2);
  store.close();
});

test('getHeatmap 无本地数据且同步失败时抛出错误', async () => {
  const store = new Store(':memory:');
  const failing = new MagpieService({
    baseUrl: 'http://magpie.test',
    fetchImpl: (async () => new Response('x', { status: 500 })) as typeof fetch,
    now: () => new Date('2026-12-18T07:35:00Z'),
  });
  await assert.rejects(() => failing.getHeatmap(store), /HTTP 500/);
  store.close();
});
