import test from 'node:test';
import assert from 'node:assert/strict';
import type { EmailConfig } from '../src/config.js';
import { Store, type AssetRecord } from '../src/db.js';
import {
  buildReminderMail,
  buildTestMail,
  collectAssetEmailAlerts,
  EmailNotifier,
  mailErrorCode,
  mailErrorMessage,
  type MailSender,
  type OutgoingMail,
} from '../src/email.js';
import type { AssetCreateInput } from '../src/schemas.js';

const baseAsset: AssetCreateInput = {
  name: '测试资产',
  category: '域名',
  icon: 'globe',
  provider: '',
  amount: 0,
  currency: 'CNY',
  cycle: 'yearly',
  nextDate: '2026-12-26',
  autoRenew: false,
  url: '',
  remindDays: [7, 3],
  note: '',
};

function mailConfig(overrides: Partial<EmailConfig> = {}): EmailConfig {
  return {
    enabled: true,
    host: 'smtp.example.com',
    port: 465,
    secure: true,
    user: 'sender@example.com',
    pass: 'secret-pass',
    from: 'sender@example.com',
    to: ['me@example.com'],
    sendHour: 9,
    ...overrides,
  };
}

function fakeAsset(id: string, overrides: Partial<AssetRecord> = {}): AssetRecord {
  return {
    id,
    name: `资产 ${id}`,
    category: '域名',
    icon: 'globe',
    provider: '服务商',
    amount: 10,
    currency: 'USD',
    cycle: 'yearly',
    nextDate: '2026-12-26',
    autoRenew: false,
    url: '',
    remindDays: [7, 3],
    note: '',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

test('collectAssetEmailAlerts 仅生成资产阶段提醒', () => {
  const today = '2026-12-19';
  const alerts = collectAssetEmailAlerts(
    [
      fakeAsset('normal', { nextDate: '2026-12-27' }),
      fakeAsset('stage7', { nextDate: '2026-12-26', remindDays: [7, 3] }),
      fakeAsset('stage3', { nextDate: '2026-12-22', remindDays: [7, 3] }),
      fakeAsset('today', { nextDate: '2026-12-19', remindDays: [] }),
      fakeAsset('expired', { nextDate: '2026-12-17', remindDays: [7, 3] }),
    ],
    today,
  );
  assert.deepEqual(
    alerts.map((a) => ({ id: a.id, kind: a.kind, dl: a.dl, threshold: a.threshold })),
    [
      { id: 'asset:expired:2026-12-17:expired', kind: 'expired', dl: -2, threshold: null },
      { id: 'asset:today:2026-12-19:0', kind: 'upcoming', dl: 0, threshold: 0 },
      { id: 'asset:stage3:2026-12-22:3', kind: 'upcoming', dl: 3, threshold: 3 },
      { id: 'asset:stage7:2026-12-26:7', kind: 'upcoming', dl: 7, threshold: 7 },
    ],
  );
  assert.equal(alerts[0]?.title, '资产 expired 已过期 2 天');
  assert.equal(alerts[1]?.title, '资产 today 今天到期');
  assert.equal(alerts[2]?.title, '资产 stage3 将在 3 天后到期');
});

test('buildReminderMail 转义内容且不包含备注、账号或续费链接', () => {
  const alerts = collectAssetEmailAlerts(
    [
      fakeAsset('x', {
        name: '<b>危险名称</b>',
        provider: 'A & B',
        amount: 11.5,
        currency: 'USD',
        nextDate: '2026-12-22',
        url: 'https://example.com/?token=secret',
        note: '账号：secret@example.com',
      }),
    ],
    '2026-12-19',
  );
  const mail = buildReminderMail(alerts, '2026-12-19', ['me@example.com']);
  assert.deepEqual(mail.to, ['me@example.com']);
  assert.match(mail.subject, /将在 3 天后到期/);
  assert.match(mail.text, /资产订阅提醒/);
  assert.match(mail.text, /2026-12-19/);
  assert.match(mail.text, /11\.50 USD/);
  assert.ok(!mail.text.includes('secret@example.com'));
  assert.ok(!mail.text.includes('token=secret'));
  assert.ok(!mail.html.includes('secret@example.com'));
  assert.ok(!mail.html.includes('<b>危险名称</b>'));
  assert.ok(mail.html.includes('&lt;b&gt;危险名称&lt;/b&gt;'));
  assert.ok(mail.html.includes('A &amp; B'));

  const multi = buildReminderMail(
    collectAssetEmailAlerts([fakeAsset('a', { name: 'A', nextDate: '2026-12-22' }), fakeAsset('b', { name: 'B', nextDate: '2026-12-23' })], '2026-12-19'),
    '2026-12-19',
    ['me@example.com'],
  );
  assert.equal(multi.subject, '[LiangLab Dashboard] 2 项资产订阅需要处理');
});

test('EmailNotifier 按阶段去重发送并在更紧阶段/过期时再提醒', async () => {
  const store = new Store(':memory:');
  const asset = store.createAsset({ ...baseAsset, name: '续费域名', nextDate: '2026-12-26', remindDays: [7, 3] });
  const sent: OutgoingMail[] = [];
  const sender: MailSender = {
    async send(mail) {
      sent.push(mail);
    },
  };
  let now = new Date('2026-12-19T00:55:00Z'); // 08:55 Asia/Shanghai
  const notifier = new EmailNotifier({ config: mailConfig(), store, sender, now: () => now });

  assert.deepEqual(await notifier.check(), { sent: 0, reason: 'before-hour' });
  assert.equal(sent.length, 0);

  now = new Date('2026-12-19T01:05:00Z'); // 09:05 Asia/Shanghai，剩余 7 天
  assert.deepEqual(await notifier.check(), { sent: 1, reason: 'sent' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.subject, '[LiangLab Dashboard] 续费域名 将在 7 天后到期');
  assert.deepEqual(store.getEmailSentIds(), [`asset:${asset.id}:2026-12-26:7`]);

  // 当天发送点完成后，再次检查不会重复发送
  assert.deepEqual(await notifier.check(), { sent: 0, reason: 'daily-done' });
  assert.equal(sent.length, 1);

  now = new Date('2026-12-21T01:05:00Z'); // 剩余 5 天，同一阶段
  assert.deepEqual(await notifier.check(), { sent: 0, reason: 'none' });
  assert.equal(sent.length, 1);

  now = new Date('2026-12-23T01:05:00Z'); // 剩余 3 天，进入更紧阶段
  assert.deepEqual(await notifier.check(), { sent: 1, reason: 'sent' });
  assert.equal(sent.length, 2);
  assert.equal(sent[1]?.subject, '[LiangLab Dashboard] 续费域名 将在 3 天后到期');
  assert.deepEqual(store.getEmailSentIds(), [`asset:${asset.id}:2026-12-26:3`]);

  now = new Date('2026-12-26T01:05:00Z'); // 到期当天仍是 3 天阶段
  assert.deepEqual(await notifier.check(), { sent: 0, reason: 'none' });
  assert.equal(sent.length, 2);

  now = new Date('2026-12-27T01:05:00Z'); // 已过期
  assert.deepEqual(await notifier.check(), { sent: 1, reason: 'sent' });
  assert.equal(sent.length, 3);
  assert.equal(sent[2]?.subject, '[LiangLab Dashboard] 续费域名 已过期 1 天');
  assert.deepEqual(store.getEmailSentIds(), [`asset:${asset.id}:2026-12-26:expired`]);

  now = new Date('2026-12-28T01:05:00Z');
  assert.deepEqual(await notifier.check(), { sent: 0, reason: 'none' });
  assert.equal(sent.length, 3);
  store.close();
});

test('EmailNotifier 聚合新提醒、遵守到期提醒开关、失败后重试', async () => {
  const store = new Store(':memory:');
  store.createAsset({ ...baseAsset, name: 'A', nextDate: '2026-12-22', remindDays: [7, 3] });
  store.createAsset({ ...baseAsset, name: 'B', nextDate: '2026-12-17', remindDays: [7, 3] });
  store.createAsset({ ...baseAsset, name: 'C', nextDate: '2026-12-30', remindDays: [7, 3] });
  const sent: OutgoingMail[] = [];
  let fail = true;
  const sender: MailSender = {
    async send(mail) {
      if (fail) throw Object.assign(new Error('auth failed for sender@example.com'), { code: 'EAUTH' });
      sent.push(mail);
    },
  };
  const notifier = new EmailNotifier({
    config: mailConfig(),
    store,
    sender,
    now: () => now,
  });

  let now = new Date('2026-12-19T01:05:00Z'); // 09:05 Asia/Shanghai
  await assert.rejects(() => notifier.check());
  assert.deepEqual(store.getEmailSentIds(), []);
  assert.equal(store.getEmailSentDate(), '');
  assert.equal(sent.length, 0);

  fail = false;
  assert.deepEqual(await notifier.check(), { sent: 2, reason: 'sent' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.subject, '[LiangLab Dashboard] 2 项资产订阅需要处理');
  assert.match(sent[0]?.text ?? '', /B 已过期 2 天/);
  assert.match(sent[0]?.text ?? '', /A 将在 3 天后到期/);
  assert.ok(!(sent[0]?.text ?? '').includes('C'));
  assert.equal(store.getEmailSentIds().length, 2);
  assert.equal(store.getEmailSentDate(), '2026-12-19');

  await notifier.sendTest();
  assert.equal(sent.length, 2);
  assert.equal(sent[1]?.subject, '[LiangLab Dashboard] 邮件提醒测试');

  store.updateSettings({ notifyEnabled: false });
  store.createAsset({ ...baseAsset, name: 'D', nextDate: '2026-12-20', remindDays: [7] });
  assert.deepEqual(await notifier.check(), { sent: 0, reason: 'notify-off' });
  assert.equal(sent.length, 2);

  store.updateSettings({ notifyEnabled: true });
  assert.deepEqual(await notifier.check(), { sent: 0, reason: 'daily-done' });
  assert.equal(sent.length, 2);

  now = new Date('2026-12-20T01:05:00Z'); // 次日 09:05
  assert.deepEqual(await notifier.check(), { sent: 1, reason: 'sent' });
  assert.equal(sent.length, 3);
  assert.match(sent[2]?.text ?? '', /D 今天到期/);
  store.close();
});

test('EmailNotifier 全天检查、每天发送点只发一次，新提醒次日发送', async () => {
  const store = new Store(':memory:');
  store.createAsset({ ...baseAsset, name: 'A', nextDate: '2026-12-26', remindDays: [7] });
  const sent: OutgoingMail[] = [];
  const sender: MailSender = {
    async send(mail) {
      sent.push(mail);
    },
  };
  let now = new Date('2026-12-19T00:00:00Z'); // 08:00 Asia/Shanghai，尚未到 10 点
  const notifier = new EmailNotifier({ config: mailConfig({ sendHour: 10 }), store, sender, now: () => now });

  assert.deepEqual(await notifier.check(), { sent: 0, reason: 'before-hour' });
  assert.equal(sent.length, 0);

  now = new Date('2026-12-19T02:05:00Z'); // 10:05 Asia/Shanghai
  assert.deepEqual(await notifier.check(), { sent: 1, reason: 'sent' });
  assert.equal(sent.length, 1);

  // 当天 10 点后新增的提醒不立即发送，等到次日发送点
  store.createAsset({ ...baseAsset, name: 'B', nextDate: '2026-12-22', remindDays: [7] });
  now = new Date('2026-12-19T07:05:00Z'); // 当天 15:05
  assert.deepEqual(await notifier.check(), { sent: 0, reason: 'daily-done' });
  assert.equal(sent.length, 1);

  now = new Date('2026-12-20T01:55:00Z'); // 次日 09:55
  assert.deepEqual(await notifier.check(), { sent: 0, reason: 'before-hour' });
  assert.equal(sent.length, 1);

  now = new Date('2026-12-20T02:05:00Z'); // 次日 10:05
  assert.deepEqual(await notifier.check(), { sent: 1, reason: 'sent' });
  assert.equal(sent.length, 2);
  assert.match(sent[1]?.subject ?? '', /B 将在 2 天后到期/);

  // 当天发送点已完成，再次检查不重复发送
  assert.deepEqual(await notifier.check(), { sent: 0, reason: 'daily-done' });

  // 没有待发提醒时记录当天已完成
  now = new Date('2026-12-21T02:05:00Z');
  store.updateAsset(store.listAssetsRaw().assets[0]!.id, { nextDate: '2027-01-20' });
  store.updateAsset(store.listAssetsRaw().assets.find((a) => a.name === 'B')!.id, { nextDate: '2027-01-20' });
  assert.deepEqual(await notifier.check(), { sent: 0, reason: 'none' });
  assert.equal(store.getEmailSentDate(), '2026-12-21');
  store.close();
});

test('EmailNotifier 清理已失效阶段并防止并发重复发送', async () => {
  const store = new Store(':memory:');
  const asset = store.createAsset({ ...baseAsset, name: '临时资产', nextDate: '2026-12-26', remindDays: [7] });
  const sent: OutgoingMail[] = [];
  let sendCalls = 0;
  let blockFirst = true;
  const releaseFirst: Array<() => void> = [];
  const sender: MailSender = {
    async send(mail) {
      sendCalls += 1;
      if (blockFirst) {
        blockFirst = false;
        await new Promise<void>((resolve) => {
          releaseFirst.push(resolve);
        });
      }
      sent.push(mail);
    },
  };
  const notifier = new EmailNotifier({
    config: mailConfig(),
    store,
    sender,
    now: () => new Date('2026-12-19T01:05:00Z'),
  });

  const p1 = notifier.check();
  const p2 = notifier.check();
  assert.equal(p1, p2);
  await new Promise((resolve) => setTimeout(resolve, 0));
  releaseFirst.pop()?.();
  assert.deepEqual(await p1, { sent: 1, reason: 'sent' });
  assert.equal(sent.length, 1);
  assert.equal(sendCalls, 1);

  store.updateAsset(asset.id, { nextDate: '2027-01-20' });
  assert.deepEqual(await notifier.check(), { sent: 0, reason: 'daily-done' });
  assert.deepEqual(store.getEmailSentIds(), []);
  store.close();
});

test('mailErrorCode 与 mailErrorMessage 脱敏', () => {
  assert.equal(mailErrorCode({ code: 'EAUTH' }), 'EAUTH');
  assert.equal(mailErrorCode({ code: 'bad code!' }), '');
  assert.equal(mailErrorCode(new Error('x')), '');
  assert.equal(mailErrorMessage({ code: 'EAUTH' }), 'SMTP 认证失败，请检查账号与授权码');
  assert.equal(mailErrorMessage({ code: 'ECONNECTION' }), '无法连接 SMTP 服务器，请检查地址与端口');
  assert.equal(mailErrorMessage({ code: 'ETIMEDOUT' }), '连接 SMTP 服务器超时');
  assert.equal(mailErrorMessage({ code: 'EENVELOPE' }), '发件人或收件人地址被 SMTP 服务器拒绝');
  assert.equal(mailErrorMessage(new Error('secret-pass sender@example.com')), '邮件发送失败，请检查 SMTP 配置');
  assert.equal(buildTestMail(['me@example.com']).to[0], 'me@example.com');
});
