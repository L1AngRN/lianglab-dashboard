const ESC_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** HTML 转义；用于所有插入模板的动态字符串（含属性值）。 */
export function esc(value: unknown): string {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ESC_MAP[ch] ?? ch);
}

export function pad2(n: number): string {
  return String(Math.trunc(n)).padStart(2, '0');
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function trimZeros(s: string): string {
  if (!s.includes('.')) return s;
  return s.replace(/\.?0+$/, '');
}

function scaled(value: number, decimalsPerUnit: Array<[number, string, number]>): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  for (const [threshold, suffix, decimals] of decimalsPerUnit) {
    if (abs >= threshold) {
      return `${sign}${trimZeros((abs / threshold).toFixed(decimals))}${suffix}`;
    }
  }
  return `${sign}${Math.round(abs)}`;
}

const TOKEN_UNITS: Array<[number, string, number]> = [
  [1e12, 'T', 2],
  [1e9, 'B', 2],
  [1e6, 'M', 2],
  [1e3, 'K', 1],
];

/** Token 数量统一展示：T/B/M 保留两位小数，K 一位小数，其余整数。 */
export function fmtTok(value: number | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n) || n === 0) return '0';
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(1)}K`;
  return `${sign}${Math.round(abs)}`;
}

/** 坐标轴刻度：与 fmtTok 同量级，但去掉多余尾零。 */
export function fmtAxis(value: number): string {
  const n = Number(value);
  if (!Number.isFinite(n) || n === 0) return '0';
  return scaled(n, TOKEN_UNITS);
}

export const CURRENCY_SYMBOL: Record<string, string> = {
  CNY: '¥',
  USD: '$',
  EUR: '€',
  JPY: '¥',
  HKD: 'HK$',
};

/** 金额展示：符号 + 整数原样 / 小数保留两位。 */
export function fmtMoney(amount: number | null | undefined, currency: string): string {
  const sym = CURRENCY_SYMBOL[currency] ?? '';
  const n = Number(amount) || 0;
  const num = Number.isInteger(n) ? String(n) : n.toFixed(2);
  return sym + num;
}

/** 从 URL 提取主机名；非法 URL 时退化处理。 */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return String(url || '').replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  }
}

/** 百分比（0–100），用于进度条与占比。 */
export function pctOf(used: number | null | undefined, total: number | null | undefined): number {
  const u = Number(used);
  const t = Number(total);
  if (!Number.isFinite(u) || !Number.isFinite(t) || t <= 0) return 0;
  return Math.round((u / t) * 100);
}

/** 去掉不必要小数位的百分比文本。 */
export function fmtPct(value: number | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/** 实时网速：< 0.01 MB/s 时改用 KB/s。 */
export function fmtSpeed(mbps: number | null | undefined): string {
  if (mbps == null) return '—';
  const n = Number(mbps);
  if (!Number.isFinite(n)) return '—';
  if (n < 0.01) return `${trimZeros((n * 1024).toFixed(1))} KB/s`;
  const decimals = n >= 100 ? 1 : n >= 1 ? 2 : 3;
  return `${trimZeros(n.toFixed(decimals))} MB/s`;
}

/** 累计流量：GB，达到 1024 GB 自动转 TB。 */
export function fmtTraffic(gb: number | null | undefined): string {
  if (gb == null) return '—';
  const n = Number(gb);
  if (!Number.isFinite(n)) return '—';
  if (n >= 1024) return `${(n / 1024).toFixed(2)} TB`;
  return `${n.toFixed(2)} GB`;
}

/** 运行时间：秒 → 天/小时/分。 */
export function formatUptime(seconds: number | null | undefined): string {
  if (seconds == null) return '—';
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days > 0) return `${days} 天 ${hours} 小时`;
  if (hours > 0) return `${hours} 小时 ${minutes} 分`;
  return `${minutes} 分`;
}

function toDate(value: string | number | Date | null | undefined): Date | null {
  if (value == null || value === '') return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** ISO 时间 → 本地 MM-DD HH:mm（用于上次在线）。 */
export function formatLastSeen(value: string | null | undefined): string {
  const d = toDate(value);
  if (!d) return '—';
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** ISO 时间 → 本地 YYYY-MM-DD HH:mm:ss（用于数据源检查时间等）。 */
export function formatDateTime(value: string | null | undefined): string {
  const d = toDate(value);
  if (!d) return '—';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** ISO 时间 → 本地 HH:mm:ss（用于余额读取时间）。 */
export function formatTime(value: string | null | undefined): string {
  const d = toDate(value);
  if (!d) return '—';
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** 重置倒计时文案；ms <= 0 表示即将重置。 */
export function formatCountdown(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms <= 0) return '即将重置';
  const total = Math.floor(ms / 1000);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days > 0) return `${days} 天 ${hours} 小时`;
  if (hours > 0) return `${hours} 小时 ${pad2(minutes)} 分`;
  if (minutes > 0) return `${minutes} 分 ${pad2(seconds)} 秒`;
  return `${seconds} 秒`;
}

/** 柱状图纵轴 nice max：1/1.5/2/2.5/3/4/5/6/8/10 × 10^n。 */
export function niceMaxValue(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(value)));
  const n = value / pow;
  const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  const step = steps.find((s) => s >= n - 1e-9) ?? 10;
  return step * pow;
}
