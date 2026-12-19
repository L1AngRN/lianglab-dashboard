import { clamp, pad2 } from '../shared/format';
import type { Asset, AssetStatusInfo, QuotaProvider, UsageRange } from './types';

export const CYCLES: Record<string, { label: string; short: string }> = {
  monthly: { label: '月付', short: '/月' },
  quarterly: { label: '季付', short: '/季' },
  semiannual: { label: '半年付', short: '/半年' },
  yearly: { label: '年付', short: '/年' },
};

export const CURRENCIES = ['CNY', 'USD', 'EUR', 'JPY', 'HKD'];
export const CATEGORIES = ['域名', 'VPS', '云服务', 'AI 订阅', '手机号', '代理订阅', '其他'];

export const CATEGORY_META: Record<string, { icon: string; tone: string }> = {
  域名: { icon: 'globe', tone: 'blue' },
  VPS: { icon: 'server', tone: 'teal' },
  云服务: { icon: 'cloud', tone: 'blue' },
  'AI 订阅': { icon: 'sparkles', tone: 'violet' },
  手机号: { icon: 'smartphone', tone: 'green' },
  代理订阅: { icon: 'shield', tone: 'orange' },
  其他: { icon: 'package', tone: 'gray' },
};

export const ASSET_ICON_OPTIONS = [
  'globe',
  'server',
  'cloud',
  'sparkles',
  'smartphone',
  'shield',
  'database',
  'bot',
  'zap',
  'layers',
  'wifi',
  'terminal',
  'hard-drive',
  'activity',
  'package',
  'message-square',
  'bird',
];

export const APP_TONES = ['blue', 'violet', 'teal', 'orange', 'green', 'pink', 'gray'];

export const FX_TO_CNY: Record<string, number> = {
  CNY: 1,
  USD: 7.2,
  EUR: 7.8,
  JPY: 0.047,
  HKD: 0.92,
};

export function icon(name: string, size = 16, cls = ''): string {
  const safe = /^[a-z0-9-]+$/.test(name) ? name : 'package';
  const clsAttr = cls ? ` ${cls}` : '';
  return `<svg class="icon${clsAttr}" width="${size}" height="${size}" aria-hidden="true"><use href="#i-${safe}"/></svg>`;
}

