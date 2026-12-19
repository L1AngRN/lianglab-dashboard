import nodemailer from 'nodemailer';
import { APP_NAME, type EmailConfig } from './config.js';
import type { AssetRecord, Store } from './db.js';
import { activeRemindThreshold, assetStatus, localDateStr, localParts } from './dates.js';

export interface OutgoingMail {
  to: string[];
  subject: string;
  text: string;
  html: string;
}

export interface MailSender {
  send(mail: OutgoingMail): Promise<void>;
}

/** 创建基于 SMTP 的发送器；实际连接仅在 send() 时建立。 */
export function createSmtpSender(config: EmailConfig): MailSender {
  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.user ? { user: config.user, pass: config.pass } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return {
    async send(mail: OutgoingMail): Promise<void> {
      await transporter.sendMail({
        from: config.from,
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
      });
    },
  };
}

/** 错误信息脱敏：仅返回与配置/网络相关的稳定中文提示，不暴露邮箱地址或服务器细节。 */
export function mailErrorCode(err: unknown): string {
  if (!err || typeof err !== 'object' || !('code' in err)) return '';
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? code : '';
}

export function mailErrorMessage(err: unknown): string {
  const code = mailErrorCode(err);
  if (code === 'EAUTH') return 'SMTP 认证失败，请检查账号与授权码';
  if (code === 'ECONNECTION') return '无法连接 SMTP 服务器，请检查地址与端口';
  if (code === 'ETIMEDOUT' || code === 'ESOCKET') return '连接 SMTP 服务器超时';
  if (code === 'EENVELOPE') return '发件人或收件人地址被 SMTP 服务器拒绝';
  return '邮件发送失败，请检查 SMTP 配置';
}

export interface AssetEmailAlert {
  id: string;
  kind: 'expired' | 'upcoming';
  asset: AssetRecord;
  dl: number;
  threshold: number | null;
  title: string;
}

const CYCLE_LABELS: Record<string, string> = {
  monthly: '月付',
  quarterly: '季付',
  semiannual: '半年付',
  yearly: '年付',
};

