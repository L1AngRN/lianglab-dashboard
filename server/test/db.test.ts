import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Store, DEFAULT_SETTINGS } from '../src/db.js';
import type { AssetCreateInput } from '../src/schemas.js';

const baseAsset: AssetCreateInput = {
  name: '测试域名',
  category: '域名',
  icon: 'globe',
  provider: '',
  amount: 60,
  currency: 'CNY',
  cycle: 'monthly',
  nextDate: '2027-01-31',
  autoRenew: false,
  url: '',
  remindDays: [7],
  note: '',
};

test('Store 资产 CRUD、续费顺延与排序', () => {
  const store = new Store(':memory:');
  const a = store.createAsset({ ...baseAsset, name: 'A', nextDate: '2027-03-31', cycle: 'monthly' });
  const b = store.createAsset({ ...baseAsset, name: 'B', nextDate: '2027-01-15' });
  assert.match(a.id, /^a-[0-9a-f]{12}$/);
  assert.match(b.id, /^a-[0-9a-f]{12}$/);
  // 默认按到期日升序
  assert.deepEqual(store.listAssetsRaw().assets.map((x) => x.name), ['B', 'A']);

  const updated = store.updateAsset(b.id, { amount: 99.5, autoRenew: true, note: '备注', remindDays: [3, 7, 3] });
  assert.equal(updated?.amount, 99.5);
  assert.equal(updated?.autoRenew, true);
  assert.equal(updated?.name, 'B');
  assert.deepEqual(updated?.remindDays, [7, 3]);
  assert.equal(store.updateAsset('missing', { amount: 1 }), undefined);

  const renewed = store.renewAsset(a.id);
  assert.equal(renewed?.previousDate, '2027-03-31');
  assert.equal(renewed?.asset.nextDate, '2027-04-30');
  assert.equal(store.renewAsset('missing'), undefined);

  // 自定义排序优先
  const order = store.setAssetOrder([a.id, b.id, 'unknown-id', a.id]);
  assert.deepEqual(order, [a.id, b.id]);
  assert.deepEqual(store.getAssetOrder(), [a.id, b.id]);
  assert.deepEqual(store.listAssetsRaw().assets.map((x) => x.id), [a.id, b.id]);
  const rawOrder = store.listAssetsRaw().assetOrder;
  assert.deepEqual(rawOrder, [a.id, b.id]);

  // 删除后排序数组同步移除
  const del = store.deleteAsset(a.id);
  assert.equal(del.deleted, true);
  assert.deepEqual(del.assetOrder, [b.id]);
  assert.equal(store.deleteAsset(a.id).deleted, false);

  // 新建资产在自定义排序存在时追加末尾
  const c = store.createAsset({ ...baseAsset, name: 'C', nextDate: '2027-01-01' });
  const raw = store.listAssetsRaw();
  assert.deepEqual(raw.assets.map((x) => x.id), [b.id, c.id]);

  store.resetAssetOrder();
  assert.deepEqual(store.listAssetsRaw().assets.map((x) => x.id), [c.id, b.id]);
  store.close();
});

test('Store 应用初始为空，支持新增/排序/移动/合并/删除', () => {
  const store = new Store(':memory:');
  assert.deepEqual(store.listApps(), []);

  const first = store.createApp({
    name: '应用一',
    url: 'https://one.example.com',
    desc: '描述',
    group: '工具',
    icon: 'zap',
    tone: 'teal',
  });
  assert.match(first.id, /^app-[0-9a-f]{12}$/);
  assert.equal(first.order, 1);

  const second = store.createApp({
    name: '应用二',
    url: 'https://two.example.com',
    desc: '',
    group: '其他',
    icon: 'layout-grid',
    tone: 'blue',
  });
  assert.equal(second.order, 2);

  // 带 order 插入到指定位置
  const inserted = store.createApp({
    name: '置顶',
    url: 'https://top.example.com',
    desc: '',
    group: '其他',
    order: 1,
    icon: 'layout-grid',
    tone: 'blue',
  });
  assert.equal(inserted.order, 1);
  const afterInsert = store.listApps();
  assert.equal(afterInsert[0]?.id, inserted.id);
  assert.deepEqual(afterInsert.map((a) => a.order), [1, 2, 3]);

  // 移动
  store.moveApp(inserted.id, 1);
  assert.equal(store.listApps()[1]?.id, inserted.id);
  assert.equal(store.moveApp('missing', 1), false);

  // 更新带 order：移动到末尾
  const moved = store.updateApp(inserted.id, { name: '移到末尾', order: 99 });
  assert.equal(moved?.order, 3);
  const list = store.listApps();
  assert.equal(list[list.length - 1]?.id, inserted.id);
  assert.equal(store.updateApp('missing', { name: 'x' }), undefined);

  // 可见槽位合并：仅重排前 2 个可见项
  const before = store.listApps();
  const visible = [before[1]!.id, before[0]!.id];
  const merged = store.reorderApps(visible);
  assert.deepEqual(merged.slice(0, 2).map((a) => a.id), visible);
  assert.deepEqual(merged.slice(2).map((a) => a.id), before.slice(2).map((a) => a.id));
  assert.deepEqual(merged.map((a) => a.order), merged.map((_, i) => i + 1));

  assert.equal(store.deleteApp(inserted.id), true);
  assert.equal(store.deleteApp(inserted.id), false);
  assert.equal(store.deleteApp('missing'), false);
  assert.equal(store.listApps().length, 2);
  store.close();
});