const FLAGS: Record<string, string> = {
  us: '<svg viewBox="0 0 18 12" aria-hidden="true"><rect width="18" height="12" fill="#fff"/><g fill="#B22234"><rect width="18" height="0.92" y="0"/><rect width="18" height="0.92" y="1.85"/><rect width="18" height="0.92" y="3.69"/><rect width="18" height="0.92" y="5.54"/><rect width="18" height="0.92" y="7.38"/><rect width="18" height="0.92" y="9.23"/><rect width="18" height="0.92" y="11.08"/></g><rect width="7.2" height="6.46" fill="#3C3B6E"/><g fill="#fff"><circle cx="1.5" cy="1.4" r=".45"/><circle cx="3.6" cy="1.4" r=".45"/><circle cx="5.7" cy="1.4" r=".45"/><circle cx="2.5" cy="2.9" r=".45"/><circle cx="4.6" cy="2.9" r=".45"/><circle cx="1.5" cy="4.4" r=".45"/><circle cx="3.6" cy="4.4" r=".45"/><circle cx="5.7" cy="4.4" r=".45"/><circle cx="2.5" cy="5.7" r=".45"/><circle cx="4.6" cy="5.7" r=".45"/></g></svg>',
  jp: '<svg viewBox="0 0 18 12" aria-hidden="true"><rect width="18" height="12" fill="#fff"/><circle cx="9" cy="6" r="3.2" fill="#BC002D"/></svg>',
  sg: '<svg viewBox="0 0 18 12" aria-hidden="true"><rect width="18" height="12" fill="#fff"/><rect width="18" height="6" fill="#EF3340"/><circle cx="4.4" cy="3" r="2.1" fill="#fff"/><circle cx="5.3" cy="3" r="1.8" fill="#EF3340"/><g fill="#fff"><circle cx="7.3" cy="1.8" r=".4"/><circle cx="8.5" cy="2.4" r=".4"/><circle cx="8" cy="3.6" r=".4"/><circle cx="6.8" cy="3.9" r=".4"/></g></svg>',
  cn: '<svg viewBox="0 0 18 12" aria-hidden="true"><rect width="18" height="12" fill="#DE2910"/><polygon points="3.4,1.4 4.2,3.1 6,3.2 4.6,4.4 5.1,6.1 3.4,5.2 1.8,6.1 2.3,4.4 0.9,3.2 2.7,3.1" fill="#FFDE00"/><g fill="#FFDE00"><circle cx="7.2" cy="1.6" r=".55"/><circle cx="8.6" cy="2.6" r=".55"/><circle cx="8.6" cy="4.3" r=".55"/><circle cx="7.2" cy="5.3" r=".55"/></g></svg>',
  kr: '<svg viewBox="0 0 18 12" aria-hidden="true"><rect width="18" height="12" fill="#fff"/><path d="M9 3.2a2.8 2.8 0 0 0 0 5.6Z" fill="#CD2E3A"/><path d="M9 3.2a2.8 2.8 0 0 1 0 5.6Z" fill="#0047A0"/><g stroke="#111" stroke-width=".7"><path d="M2.4 2.6 4.4 1.2M2.8 3.4 4.8 2M2.1 1.8 4.1.4"/><path d="m13.6 10.8 2-1.4M13.2 10 15.2 8.6M13.9 11.6l2-1.4"/></g></svg>',
  id: '<svg viewBox="0 0 18 12" aria-hidden="true"><rect width="18" height="6" fill="#CE1126"/><rect width="18" height="6" y="6" fill="#fff"/></svg>',
};

export function flag(cc: string): string {
  const svg = FLAGS[cc] ?? '';
  return `<span class="flag">${svg}</span>`;
}

export function dragHandleHTML(): string {
  return `<span class="drag-handle" data-drag-handle title="拖动排序" aria-hidden="true">${icon('grip-vertical', 15)}</span>`;
}

export function usageTone(pct: number): string {
  return pct >= 90 ? 'red' : pct >= 80 ? 'orange' : 'blue';
}

export function progressBar(pct: number, tone = 'blue', thin = false): string {
  const p = clamp(Number(pct) || 0, 0, 100);
  return `<div class="progress${thin ? ' thin' : ''}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(p)}"><div class="progress-fill tone-${tone}" style="width:${p}%"></div></div>`;
}

/* ---------- 日期与资产状态（与后端保持同一判定规则） ---------- */

const MS_DAY = 86_400_000;

let shanghaiDateFormatter: Intl.DateTimeFormat | null = null;

/** 当前日期 YYYY-MM-DD（Asia/Shanghai，与后端判定基准一致）。 */
export function todayShanghai(): string {
  if (!shanghaiDateFormatter) {
    shanghaiDateFormatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  }
  return shanghaiDateFormatter.format(new Date());
}

export function parseIsoDateUtc(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date;
}

export function isoDateUtc(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function shiftIsoDate(value: string, days: number): string {
  const base = parseIsoDateUtc(value);
  if (!base) return value;
  return isoDateUtc(new Date(base.getTime() + days * MS_DAY));
}

export function daysLeft(nextDate: string, today = todayShanghai()): number {
  const target = parseIsoDateUtc(nextDate);
  const base = parseIsoDateUtc(today);
  if (!target || !base) return 0;
  return Math.round((target.getTime() - base.getTime()) / MS_DAY);
}

/** 规范化提醒天数列表：仅保留 0–365 的整数，去重并按从大到小排序。 */
export function normalizeRemindDays(value: unknown): number[] {
  if (typeof value === 'number') return normalizeRemindDays([value]);
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    try {
      return normalizeRemindDays(JSON.parse(trimmed));
    } catch {
      return /^\d+$/.test(trimmed) ? normalizeRemindDays([Number(trimmed)]) : [];
    }
  }
  if (!Array.isArray(value)) return [];
  const out = new Set<number>();
  for (const item of value) {
    const n = typeof item === 'number' ? item : typeof item === 'string' && /^\d+$/.test(item.trim()) ? Number(item) : NaN;
    if (Number.isInteger(n) && n >= 0 && n <= 365) out.add(n);
  }
  return [...out].sort((a, b) => b - a);
}

