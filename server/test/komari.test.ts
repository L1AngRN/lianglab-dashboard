import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHistory,
  isSampleOnline,
  nodeIdentity,
  normalizeArch,
  normalizeNode,
  pickLatestSample,
  KomariService,
  type RawKomariNode,
  type RawKomariRecord,
  type RawKomariSample,
} from '../src/komari.js';

const GiB = 1024 ** 3;
const NOW = new Date('2026-12-18T07:35:00Z'); // 15:35 Asia/Shanghai

function makeNode(overrides: Partial<RawKomariNode> = {}): RawKomariNode {
  return {
    uuid: 'node-1',
    name: 'Tencent-Guangzhou',
    cpu_name: 'Xeon',
    arch: 'amd64',
    cpu_cores: 4,
    os: 'Ubuntu 24.04',
    mem_total: 4 * GiB,
    disk_total: 100 * GiB,
    updated_at: '2026-12-18T07:35:00Z',
    ...overrides,
  };
}

function makeSample(overrides: Partial<RawKomariSample> = {}): RawKomariSample {
  return {
    cpu: { usage: 30.456 },
    ram: { total: 4 * GiB, used: 2 * GiB },
    disk: { total: 100 * GiB, used: 60 * GiB },
    load: { load1: 0.421, load5: 0.38, load15: 0.311 },
    network: { up: 1.5 * 1024 ** 2, down: 0.003 * 1024 ** 2, totalUp: 2.5 * GiB, totalDown: 1.234 * GiB },
    uptime: 90061,
    updated_at: '2026-12-18T07:34:57Z',
    ...overrides,
  };
}

test('nodeIdentity 集中映射服务商/地区/国家码与未知回退', () => {
  assert.deepEqual(nodeIdentity('Oracle-SanJose'), { provider: 'Oracle Cloud', region: '美国 · 圣何塞', countryCode: 'us' });
  assert.deepEqual(nodeIdentity('Tencent-Guangzhou'), { provider: '腾讯云', region: '中国 · 广州', countryCode: 'cn' });
  assert.deepEqual(nodeIdentity('Aliyun-US-SV'), { provider: '阿里云', region: '美国 · 硅谷', countryCode: 'us' });
  assert.deepEqual(nodeIdentity('US-SV'), { provider: '阿里云', region: '美国 · 硅谷', countryCode: 'us' });
  assert.deepEqual(nodeIdentity('Aliyun US SV'), { provider: '阿里云', region: '美国 · 硅谷', countryCode: 'us' });
  assert.deepEqual(nodeIdentity('Aliyun-KR'), { provider: '阿里云', region: '韩国', countryCode: 'kr' });
  assert.deepEqual(nodeIdentity('KR'), { provider: '阿里云', region: '韩国', countryCode: 'kr' });
  assert.deepEqual(nodeIdentity('Azure-Indonesia'), { provider: 'Microsoft Azure', region: '印度尼西亚', countryCode: 'id' });
  assert.deepEqual(nodeIdentity('Baidu-BeiJing'), { provider: '百度云', region: '中国 · 北京', countryCode: 'cn' });
  assert.deepEqual(nodeIdentity('Instra-Oregon'), { provider: 'Instra', region: '美国 · 俄勒冈', countryCode: 'us' });
  assert.deepEqual(nodeIdentity('MyHost-Tokyo'), { provider: 'MyHost', region: 'Tokyo', countryCode: '' });
  assert.equal(nodeIdentity('').provider, '未知服务商');
});

test('normalizeArch 架构映射', () => {
  assert.equal(normalizeArch('amd64'), 'x86_64');
  assert.equal(normalizeArch('arm64'), 'ARM64');
  assert.equal(normalizeArch('aarch64'), 'ARM64');
  assert.equal(normalizeArch('riscv64'), 'riscv64');
  assert.equal(normalizeArch(undefined), '未知');
});

test('pickLatestSample 按 updated_at 取最新（不依赖数组顺序）', () => {
  const older = makeSample({ updated_at: '2026-12-18T07:34:00Z', cpu: { usage: 10 } });
  const newer = makeSample({ updated_at: '2026-12-18T07:35:00Z', cpu: { usage: 20 } });
  assert.equal(pickLatestSample([older, newer])?.cpu?.usage, 20);
  assert.equal(pickLatestSample([newer, older])?.cpu?.usage, 20);
  assert.equal(pickLatestSample([]), undefined);
  assert.equal(pickLatestSample([]), undefined);
});

