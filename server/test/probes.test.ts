import test from 'node:test';
import assert from 'node:assert/strict';
import { ProbeService } from '../src/probes.js';

test('ProbeService 状态码判定：<500 在线、>=500 离线、异常离线', async () => {
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('ok')) return new Response('', { status: 200 });
    if (url.includes('redirect')) return new Response('', { status: 302, headers: { location: '/x' } });
    if (url.includes('notfound')) return new Response('', { status: 404 });
    if (url.includes('boom')) return new Response('', { status: 500 });
    if (url.includes('down')) return new Response('', { status: 503 });
    throw new Error('network');
  }) as typeof fetch;
  const probes = new ProbeService({ fetchImpl, now: () => new Date('2026-12-18T00:00:00Z') });
  assert.equal(await probes.probe('https://ok.test'), true);
  assert.equal(await probes.probe('https://redirect.test'), true);
  assert.equal(await probes.probe('https://notfound.test'), true);
  assert.equal(await probes.probe('https://boom.test'), false);
  assert.equal(await probes.probe('https://down.test'), false);
  assert.equal(await probes.probe('https://error.test'), false);
  assert.equal(await probes.probe('not-a-url'), false);

  const map = await probes.probeMany(['https://ok.test', 'https://down.test', 'https://ok.test']);
  assert.equal(map.get('https://ok.test'), true);
  assert.equal(map.get('https://down.test'), false);
  assert.equal(map.size, 2);
});

test('ProbeService 缓存 30 秒、失效后重新探测', async () => {
  let nowMs = new Date('2026-12-18T00:00:00Z').getTime();
  let calls = 0;
  let status = 200;
  const probes = new ProbeService({
    fetchImpl: (async () => {
      calls += 1;
      return new Response('', { status });
    }) as typeof fetch,
    now: () => new Date(nowMs),
  });
  assert.equal(await probes.probe('https://a.test'), true);
  assert.equal(await probes.probe('https://a.test'), true);
  assert.equal(calls, 1);

  nowMs += 29_000;
  assert.equal(await probes.probe('https://a.test'), true);
  assert.equal(calls, 1);

  nowMs += 2000;
  status = 500;
  assert.equal(await probes.probe('https://a.test'), false);
  assert.equal(calls, 2);

  status = 200;
  const refreshed = await probes.refresh('https://a.test');
  assert.equal(refreshed, true);
  assert.equal(calls, 3);
});
