import { clamp, esc, fmtAxis, formatDateTime, fmtPct, fmtTok, formatCountdown, niceMaxValue, pad2 } from '../shared/format';
import { progressBar, todayShanghai } from './lib';
import type { Heatmap, HeatmapDay, UsageDimensionItem, UsageRange, UsageSeriesPoint } from './types';

/* ---------- 迷你折线（服务器面板） ---------- */

export function sparkline(values: number[], color = 'var(--chart-1)'): string {
  const clean = values.filter((v) => Number.isFinite(v));
  if (!clean.length) return '';
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const range = max - min || 1;
  const pts = clean
    .map((v, i) => {
      const x = clean.length === 1 ? 0 : (i / (clean.length - 1)) * 100;
      const y = 25 - ((v - min) / range) * 21;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return `<svg class="spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
}

/* ---------- 24 小时资源趋势折线图 ---------- */

export interface LineSeries {
  name: string;
  color: string;
  data: number[];
}

export function lineChartHTML(series: LineSeries[], labels: string[], ariaLabel: string, yMax = 100): string {
  const n = Math.max(labels.length, ...series.map((s) => s.data.length), 0);
  if (!n) return '';
  const fullLabels = Array.from({ length: n }, (_, i) => labels[i] ?? `${pad2(i)}:00`);
  const xOf = (i: number): number => (n === 1 ? 50 : (i / (n - 1)) * 100);
  const yOf = (v: number): number => 100 - (clamp(v, 0, yMax) / yMax) * 100;

  const smoothPath = (values: number[]): string => {
    const pts = values.map((v, i) => ({ x: xOf(i), y: yOf(v) }));
    const first = pts[0];
    if (!first) return '';
    if (pts.length === 1) return `M ${first.x.toFixed(2)} ${first.y.toFixed(2)}`;
    let d = `M ${first.x.toFixed(2)} ${first.y.toFixed(2)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p1 = pts[i];
      const p2 = pts[i + 1];
      if (!p1 || !p2) continue;
      const p0 = pts[i - 1] ?? p1;
      const p3 = pts[i + 2] ?? p2;
      const c1x = p1.x + (p2.x - p0.x) / 6;
      const c1y = clamp(p1.y + (p2.y - p0.y) / 6, 0, 100);
      const c2x = p2.x - (p3.x - p1.x) / 6;
      const c2y = clamp(p2.y - (p3.y - p1.y) / 6, 0, 100);
      d += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
    }
    return d;
  };

  const paths = series
    .map((s) => {
      if (!s.data.length) return '';
      const line = smoothPath(s.data);
      const lastIdx = s.data.length - 1;
      const area = `${line} L ${xOf(lastIdx).toFixed(2)} 100 L ${xOf(0).toFixed(2)} 100 Z`;
      return `<path d="${area}" fill="${s.color}" fill-opacity="0.085" stroke="none"/>
        <path d="${line}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
    })
    .join('');

  const dots = series
    .map((s) => {
      if (!s.data.length) return '';
      const lastIdx = s.data.length - 1;
      const value = s.data[lastIdx] ?? 0;
      return `<span class="lc-dot" style="left:${xOf(lastIdx).toFixed(2)}%;top:${yOf(value).toFixed(2)}%;--dot:${s.color}"></span>`;
    })
    .join('');

  const hdots = series.map((s, si) => `<span class="lc-hdot" data-i="${si}" style="--dot:${s.color}"></span>`).join('');

  const tickIdx = n >= 24 ? [0, 6, 12, 18] : [0, Math.floor(n / 3), Math.floor((2 * n) / 3)];
  const ticks =
    tickIdx
      .map((idx) => `<span style="left:${xOf(idx).toFixed(2)}%">${esc(fullLabels[idx] ?? '')}</span>`)
      .join('') + '<span style="left:100%">现在</span>';

  const stats = series
    .map((s) => {
      if (!s.data.length) return '';
      const avg = Math.round(s.data.reduce((a, b) => a + b, 0) / s.data.length);
      const peak = Math.max(...s.data);
      return `<span class="lc-stat"><i class="lc-stat-swatch" style="background:${s.color}"></i>${esc(s.name)} 均值 ${avg}% · 峰值 ${peak.toFixed(1)}%</span>`;
    })
    .join('');

  const yLabels = [100, 75, 50, 25, 0].map((p) => `<span>${p === 0 ? '0' : `${Math.round((yMax * p) / 100)}%`}</span>`).join('');

  const payload = esc(
    JSON.stringify({
      labels: fullLabels,
      series: series.map((s) => ({ name: s.name, color: s.color, values: s.data })),
    }),
  );

  return `<div class="line-chart">
    <div class="lc-y">${yLabels}</div>
    <div class="lc-plot" data-lc="${payload}" role="img" aria-label="${esc(ariaLabel)}">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${paths}</svg>
      ${dots}${hdots}
      <span class="lc-cursor" hidden></span>
    </div>
    <div class="lc-x" aria-hidden="true">${ticks}</div>
    <div class="lc-foot">${stats}<span class="lc-hint">悬停查看每小时</span></div>
  </div>`;
}

/* ---------- 柱状图（Token 消耗历史） ---------- */

function usageDate(point: UsageSeriesPoint): string {
  if (/^\d{4}-\d{2}-\d{2}/.test(point.time || '')) return point.time.slice(0, 10);
  return point.label;
}

function hourStart(point: UsageSeriesPoint, index: number): string {
  const m = /T(\d{2}):/.exec(point.time || '');
  if (m?.[1]) return m[1];
  if (/^\d{2}$/.test(point.label || '')) return point.label;
  return pad2(index);
}

function shortDate(date: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(date);
  return m ? `${Number(m[1])}/${Number(m[2])}` : date;
}

export function barChartHTML(series: UsageSeriesPoint[], range: UsageRange): string {
  const values = series.map((p) => Math.max(0, Number(p.value) || 0));
  const maxVal = Math.max(...values, 0.0001);
  const niceMax = niceMaxValue(maxVal);

  const cols = series
    .map((point, i) => {
      const value = values[i] ?? 0;
      let tip: string;
      if (range === 'today') {
        const start = Number(hourStart(point, i));
        const safeStart = Number.isFinite(start) ? start : i;
        tip = `${pad2(safeStart)}:00–${pad2(safeStart + 1)}:00 · ${fmtTok(value)} · ${point.calls} 次调用`;
      } else {
        tip = `${usageDate(point)} · ${fmtTok(value)} · ${point.calls} 次调用`;
      }
      const bar = value > 0 ? `<div class="bc-bar" style="height:${Math.max(2, (value / niceMax) * 100).toFixed(2)}%"></div>` : '';
      return `<div class="bc-col" tabindex="0" data-tip="${esc(tip)}" aria-label="${esc(tip)}">${bar}</div>`;
    })
    .join('');

  const labels = series
    .map((point, i) => {
      let text = '';
      if (range === 'today') {
        if (i % 4 === 0) text = `${hourStart(point, i)}:00`;
      } else if (range === '7d') {
        text = shortDate(usageDate(point));
      } else if (i % 5 === 0) {
        text = shortDate(usageDate(point));
      }
      return `<span>${esc(text)}</span>`;
    })
    .join('');

  return `<div class="bar-chart" role="img" aria-label="Token 消耗趋势图">
    <div class="bc-y"><span>${fmtAxis(niceMax)}</span><span>${fmtAxis(niceMax / 2)}</span><span>0</span></div>
    <div class="bc-main">
      <div class="bc-plot">
        <div class="bc-grid"><i></i><i></i><i></i></div>
        <div class="bc-bars">${cols}</div>
      </div>
      <div class="bc-x">${labels}</div>
    </div>
  </div>`;
}

/* ---------- 横向占比列表（Agent / 模型） ---------- */

export function hbarRowsHTML(items: UsageDimensionItem[], total: number): string {
  if (!items.length) return '<div class="hbar-empty">暂无数据</div>';
  return items
    .map((item) => {
      const pct = total > 0 ? (item.value / total) * 100 : 0;
      const pctText = fmtPct(Math.round(pct * 10) / 10);
      return `<div class="hbar-row">
        <div class="hbar-head"><span class="hbar-name">${esc(item.name)}</span><span class="hbar-val">${fmtTok(item.value)}<small>${pctText}%</small></span></div>
        ${progressBar(pct, 'blue', true)}
      </div>`;
    })
    .join('');
}

/* ---------- 热力图 ---------- */

const MS_DAY = 86_400_000;
export const HEAT_QUANTILES = [0.18, 0.38, 0.58, 0.78] as const;

export interface HeatCell {
  date: string;
  value: number;
  level: number;
  isToday: boolean;
}

type HeatWeek = Array<HeatCell | null>;

export interface HeatWeeksModel {
  full: HeatWeek[];
  compact: HeatWeek[];
}

function parseDateUtc(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date;
}

function isoDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

/** 将后端最近 365 天数据组织为以周一为每列首日、共 52 列的周网格，并按分位映射 l0–l5。 */
export function buildHeatWeeks(heatmap: Heatmap): HeatWeeksModel {
  const today = todayShanghai();
  const todayDate = parseDateUtc(today) ?? new Date();
  const todayDow = (todayDate.getUTCDay() + 6) % 7;
  const start = new Date(todayDate.getTime() - (todayDow + 51 * 7) * MS_DAY);

  const valueByDate = new Map<string, number>();
  const activeValues: number[] = [];
  for (const day of heatmap.days ?? []) {
    const value = Number(day.value) || 0;
    valueByDate.set(day.date, value);
    if (value > 0) activeValues.push(value);
  }
  const sorted = activeValues.slice().sort((a, b) => a - b);
  const allEqual = sorted.length > 0 && sorted[0] === sorted[sorted.length - 1];
  const thresholds = HEAT_QUANTILES.map((q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0);

  const levelOf = (value: number): number => {
    if (!(value > 0)) return 0;
    if (!sorted.length) return 0;
    if (allEqual) return 3;
    let level = 1;
    thresholds.forEach((t, i) => {
      if (value > t) level = i + 2;
    });
    return clamp(level, 1, 5);
  };

  const weeks: HeatWeek[] = [];
  for (let col = 0; col < 52; col++) {
    const week: HeatWeek = [];
    for (let row = 0; row < 7; row++) {
      const date = new Date(start.getTime() + (col * 7 + row) * MS_DAY);
      const key = isoDate(date);
      if (key > today) {
        week.push(null);
        continue;
      }
      const value = valueByDate.get(key) ?? 0;
      week.push({ date: key, value, level: levelOf(value), isToday: key === today });
    }
    weeks.push(week);
  }
  return { full: weeks, compact: weeks.slice(-20) };
}

function monthLabelGapFor(weeks: HeatWeek[], minLabelGap: number): string[] {
  const labels: string[] = [];
  let lastMonth = -1;
  let lastLabelCol = -999;
  weeks.forEach((week, ci) => {
    const firstDay = week.find((cell): cell is HeatCell => cell !== null);
    if (!firstDay) {
      labels.push('');
      return;
    }
    const month = Number(firstDay.date.slice(5, 7)) - 1;
    if (month !== lastMonth) {
      lastMonth = month;
      const probe = weeks[Math.min(weeks.length - 1, minLabelGap - 1)]?.find((cell): cell is HeatCell => cell !== null);
      const probeMonth = probe ? Number(probe.date.slice(5, 7)) - 1 : month;
      if (ci === 0 && month !== probeMonth) {
        labels.push('');
        return;
      }
      if (ci - lastLabelCol >= minLabelGap) {
        labels.push(`${month + 1}月`);
        lastLabelCol = ci;
      } else {
        labels.push('');
      }
    } else {
      labels.push('');
    }
  });
  return labels;
}

function heatVariantHTML(weeks: HeatWeek[], minLabelGap: number): string {
  const labels = monthLabelGapFor(weeks, minLabelGap);
  const cols = weeks
    .map((week) => {
      let cells = '';
      for (const cell of week) {
        if (!cell) {
          cells += '<i class="heat-cell blank" aria-hidden="true"></i>';
          continue;
        }
        const tip = `${cell.date} · ${fmtTok(cell.value)}${cell.isToday ? ' · 今日' : ''}`;
        const levelClass = cell.level === 0 ? 'l0' : `l${cell.level}`;
        cells += `<i class="heat-cell ${levelClass}${cell.isToday ? ' today' : ''}" data-tip="${esc(tip)}" tabindex="0" aria-label="${esc(tip)}"></i>`;
      }
      return `<div class="heat-col">${cells}</div>`;
    })
    .join('');
  return `<div class="heat" style="--heat-weeks:${weeks.length}">
    <div class="heat-months" aria-hidden="true">${labels.map((l) => (l ? `<span>${esc(l)}</span>` : '<span></span>')).join('')}</div>
    <div class="heat-weeks">${cols}</div>
  </div>`;
}

/** 热力图卡片主体（含 full / compact 两套视图与底部说明、图例、同步时间）。 */
export function heatmapBodyHTML(heatmap: Heatmap): string {
  const model = buildHeatWeeks(heatmap);
  const swatches = [1, 2, 3, 4, 5].map((l) => `<i class="heat-sw l${l}"></i>`).join('');
  const syncedAt = heatmap.syncedAt ? `同步于 ${formatDateTime(heatmap.syncedAt)}` : '尚未同步';
  return `<div class="heat-wrap">
    <div class="heat-full">${heatVariantHTML(model.full, 4)}</div>
    <div class="heat-compact">${heatVariantHTML(model.compact, 3)}</div>
    <div class="heat-foot">
      <span class="heat-note">每格代表 1 天，颜色越深表示消耗越高；今日带描边</span>
      <span class="heat-foot-right">
        <span class="heat-legend">少${swatches}多</span>
        <span class="heat-sync">${esc(syncedAt)}</span>
      </span>
    </div>
  </div>`;
}

/* ---------- Tooltip 绑定 ---------- */

export function bindChartTooltip(): void {
  const tip = document.getElementById('chartTip');
  if (!tip) return;
  const TIP_SEL = '.bc-col, .heat-cell[data-tip]';
  const show = (target: Element): void => {
    const text = target.getAttribute('data-tip');
    if (!text) return;
    tip.textContent = text;
    tip.hidden = false;
    const r = target.getBoundingClientRect();
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    let left = r.left + r.width / 2 - tw / 2;
    left = Math.max(8, Math.min(window.innerWidth - tw - 8, left));
    let top = r.top - th - 8;
    if (top < 8) top = r.bottom + 8;
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  };
  const hide = (): void => {
    tip.hidden = true;
  };
  document.addEventListener('mouseover', (e) => {
    const target = e.target instanceof Element ? e.target.closest(TIP_SEL) : null;
    if (target) show(target);
  });
  document.addEventListener('mouseout', (e) => {
    const target = e.target instanceof Element ? e.target.closest(TIP_SEL) : null;
    if (target && !(e.relatedTarget instanceof Node && target.contains(e.relatedTarget))) hide();
  });
  document.addEventListener('focusin', (e) => {
    const target = e.target instanceof Element ? e.target.closest(TIP_SEL) : null;
    if (target) show(target);
  });
  document.addEventListener('focusout', (e) => {
    const target = e.target instanceof Element ? e.target.closest(TIP_SEL) : null;
    if (target) hide();
  });
  window.addEventListener('scroll', hide, true);
}

export function bindLineChartHover(): void {
  const tip = document.getElementById('chartTip');
  if (!tip) return;
  let activePlot: HTMLElement | null = null;
  const clear = (): void => {
    if (!activePlot) return;
    activePlot.classList.remove('is-hover');
    const cur = activePlot.querySelector<HTMLElement>('.lc-cursor');
    if (cur) cur.hidden = true;
    activePlot = null;
    tip.hidden = true;
  };
  document.addEventListener('mousemove', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    const plot = target?.closest<HTMLElement>('.lc-plot[data-lc]') ?? null;
    if (!plot) {
      clear();
      return;
    }
    let payload: { labels?: string[]; series?: Array<{ name: string; values: number[] }> };
    try {
      payload = JSON.parse(plot.getAttribute('data-lc') ?? '') as typeof payload;
    } catch {
      return;
    }
    if (!payload.series?.length || !payload.labels?.length) return;
    const n = payload.labels.length;
    const r = plot.getBoundingClientRect();
    if (!r.width) return;
    const frac = clamp((e.clientX - r.left) / r.width, 0, 1);
    const idx = Math.round(frac * (n - 1));
    const xPct = n === 1 ? 50 : (idx / (n - 1)) * 100;
    const cur = plot.querySelector<HTMLElement>('.lc-cursor');
    if (cur) {
      cur.hidden = false;
      cur.style.left = `${xPct}%`;
    }
    plot.classList.add('is-hover');
    activePlot = plot;
    plot.querySelectorAll<HTMLElement>('.lc-hdot').forEach((dot) => {
      const si = Number(dot.dataset.i);
      const s = payload.series?.[si];
      if (!s) return;
      const v = clamp(Number(s.values[idx]) || 0, 0, 100);
      dot.style.left = `${xPct}%`;
      dot.style.top = `${100 - v}%`;
    });
    const parts = payload.series.map((s) => `${s.name} ${Number(s.values[idx] ?? 0).toFixed(1)}%`);
    tip.textContent = `${payload.labels?.[idx] ?? ''} · ${parts.join(' · ')}`;
    tip.hidden = false;
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    let left = r.left + (xPct / 100) * r.width - tw / 2;
    left = Math.max(8, Math.min(window.innerWidth - tw - 8, left));
    let top = r.top - th - 8;
    if (top < 8) top = r.top + 10;
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  });
  document.addEventListener('mouseleave', clear, true);
  window.addEventListener('scroll', clear, true);
}

export function tickCountdowns(): void {
  const now = Date.now();
  document.querySelectorAll<HTMLElement>('[data-reset-at]').forEach((el) => {
    const target = Number(el.dataset.resetAt);
    if (Number.isFinite(target)) el.textContent = formatCountdown(target - now);
  });
}

export type { HeatmapDay };
