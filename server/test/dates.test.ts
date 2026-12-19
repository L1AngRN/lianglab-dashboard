import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activeRemindThreshold,
  addCycle,
  addDays,
  addMonths,
  assetStatus,
  daysLeft,
  isoDate,
  isValidDateStr,
  lastNDates,
  localDateStr,
  normalizeRemindDays,
  parseDate,
} from '../src/dates.js';

test('parseDate / isValidDateStr 校验真实日期', () => {
  assert.equal(isValidDateStr('2026-12-18'), true);
  assert.equal(isValidDateStr('2024-02-29'), true);
  assert.equal(isValidDateStr('2026-02-29'), false);
  assert.equal(isValidDateStr('2026-02-30'), false);
  assert.equal(isValidDateStr('2026-13-01'), false);
  assert.equal(isValidDateStr('2026-1-1'), false);
  assert.equal(isValidDateStr('2026-12-18T00:00:00Z'), false);
  assert.equal(Number.isNaN(parseDate('2026-02-30').getTime()), true);
  assert.equal(isoDate(parseDate('2026-12-18')), '2026-12-18');
});

test('addMonths 月末夹取与跨年', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2024-01-31', 1), '2024-02-29');
  assert.equal(addMonths('2026-03-31', -1), '2026-02-28');
  assert.equal(addMonths('2026-12-31', 2), '2027-02-28');
  assert.equal(addMonths('2028-02-29', 12), '2029-02-28');
  assert.equal(addMonths('2026-11-30', 3), '2027-02-28');
});

test('addCycle 各周期顺延', () => {
  assert.equal(addCycle('2026-01-31', 'monthly'), '2026-02-28');
  assert.equal(addCycle('2026-11-30', 'quarterly'), '2027-02-28');
  assert.equal(addCycle('2026-08-31', 'semiannual'), '2027-02-28');
  assert.equal(addCycle('2028-02-29', 'yearly'), '2029-02-28');
  assert.equal(addCycle('2026-01-15', 'unknown'), '2026-01-15');
});

test('daysLeft 与 lastNDates 基于 UTC 日历日', () => {
  assert.equal(daysLeft('2026-12-18', '2026-12-18'), 0);
  assert.equal(daysLeft('2026-12-19', '2026-12-18'), 1);
  assert.equal(daysLeft('2026-12-17', '2026-12-18'), -1);
  assert.equal(daysLeft('2027-01-01', '2026-12-18'), 14);
  const dates = lastNDates(5, '2026-12-18');
  assert.deepEqual(dates, ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']);
  assert.equal(isoDate(addDays(parseDate('2026-12-31'), 1)), '2027-01-01');
});

test('localDateStr 使用 Asia/Shanghai', () => {
  assert.equal(localDateStr('2026-12-17T16:00:00Z'), '2026-12-18');
  assert.equal(localDateStr('2026-12-18T15:59:59Z'), '2026-12-18');
  assert.equal(localDateStr('2026-12-18T16:00:00Z'), '2026-12-19');
});

test('normalizeRemindDays 去重排序并兼容旧数据', () => {
  assert.deepEqual(normalizeRemindDays([3, 7, 3, 0, 365]), [365, 7, 3, 0]);
  assert.deepEqual(normalizeRemindDays(7), [7]);
  assert.deepEqual(normalizeRemindDays('[7,3]'), [7, 3]);
  assert.deepEqual(normalizeRemindDays('7'), [7]);
  assert.deepEqual(normalizeRemindDays('[]'), []);
  assert.deepEqual(normalizeRemindDays([-1, 366, 1.5, 'x']), []);
});

test('assetStatus 状态判定与标签（支持多提醒天数）', () => {
  const today = '2026-12-18';
  const expired = assetStatus('2026-12-17', [7], today);
  assert.equal(expired.key, 'expired');
  assert.equal(expired.tone, 'red');
  assert.equal(expired.tag, '已过期 · 1 天');
  assert.equal(expired.dl, -1);

  const todayDue = assetStatus('2026-12-18', [7], today);
  assert.equal(todayDue.key, 'urgent');
  assert.equal(todayDue.tag, '紧急 · 今天');

  const urgent3 = assetStatus('2026-12-21', [7], today);
  assert.equal(urgent3.key, 'urgent');
  assert.equal(urgent3.tag, '紧急 · 3 天');

  const soon = assetStatus('2026-12-22', [7], today);
  assert.equal(soon.key, 'soon');
  assert.equal(soon.tone, 'orange');
  assert.equal(soon.tag, '即将到期 · 4 天');

  const multiSoon = assetStatus('2026-12-22', [3, 7], today);
  assert.equal(multiSoon.key, 'soon');
  assert.equal(multiSoon.tag, '即将到期 · 4 天');

  const multiUrgent = assetStatus('2026-12-21', [3, 7], today);
  assert.equal(multiUrgent.key, 'urgent');
  assert.equal(multiUrgent.tag, '紧急 · 3 天');

  const normal = assetStatus('2026-12-23', [3], today);
  assert.equal(normal.key, 'normal');
  assert.equal(normal.tone, 'green');
  assert.equal(normal.tag, '正常 · 5 天');

  const zeroRemind = assetStatus('2026-12-18', [0], today);
  assert.equal(zeroRemind.key, 'urgent');

  const emptyRemind = assetStatus('2026-12-18', [], today);
  assert.equal(emptyRemind.key, 'urgent');

  const nextDayZeroRemind = assetStatus('2026-12-19', [0], today);
  assert.equal(nextDayZeroRemind.key, 'normal');
});

test('activeRemindThreshold 取已进入的最紧提醒阶段', () => {
  const today = '2026-12-18';
  assert.equal(activeRemindThreshold('2026-12-28', [7, 3], today), null);
  assert.equal(activeRemindThreshold('2026-12-25', [7, 3], today), 7);
  assert.equal(activeRemindThreshold('2026-12-23', [7, 3], today), 7);
  assert.equal(activeRemindThreshold('2026-12-21', [7, 3], today), 3);
  assert.equal(activeRemindThreshold('2026-12-18', [7, 3], today), 3);
  assert.equal(activeRemindThreshold('2026-12-17', [7, 3], today), null);
  assert.equal(activeRemindThreshold('2026-12-19', [], today), null);
  assert.equal(activeRemindThreshold('2026-12-18', [], today), 0);
  assert.equal(activeRemindThreshold('2026-12-18', [0], today), 0);
  assert.equal(activeRemindThreshold('2026-12-17', [], today), null);
});