test('Store 设置、已读通知与每日用量', () => {
  const store = new Store(':memory:');
  assert.deepEqual(store.getSettings(), DEFAULT_SETTINGS);
  const s1 = store.updateSettings({ defaultRemindDays: [3, 15, 3], serverMonitorEnabled: false });
  assert.deepEqual(s1.defaultRemindDays, [15, 3]);
  assert.equal(s1.serverMonitorEnabled, false);
  assert.equal(s1.aiUsageEnabled, true);
  assert.equal(s1.notifyEnabled, true);
  const s2 = store.updateSettings({ notifyEnabled: false, aiUsageEnabled: false });
  assert.deepEqual(s2.defaultRemindDays, [15, 3]);
  assert.equal(s2.notifyEnabled, false);
  assert.equal(s2.serverMonitorEnabled, false);
  assert.equal(s2.aiUsageEnabled, false);

  const read = store.setReadNotifs(['n1', 'n2', 'n1', '']);
  assert.deepEqual(read, ['n1', 'n2']);
  assert.deepEqual(store.getReadNotifs(), ['n1', 'n2']);

  store.upsertDailyUsage([
    { date: '2026-12-17', input: 1, output: 2, cacheRead: 3, cacheWrite: 4, reasoning: 5, calls: 6, errors: 7, cost: 0.5, updatedAt: '2026-12-17T16:00:00Z' },
  ]);
  store.upsertDailyUsage([
    { date: '2026-12-17', input: 10, output: 20, cacheRead: 30, cacheWrite: 40, reasoning: 50, calls: 60, errors: 70, cost: 1.5, updatedAt: '2026-12-18T01:00:00Z' },
    { date: '2026-12-18', input: 5, output: 6, cacheRead: 7, cacheWrite: 8, reasoning: 9, calls: 10, errors: 0, cost: 0.2, updatedAt: '2026-12-18T02:00:00Z' },
  ]);
  const rows = store.getDailyUsageRange('2026-12-17', '2026-12-18');
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.input, 10);
  assert.equal(rows[0]?.cost, 1.5);
  assert.equal(rows[1]?.cacheWrite, 8);
  assert.equal(store.getDailyUsageRange('2026-12-18', '2026-12-18').length, 1);
  assert.equal(store.hasDailyUsage(), true);
  assert.equal(store.getDailyUsageRange('2026-12-17', '2026-12-18').length, 2);
  store.close();
});

test('Store 兼容旧版数字 remind_days 与 defaultRemindDays', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lianglab-db-'));
  const dbPath = path.join(dir, 'legacy.db');
  try {
    const first = new Store(dbPath);
    const asset = first.createAsset({ ...baseAsset, name: '旧数据' });
    first.setKv(
      'settings',
      JSON.stringify({ defaultRemindDays: 7, notifyEnabled: false, browserNotify: true, quotaAlert: false }),
    );
    first.close();

    const raw = new DatabaseSync(dbPath);
    raw.prepare('UPDATE assets SET remind_days = ? WHERE id = ?').run(7, asset.id);
    raw.close();

    const reopened = new Store(dbPath);
    assert.deepEqual(reopened.getAsset(asset.id)?.remindDays, [7]);
    const settings = reopened.getSettings();
    assert.deepEqual(settings.defaultRemindDays, [7]);
    assert.equal(settings.notifyEnabled, false);
    assert.equal(settings.serverMonitorEnabled, true);
    assert.equal(settings.aiUsageEnabled, true);
    assert.equal('browserNotify' in settings, false);
    assert.equal('quotaAlert' in settings, false);
    reopened.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Store 服务器排序合并与重置', () => {
  const store = new Store(':memory:');
  assert.deepEqual(store.getServerOrder(), []);
  const order = store.setServerOrder(['n3', 'n1', 'n2', 'n3']);
  assert.deepEqual(order, ['n3', 'n1', 'n2']);
  const merged = store.setServerOrder(['n2'], ['n1', 'n2', 'n3']);
  assert.deepEqual(merged, ['n2', 'n3', 'n1']);
  store.resetServerOrder();
  assert.deepEqual(store.getServerOrder(), []);
  store.close();
});