/** 生效的提醒窗口天数（多选时取最大值；无有效值视为 0）。 */
export function maxRemindDays(value: unknown): number {
  const days = normalizeRemindDays(value);
  return days.length ? Math.max(...days) : 0;
}

/** 当前已进入的最紧提醒阶段：不早于剩余天数的最小提醒天数；无提醒或已过期返回 null。 */
export function activeRemindThreshold(asset: Pick<Asset, 'nextDate' | 'remindDays'>): number | null {
  const dl = daysLeft(asset.nextDate);
  if (dl < 0) return null;
  const days = normalizeRemindDays(asset.remindDays);
  if (!days.length) return dl === 0 ? 0 : null;
  const reached = days.filter((d) => d >= dl);
  return reached.length ? Math.min(...reached) : null;
}

export function assetStatus(asset: Pick<Asset, 'nextDate' | 'remindDays'>): AssetStatusInfo {
  const dl = daysLeft(asset.nextDate);
  const remind = maxRemindDays(asset.remindDays);
  let key: AssetStatusInfo['key'];
  let tone: AssetStatusInfo['tone'];
  let urgency: string;
  if (dl < 0) {
    key = 'expired';
    tone = 'red';
    urgency = '已过期';
  } else if (dl <= remind) {
    if (dl <= 3) {
      key = 'urgent';
      tone = 'orange';
      urgency = '紧急';
    } else {
      key = 'soon';
      tone = 'orange';
      urgency = '即将到期';
    }
  } else {
    key = 'normal';
    tone = 'green';
    urgency = '正常';
  }
  let tag: string;
  if (dl < 0) tag = `已过期 · ${Math.abs(dl)} 天`;
  else if (dl === 0) tag = `${urgency} · 今天`;
  else tag = `${urgency} · ${dl} 天`;
  return { key, tone, urgency, dl, tag };
}

/** 内存/磁盘容量（GiB，保留 1 位小数）；无数据显示 —。 */
export function fmtGiB(value: number | null | undefined): string {
  if (value == null) return '—';
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(1) : '—';
}

export function tokenRangeLabel(range: UsageRange): string {
  return range === 'today' ? '今日' : range === '7d' ? '近 7 天' : '近 30 天';
}

export function tokenTotalLabel(range: UsageRange): string {
  return range === 'today' ? '今日总消耗' : range === '7d' ? '近 7 天消耗' : '近 30 天消耗';
}

export interface ProviderMeta {
  icon: string;
  tone: string;
}

/** 按通用规则为任意 Magpie provider 推导图标与色调，不写死品牌。 */
export function providerMeta(p: Pick<QuotaProvider, 'kind' | 'id' | 'provider' | 'name'>): ProviderMeta {
  const key = `${p.id} ${p.provider} ${p.name}`.toLowerCase();
  if (p.kind === 'balance') return { icon: 'wallet', tone: 'orange' };
  if (/claude|anthropic/.test(key)) return { icon: 'sparkles', tone: 'violet' };
  if (/chatgpt|openai|codex/.test(key)) return { icon: 'bot', tone: 'green' };
  if (/deepseek/.test(key)) return { icon: 'bot', tone: 'blue' };
  if (/openrouter/.test(key)) return { icon: 'layers', tone: 'teal' };
  if (/opencode|code/.test(key)) return { icon: 'terminal', tone: 'blue' };
  if (/gemini|google/.test(key)) return { icon: 'sparkles', tone: 'teal' };
  return { icon: 'sparkles', tone: 'blue' };
}