test('isSampleOnline 以 180 秒为界', () => {
  assert.equal(isSampleOnline(makeSample({ updated_at: '2026-12-18T07:34:59.999Z' }), NOW), true);
  assert.equal(isSampleOnline(makeSample({ updated_at: '2026-12-18T07:32:00Z' }), NOW), false);
  assert.equal(isSampleOnline(makeSample({ updated_at: '2026-12-18T07:32:00.001Z' }), NOW), true);
  assert.equal(isSampleOnline(undefined, NOW), false);
});

test('normalizeNode 在线节点单位换算与字段', () => {
  const node = makeNode();
  const result = normalizeNode(node, [makeSample()], [], { now: NOW });
  assert.equal(result.online, true);
  assert.equal(result.provider, '腾讯云');
  assert.equal(result.region, '中国 · 广州');
  assert.equal(result.countryCode, 'cn');
  assert.equal(result.os, 'Ubuntu 24.04');
  assert.equal(result.arch, 'x86_64');
  assert.equal(result.vcpu, 4);
  assert.equal(result.cpuPct, 30.5);
  assert.equal(result.memUsed, 2);
  assert.equal(result.memTotal, 4);
  assert.equal(result.memPct, 50);
  assert.equal(result.diskUsed, 60);
  assert.equal(result.diskTotal, 100);
  assert.equal(result.diskPct, 60);
  assert.deepEqual(result.load, [0.42, 0.38, 0.31]);
  assert.equal(result.netUp, 1.5);
  assert.equal(result.netDown, 0.003);
  assert.equal(result.trafficIn, 1.23);
  assert.equal(result.trafficOut, 2.5);
  assert.equal(result.uptimeSeconds, 90061);
  assert.equal(result.lastSeen, '2026-12-18T07:34:57Z');
  assert.deepEqual(result.history, []);
});

test('normalizeNode 离线节点：指标为 null、history 为空、lastSeen 回退节点时间', () => {
  const node = makeNode({ updated_at: '2026-10-27T14:32:14Z', mem_total: 8 * GiB });
  const result = normalizeNode(node, [], [], { now: NOW });
  assert.equal(result.online, false);
  assert.equal(result.lastSeen, '2026-10-27T14:32:14Z');
  assert.equal(result.cpuPct, null);
  assert.equal(result.memUsed, null);
  assert.equal(result.memPct, null);
  assert.equal(result.diskUsed, null);
  assert.equal(result.diskPct, null);
  assert.equal(result.load, null);
  assert.equal(result.netUp, null);
  assert.equal(result.netDown, null);
  assert.equal(result.trafficIn, null);
  assert.equal(result.trafficOut, null);
  assert.equal(result.uptimeSeconds, null);
  assert.deepEqual(result.history, []);
  assert.equal(result.memTotal, 8);
  assert.equal(result.diskTotal, 100);
  assert.equal(result.vcpu, 4);
  assert.equal(result.os, 'Ubuntu 24.04');
});

test('normalizeNode 过旧采样视为离线并使用采样时间', () => {
  const node = makeNode();
  const stale = makeSample({ updated_at: '2026-12-18T07:30:00Z' });
  const result = normalizeNode(node, [stale], [], { now: NOW });
  assert.equal(result.online, false);
  assert.equal(result.lastSeen, '2026-12-18T07:30:00Z');
  assert.equal(result.cpuPct, null);
});

function rec(time: string, cpu: number, ram: number): RawKomariRecord {
  return { time, cpu, ram, ram_total: 0 };
}