/** 生成当前需要邮件提醒的资产阶段（仅资产订阅；与站内通知使用相同的阶段 ID）。 */
export function collectAssetEmailAlerts(assets: AssetRecord[], today: string): AssetEmailAlert[] {
  const alerts: AssetEmailAlert[] = [];
  for (const asset of assets) {
    const st = assetStatus(asset.nextDate, asset.remindDays, today);
    if (st.key === 'normal') continue;
    if (st.key === 'expired') {
      alerts.push({
        id: `asset:${asset.id}:${asset.nextDate}:expired`,
        kind: 'expired',
        asset,
        dl: st.dl,
        threshold: null,
        title: `${asset.name} 已过期 ${Math.abs(st.dl)} 天`,
      });
      continue;
    }
    const threshold = activeRemindThreshold(asset.nextDate, asset.remindDays, today) ?? 0;
    alerts.push({
      id: `asset:${asset.id}:${asset.nextDate}:${threshold}`,
      kind: 'upcoming',
      asset,
      dl: st.dl,
      threshold,
      title: st.dl === 0 ? `${asset.name} 今天到期` : `${asset.name} 将在 ${st.dl} 天后到期`,
    });
  }
  return alerts.sort((a, b) => a.dl - b.dl || a.asset.name.localeCompare(b.asset.name, 'zh'));
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function moneyLabel(asset: AssetRecord): string {
  if (!(asset.amount > 0)) return '免费';
  const amount = Number.isInteger(asset.amount) ? String(asset.amount) : asset.amount.toFixed(2);
  return `${amount} ${asset.currency}`;
}

function cycleLabel(asset: AssetRecord): string {
  return CYCLE_LABELS[asset.cycle] ?? asset.cycle;
}

function alertMeta(alert: AssetEmailAlert): string {
  const asset = alert.asset;
  const provider = asset.provider ? ` · 服务商：${asset.provider}` : '';
  return `分类：${asset.category}${provider}`;
}

function alertCost(alert: AssetEmailAlert): string {
  const asset = alert.asset;
  return `下次续费：${asset.nextDate} · 费用：${moneyLabel(asset)} / ${cycleLabel(asset)}`;
}

export function buildReminderMail(alerts: AssetEmailAlert[], today: string, to: string[]): OutgoingMail {
  const rawSubject =
    alerts.length === 1
      ? `[${APP_NAME}] ${alerts[0]!.title}`
      : `[${APP_NAME}] ${alerts.length} 项资产订阅需要处理`;
  const subject = rawSubject.replace(/[\r\n]+/g, ' ').trim();
  const textLines = [
    `${APP_NAME} 资产订阅提醒`,
    `日期：${today}（Asia/Shanghai）`,
    '',
    ...alerts.flatMap((a) => [`- ${a.title}`, `  ${alertMeta(a)}`, `  ${alertCost(a)}`, '']),
    '请登录控制台查看并处理。',
    '此邮件仅包含资产订阅提醒，由系统自动发送。',
  ];
  const rows = alerts
    .map((a) => {
      const color = a.kind === 'expired' ? '#dc2626' : '#d97706';
      return `<tr>
        <td style="padding:12px 0;border-top:1px solid #e8ebf0">
          <div style="font-size:14px;font-weight:600;color:${color};line-height:1.4">${escapeHtml(a.title)}</div>
          <div style="font-size:12px;color:#667085;margin-top:4px">${escapeHtml(alertMeta(a))}</div>
          <div style="font-size:12px;color:#667085;margin-top:2px">${escapeHtml(alertCost(a))}</div>
        </td>
      </tr>`;
    })
    .join('');
  const html = `<div style="margin:0;padding:24px;background:#f5f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;color:#171a21">
  <div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e0e3e8">
    <div style="padding:16px 22px;background:#171a21;color:#ffffff;font-size:15px;font-weight:600">${escapeHtml(APP_NAME)} · 资产订阅提醒</div>
    <div style="padding:18px 22px">
      <p style="margin:0 0 6px;font-size:13px;color:#667085">以下资产进入提醒窗口或已过期（${escapeHtml(today)}，Asia/Shanghai）：</p>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;margin-top:8px">${rows}</table>
      <p style="margin:16px 0 0;font-size:12px;color:#8a93a2">此邮件仅包含资产订阅提醒，由系统自动发送。</p>
    </div>
  </div>
</div>`;
  return { to, subject, text: textLines.join('\n'), html };
}

export function buildTestMail(to: string[]): OutgoingMail {
  const subject = `[${APP_NAME}] 邮件提醒测试`;
  const text = [
    `${APP_NAME} 邮件提醒测试`,
    '',
    'SMTP 配置正常，资产订阅到期提醒将发送到此邮箱。',
    '此邮件仅用于验证邮件配置，不包含其他类型的告警。',
  ].join('\n');
  const html = `<div style="margin:0;padding:24px;background:#f5f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;color:#171a21">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e0e3e8">
    <div style="padding:16px 22px;background:#171a21;color:#ffffff;font-size:15px;font-weight:600">${escapeHtml(APP_NAME)} · 邮件提醒测试</div>
    <div style="padding:18px 22px;font-size:13px;line-height:1.7">
      <p style="margin:0 0 8px">SMTP 配置正常，资产订阅到期提醒将发送到此邮箱。</p>
      <p style="margin:0;font-size:12px;color:#8a93a2">此邮件仅用于验证邮件配置，不包含其他类型的告警。</p>
    </div>
  </div>
</div>`;
  return { to, subject, text, html };
}

export type EmailCheckReason = 'disabled' | 'notify-off' | 'before-hour' | 'daily-done' | 'none' | 'sent';

export interface EmailCheckResult {
  sent: number;
  reason: EmailCheckReason;
}

export interface EmailNotifierOptions {
  config: EmailConfig;
  store: Store;
  sender?: MailSender;
  now?: () => Date;
}

/** 资产订阅邮件提醒：按提醒阶段去重发送，同一阶段的多次检查不会重复发送。 */
export class EmailNotifier {
  readonly config: EmailConfig;
  private readonly store: Store;
  private readonly sender: MailSender | undefined;
  private readonly now: () => Date;
  private inflight: Promise<EmailCheckResult> | null = null;

  constructor(options: EmailNotifierOptions) {
    this.config = options.config;
    this.store = options.store;
    this.now = options.now ?? (() => new Date());
    this.sender = options.sender ?? (options.config.enabled ? createSmtpSender(options.config) : undefined);
  }

  get configured(): boolean {
    return this.config.enabled;
  }

  get sendHour(): number {
    return this.config.sendHour;
  }

  check(): Promise<EmailCheckResult> {
    if (this.inflight) return this.inflight;
    const run = this.runCheck().finally(() => {
      this.inflight = null;
    });
    this.inflight = run;
    return run;
  }

  private async runCheck(): Promise<EmailCheckResult> {
    if (!this.config.enabled || !this.sender) return { sent: 0, reason: 'disabled' };
    if (this.store.getSettings().notifyEnabled === false) return { sent: 0, reason: 'notify-off' };
    const now = this.now();
    const today = localDateStr(now);
    const alerts = collectAssetEmailAlerts(this.store.listAssetsRaw().assets, today);
    const activeIds = new Set(alerts.map((a) => a.id));
    const stored = this.store.getEmailSentIds();
    const sentIds = new Set(stored.filter((id) => activeIds.has(id)));
    if (sentIds.size !== stored.length) this.store.setEmailSentIds([...sentIds]);
    const pending = alerts.filter((a) => !sentIds.has(a.id));
    if (localParts(now).hour < this.config.sendHour) return { sent: 0, reason: 'before-hour' };
    if (this.store.getEmailSentDate() === today) return { sent: 0, reason: 'daily-done' };
    if (pending.length === 0) {
      this.store.setEmailSentDate(today);
      return { sent: 0, reason: 'none' };
    }
    await this.sender.send(buildReminderMail(pending, today, this.config.to));
    for (const alert of pending) sentIds.add(alert.id);
    this.store.setEmailSentIds([...sentIds]);
    this.store.setEmailSentDate(today);
    return { sent: pending.length, reason: 'sent' };
  }

  async sendTest(): Promise<void> {
    if (!this.config.enabled || !this.sender) throw new Error('email disabled');
    await this.sender.send(buildTestMail(this.config.to));
  }
}
