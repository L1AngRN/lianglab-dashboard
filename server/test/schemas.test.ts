import test from 'node:test';
import assert from 'node:assert/strict';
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
} from '../src/schemas.js';

test('assetCreateSchema 默认值与分类默认图标', () => {
  const parsed = assetCreateSchema.parse({ name: '  示例域名  ', nextDate: '2027-01-01' });
  assert.equal(parsed.name, '示例域名');
  assert.equal(parsed.category, '域名');
  assert.equal(parsed.icon, 'globe');
  assert.equal(parsed.amount, 0);
  assert.equal(parsed.currency, 'CNY');
  assert.equal(parsed.cycle, 'monthly');
  assert.deepEqual(parsed.remindDays, [7]);
  assert.equal(parsed.autoRenew, false);
  assert.equal(parsed.url, '');
  assert.equal(parsed.provider, '');
  assert.equal(parsed.note, '');

  const cloud = assetCreateSchema.parse({ name: 'VPS', nextDate: '2027-01-01', category: '云服务', icon: 'server' });
  assert.equal(cloud.icon, 'server');
  const ai = assetCreateSchema.parse({ name: '订阅', nextDate: '2027-01-01', category: 'AI 订阅' });
  assert.equal(ai.icon, 'sparkles');
});

test('assetCreateSchema 拒绝非法与未知字段', () => {
  const base = { name: 'ok', nextDate: '2027-01-01' };
  assert.equal(assetCreateSchema.safeParse({ ...base, extra: 1 }).success, false);
  assert.equal(assetCreateSchema.safeParse({ ...base, name: '' }).success, false);
  assert.equal(assetCreateSchema.safeParse({ ...base, name: 'x'.repeat(121) }).success, false);
  assert.equal(assetCreateSchema.safeParse({ ...base, amount: -1 }).success, false);
  assert.equal(assetCreateSchema.safeParse({ ...base, amount: '10' }).success, false);
  assert.equal(assetCreateSchema.safeParse({ ...base, currency: 'GBP' }).success, false);
  assert.equal(assetCreateSchema.safeParse({ ...base, cycle: 'weekly' }).success, false);
  assert.equal(assetCreateSchema.safeParse({ ...base, nextDate: '2026-02-30' }).success, false);
  assert.equal(assetCreateSchema.safeParse({ ...base, remindDays: [1.5] }).success, false);
  assert.equal(assetCreateSchema.safeParse({ ...base, remindDays: [366] }).success, false);
  assert.equal(assetCreateSchema.safeParse({ ...base, remindDays: [-1] }).success, false);
  assert.equal(assetCreateSchema.safeParse({ ...base, remindDays: '7' }).success, false);
  assert.equal(assetCreateSchema.safeParse({ ...base, remindDays: 1.5 }).success, false);
  assert.equal(assetCreateSchema.safeParse({ ...base, remindDays: 366 }).success, false);
  assert.equal(assetCreateSchema.safeParse({ ...base, remindDays: -1 }).success, false);
  const multi = assetCreateSchema.parse({ ...base, remindDays: [3, 7, 3] });
  assert.deepEqual(multi.remindDays, [7, 3]);
  const legacy = assetCreateSchema.parse({ ...base, remindDays: 5 });
  assert.deepEqual(legacy.remindDays, [5]);
  const empty = assetCreateSchema.parse({ ...base, remindDays: [] });
  assert.deepEqual(empty.remindDays, []);
  assert.equal(assetCreateSchema.safeParse({ ...base, url: 'ftp://example.com' }).success, false);
  assert.equal(assetCreateSchema.safeParse({ ...base, url: 'https://example.com' }).success, true);
  assert.equal(assetCreateSchema.safeParse({ ...base, note: 'x'.repeat(501) }).success, false);
  assert.equal(assetCreateSchema.safeParse({ ...base, icon: 'not-an-icon' }).success, false);
});

test('assetUpdateSchema 部分更新', () => {
  assert.equal(assetUpdateSchema.safeParse({}).success, false);
  assert.equal(assetUpdateSchema.safeParse({ amount: 12.5 }).success, true);
  assert.equal(assetUpdateSchema.safeParse({ foo: 'bar' }).success, false);
  assert.equal(assetUpdateSchema.safeParse({ remindDays: [365] }).success, true);
  assert.equal(assetUpdateSchema.safeParse({ remindDays: [366] }).success, false);
  assert.equal(assetUpdateSchema.safeParse({ remindDays: [3, 7, 3] }).success, true);
});