test('buildHistory 按 Asia/Shanghai 整点聚合、均值与相邻补齐', () => {
  const memTotal = 8 * GiB;
  const records: RawKomariRecord[] = [
    rec('2026-12-18T07:05:00Z', 20, 4 * GiB), // 15:00 桶
    rec('2026-12-18T07:25:00Z', 40, 6 * GiB), // 15:00 桶
    rec('2026-12-18T05:10:00Z', 10, 2 * GiB), // 13:00 桶
    rec('2026-12-17T07:50:00Z', 99, 8 * GiB), // 15:50 本地 → 前一日 15:00，早于 24 小时窗口起点（16:00）
  ];
  const history = buildHistory(records, memTotal, NOW);
  assert.equal(history.length, 24);
  assert.equal(history[0]?.label, '16:00');
  assert.equal(history[23]?.label, '15:00');
  assert.equal(history[21]?.label, '13:00');
  assert.equal(history[21]?.cpu, 10);
  assert.equal(history[21]?.mem, 25);
  assert.equal(history[23]?.cpu, 30);
  assert.equal(history[23]?.mem, 62.5);
  // 14:00（13:00 与 15:00 之间）用前一个有效值 13:00 补齐
  assert.equal(history[22]?.label, '14:00');
  assert.equal(history[22]?.cpu, 10);
  assert.equal(history[22]?.mem, 25);
  // 前段缺失（无前值）用最近的后值（13:00）补齐
  assert.equal(history[0]?.cpu, 10);
  assert.equal(history[0]?.mem, 25);
  assert.equal(history[20]?.cpu, 10);
});

test('buildHistory mem% 始终以节点 mem_total 为分母（忽略记录 ram_total）', () => {
  const memTotal = 8 * GiB;
  const records: RawKomariRecord[] = [
    { time: '2026-12-18T07:05:00Z', cpu: 20, ram: 4 * GiB, ram_total: 4 * GiB },
  ];
  const history = buildHistory(records, memTotal, NOW);
  assert.equal(history.length, 24);
  assert.equal(history[23]?.cpu, 20);
  assert.equal(history[23]?.mem, 50);
  assert.equal(history[0]?.mem, 50);
});

test('buildHistory 无有效记录或内存总量无效返回空', () => {
  assert.deepEqual(buildHistory([], 8 * GiB, NOW), []);
  assert.deepEqual(buildHistory([rec('2026-12-18T07:05:00Z', 20, 1)], 0, NOW), []);
  assert.deepEqual(buildHistory([rec('2020-01-01T00:00:00Z', 20, 1)], 8 * GiB, NOW), []);
  const bad = buildHistory([{ time: 'not-a-date', cpu: 5, ram: 1 }], 8 * GiB, NOW);
  assert.deepEqual(bad, []);
});

test('normalizeNode 在线节点携带 24h 趋势', () => {
  const node = makeNode({ mem_total: 8 * GiB });
  const sample = makeSample({
    ram: { total: 8 * GiB, used: 4 * GiB },
    updated_at: '2026-12-18T07:34:59Z',
  });
  const records = [rec('2026-12-18T07:05:00Z', 20, 4 * GiB)];
  const result = normalizeNode(node, [sample], records, { now: NOW });
  assert.equal(result.history.length, 24);
  assert.equal(result.history[23]?.cpu, 20);
  assert.equal(result.history[23]?.mem, 50);
});

