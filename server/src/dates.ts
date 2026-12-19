const MS_DAY = 86_400_000;
const TIMEZONE = 'Asia/Shanghai';

const partsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
  minute: '2-digit',
  second: '2-digit',
});

export interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** 将时刻转换到 Asia/Shanghai 本地时间分量。 */
export function localParts(value: Date | string | number = new Date()): LocalParts {
  const date = value instanceof Date ? value : new Date(value);
  const map: Record<string, string> = {};
  for (const part of partsFormatter.formatToParts(date)) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  return {
    year: Number(map.year ?? 0),
    month: Number(map.month ?? 0),
    day: Number(map.day ?? 0),
    hour: Number(map.hour ?? 0),
    minute: Number(map.minute ?? 0),
    second: Number(map.second ?? 0),
  };
}

/** 本地日期字符串 YYYY-MM-DD（基准时区 Asia/Shanghai）。 */
export function localDateStr(value: Date | string | number = new Date()): string {
  const p = localParts(value);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

export function todayDateStr(now: Date | number = new Date()): string {
  return localDateStr(now);
}

export function isValidDateStr(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** 将 YYYY-MM-DD 解析为 UTC 零点的 Date；非法返回 Invalid Date。 */
export function parseDate(value: string): Date {
  if (!isValidDateStr(value)) return new Date(NaN);
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
}

/** 将 UTC 零点 Date 格式化为 YYYY-MM-DD。 */
export function isoDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MS_DAY);
}

export function addMonths(dateStr: string, months: number): string {
  const date = parseDate(dateStr);
  if (Number.isNaN(date.getTime())) return dateStr;
  const day = date.getUTCDate();
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const targetFirst = new Date(Date.UTC(year, month + months, 1));
  const lastDay = new Date(Date.UTC(targetFirst.getUTCFullYear(), targetFirst.getUTCMonth() + 1, 0)).getUTCDate();
  targetFirst.setUTCDate(Math.min(day, lastDay));
  return isoDate(targetFirst);
}

export type BillingCycle = 'monthly' | 'quarterly' | 'semiannual' | 'yearly';

export function addCycle(dateStr: string, cycle: string): string {
  if (cycle === 'monthly') return addMonths(dateStr, 1);
  if (cycle === 'quarterly') return addMonths(dateStr, 3);
  if (cycle === 'semiannual') return addMonths(dateStr, 6);
  if (cycle === 'yearly') return addMonths(dateStr, 12);
  return dateStr;
}

/** 距下次续费日剩余天数（按本地日历日计算）。 */
export function daysLeft(nextDate: string, today: string = todayDateStr()): number {
  const target = parseDate(nextDate);
  const base = parseDate(today);
  if (Number.isNaN(target.getTime()) || Number.isNaN(base.getTime())) return 0;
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
export function activeRemindThreshold(
  nextDate: string,
  remindDays: number | number[],
  today: string = todayDateStr(),
): number | null {
  const dl = daysLeft(nextDate, today);
  if (dl < 0) return null;
  const days = normalizeRemindDays(remindDays);
  if (days.length === 0) return dl === 0 ? 0 : null;
  const reached = days.filter((d) => d >= dl);
  return reached.length ? Math.min(...reached) : null;
}

export interface AssetStatusInfo {
  key: 'expired' | 'urgent' | 'soon' | 'normal';
  tone: 'red' | 'orange' | 'green';
  urgency: string;
  dl: number;
  tag: string;
}

/** 资产状态判定规则（与前端展示保持一致）。 */
export function assetStatus(
  nextDate: string,
  remindDays: number | number[],
  today: string = todayDateStr(),
): AssetStatusInfo {
  const dl = daysLeft(nextDate, today);
  const remind = maxRemindDays(remindDays);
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

/** 生成以 today 结尾、共 count 天的连续日期（升序）。 */
export function lastNDates(count: number, today: string = todayDateStr()): string[] {
  const base = parseDate(today);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    out.push(isoDate(addDays(base, -i)));
  }
  return out;
}

export { MS_DAY, TIMEZONE };