test('appCreateSchema / appUpdateSchema / appMoveSchema', () => {
  const app = appCreateSchema.parse({ name: 'Demo', url: 'https://example.com' });
  assert.equal(app.desc, '');
  assert.equal(app.group, '其他');
  assert.equal(app.icon, 'layout-grid');
  assert.equal(app.tone, 'blue');
  assert.equal(app.order, undefined);
  assert.equal(appCreateSchema.parse({ name: 'A', url: 'https://a.test', group: '  ' }).group, '其他');
  assert.equal(appCreateSchema.safeParse({ name: 'A', url: 'example.com' }).success, false);
  assert.equal(appCreateSchema.safeParse({ name: 'A', url: 'https://a.test', tone: 'red' }).success, false);
  assert.equal(appCreateSchema.safeParse({ name: 'A', url: 'https://a.test', order: 0 }).success, false);
  assert.equal(appCreateSchema.safeParse({ name: 'A', url: 'https://a.test', order: 2 }).success, true);
  assert.equal(appUpdateSchema.safeParse({}).success, false);
  assert.equal(appUpdateSchema.safeParse({ desc: '新描述' }).success, true);
  assert.equal(appUpdateSchema.safeParse({ nope: true }).success, false);
  assert.equal(appMoveSchema.safeParse({ dir: 1 }).success, true);
  assert.equal(appMoveSchema.safeParse({ dir: -1 }).success, true);
  assert.equal(appMoveSchema.safeParse({ dir: 0 }).success, false);
  assert.equal(appMoveSchema.safeParse({ dir: 1, extra: 1 }).success, false);
});

test('settingsUpdateSchema / readNotifsSchema / ordersSchema', () => {
  assert.equal(settingsUpdateSchema.safeParse({}).success, false);
  assert.equal(settingsUpdateSchema.safeParse({ notifyEnabled: false }).success, true);
  assert.equal(settingsUpdateSchema.safeParse({ defaultRemindDays: [366] }).success, false);
  const settingsMulti = settingsUpdateSchema.parse({ defaultRemindDays: [3, 7, 3] });
  assert.deepEqual(settingsMulti.defaultRemindDays, [7, 3]);
  assert.equal(settingsUpdateSchema.safeParse({ serverMonitorEnabled: false }).success, true);
  assert.equal(settingsUpdateSchema.safeParse({ aiUsageEnabled: false }).success, true);
  assert.equal(settingsUpdateSchema.safeParse({ serverMonitorEnabled: 'yes' }).success, false);
  assert.equal(settingsUpdateSchema.safeParse({ aiUsageEnabled: 1 }).success, false);
  assert.equal(settingsUpdateSchema.safeParse({ quotaAlert: true }).success, false);
  assert.equal(settingsUpdateSchema.safeParse({ browserNotify: true }).success, false);
  assert.equal(settingsUpdateSchema.safeParse({ notifyEnabled: false, x: 1 }).success, false);
  assert.equal(readNotifsSchema.safeParse({ ids: ['a', 'b'] }).success, true);
  assert.equal(readNotifsSchema.safeParse({ ids: [''] }).success, false);
  assert.equal(readNotifsSchema.safeParse({}).success, false);
  assert.equal(ordersSchema.safeParse({ ids: [] }).success, true);
  assert.equal(ordersSchema.safeParse({ ids: [1] }).success, false);
});

test('formatZodError 返回中文消息', () => {
  const bad = assetCreateSchema.safeParse({ name: '', nextDate: '2027-01-01' });
  assert.equal(bad.success, false);
  if (!bad.success) {
    const msg = formatZodError(bad.error);
    assert.equal(typeof msg, 'string');
    assert.ok(msg.length > 0);
  }
  const unknown = assetCreateSchema.safeParse({ name: 'x', nextDate: '2027-01-01', hack: true });
  assert.equal(unknown.success, false);
  if (!unknown.success) assert.ok(formatZodError(unknown.error).includes('不支持的字段'));

  const missing = assetCreateSchema.safeParse({});
  assert.equal(missing.success, false);
  if (!missing.success) {
    const msg = formatZodError(missing.error);
    assert.ok(msg.includes('请填写服务名称'));
    assert.ok(!/Required|Expected/.test(msg));
  }
  const wrongType = assetCreateSchema.safeParse({ name: 1, nextDate: '2027-01-01' });
  assert.equal(wrongType.success, false);
  if (!wrongType.success) assert.ok(formatZodError(wrongType.error).includes('服务名称需为字符串'));
  const nonObject = assetCreateSchema.safeParse(null);
  assert.equal(nonObject.success, false);
  if (!nonObject.success) assert.ok(formatZodError(nonObject.error).includes('JSON 对象'));
  const badMove = appMoveSchema.safeParse({ dir: 'x' });
  assert.equal(badMove.success, false);
  if (!badMove.success) assert.ok(formatZodError(badMove.error).includes('移动方向'));
});