function makeKomariFetch(handlers: {
  nodes?: RawKomariNode[];
  recent?: Record<string, RawKomariSample[]>;
  records?: Record<string, RawKomariRecord[]>;
  version?: string;
  failNodes?: boolean;
  failRecent?: boolean;
  calls?: { count: number; urls: string[] };
}): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (handlers.calls) {
      handlers.calls.count += 1;
      handlers.calls.urls.push(url.pathname + url.search);
    }
    if (url.pathname === '/api/version') {
      return new Response(JSON.stringify({ status: 'success', data: { version: handlers.version ?? '1.6.0' } }), { status: 200 });
    }
    if (url.pathname === '/api/nodes') {
      if (handlers.failNodes) return new Response('err', { status: 500 });
      return new Response(JSON.stringify({ status: 'success', data: handlers.nodes ?? [] }), { status: 200 });
    }
    if (url.pathname.startsWith('/api/recent/')) {
      if (handlers.failRecent) throw new Error('network down');
      const uuid = url.pathname.slice('/api/recent/'.length);
      return new Response(JSON.stringify({ status: 'success', data: handlers.recent?.[uuid] ?? [] }), { status: 200 });
    }
    if (url.pathname === '/api/records/load') {
      const uuid = url.searchParams.get('uuid') ?? '';
      return new Response(JSON.stringify({ status: 'success', data: { records: handlers.records?.[uuid] ?? [] } }), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
}

test('KomariService 请求并发合并、缓存命中与失败重试', async () => {
  let nowMs = NOW.getTime();
  const calls = { count: 0, urls: [] as string[] };
  const node = makeNode({ uuid: 'n1' });
  const fetchImpl = makeKomariFetch({
    nodes: [node],
    recent: { n1: [makeSample()] },
    records: { n1: [rec('2026-12-18T07:05:00Z', 20, 2 * GiB)] },
    calls,
  });
  const service = new KomariService({
    baseUrl: 'https://komari.test',
    fetchImpl,
    now: () => new Date(nowMs),
  });

  const [a, b] = await Promise.all([service.getServers(), service.getServers()]);
  assert.equal(a.servers.length, 1);
  assert.equal(b.servers.length, 1);
  assert.equal(a.fetchedAt, b.fetchedAt);
  const firstCalls = calls.count;
  // nodes(1) + records(1) + recent(1) = 3
  assert.equal(firstCalls, 3);

  // 5 秒内命中整结果缓存
  nowMs += 4000;
  await service.getServers();
  assert.equal(calls.count, firstCalls);

  // 超过 5 秒后重新组装，但 nodes(60s)/recent(10s)/records(60s) 仍命中缓存
  nowMs += 2000;
  await service.getServers();
  assert.equal(calls.count, firstCalls);

  // 超过 recent 缓存 TTL 后仅重新拉取 recent
  nowMs += 6000;
  await service.getServers();
  assert.equal(calls.count, firstCalls + 1);

  // version 缓存 300s
  nowMs = NOW.getTime();
  const v1 = await service.getVersion();
  assert.equal(v1, '1.6.0');
  const countAfterVersion = calls.count;
  await service.getVersion();
  assert.equal(calls.count, countAfterVersion);
});

test('KomariService 节点列表失败抛出 UpstreamError 且下次重试', async () => {
  const calls = { count: 0, urls: [] as string[] };
  const node = makeNode({ uuid: 'n1' });
  let fail = true;
  const fetchImpl = (async (input: string | URL | Request) => {
    calls.count += 1;
    const url = new URL(String(input));
    if (url.pathname === '/api/nodes') {
      if (fail) return new Response('err', { status: 500 });
      return new Response(JSON.stringify({ status: 'success', data: [node] }), { status: 200 });
    }
    if (url.pathname.startsWith('/api/recent/')) {
      return new Response(JSON.stringify({ status: 'success', data: [makeSample()] }), { status: 200 });
    }
    return new Response(JSON.stringify({ status: 'success', data: { records: [] } }), { status: 200 });
  }) as typeof fetch;
  const service = new KomariService({ baseUrl: 'https://komari.test', fetchImpl, now: () => NOW });
  await assert.rejects(() => service.getServers(), /HTTP 500/);
  fail = false;
  const snap = await service.getServers();
  assert.equal(snap.servers.length, 1);

  const timeoutFetch = (async () => {
    const err = new Error('timeout');
    err.name = 'TimeoutError';
    throw err;
  }) as unknown as typeof fetch;
  const timeoutService = new KomariService({ baseUrl: 'https://komari.test', fetchImpl: timeoutFetch, now: () => NOW });
  await assert.rejects(() => timeoutService.getNodes(), /超时/);
});

test('KomariService recent 临时失败时保留上次成功数据', async () => {
  let nowMs = NOW.getTime();
  let recentFails = false;
  const node = makeNode({ uuid: 'n1' });
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/nodes') {
      return new Response(JSON.stringify({ status: 'success', data: [node] }), { status: 200 });
    }
    if (url.pathname.startsWith('/api/recent/')) {
      if (recentFails) throw new Error('boom');
      return new Response(JSON.stringify({ status: 'success', data: [makeSample({ updated_at: new Date(nowMs - 1000).toISOString() })] }), { status: 200 });
    }
    return new Response(JSON.stringify({ status: 'success', data: { records: [] } }), { status: 200 });
  }) as typeof fetch;
  const service = new KomariService({ baseUrl: 'https://komari.test', fetchImpl, now: () => new Date(nowMs) });
  const first = await service.getServers();
  assert.equal(first.servers[0]?.online, true);
  recentFails = true;
  nowMs += 6000; // servers 5s 过期，recent 10s 未过期...再推进 5s
  nowMs += 5000;
  const second = await service.getServers();
  // recent 临时失败但保留上次成功采样，节点仍在线
  assert.equal(second.servers.length, 1);
  assert.equal(second.servers[0]?.online, true);
});
