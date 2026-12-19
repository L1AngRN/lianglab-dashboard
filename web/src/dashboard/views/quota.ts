import { clamp, esc, formatDateTime, fmtPct, formatCountdown } from '../../shared/format';
import { icon, progressBar, providerMeta, usageTone } from '../lib';
import type { QuotaProvider, QuotaWindow } from '../types';

function quotaWindowHTML(w: QuotaWindow): string {
  const used = clamp(Number(w.used) || 0, 0, 100);
  const tone = usageTone(used);
  const rawRemain = Number(w.remaining);
  const remain = clamp(Number.isFinite(rawRemain) ? rawRemain : 100 - used, 0, 100);
  const pctCls = used >= 90 ? ' bad' : used >= 80 ? ' warn' : '';
  let resetHTML: string;
  const resetTs = w.resetsAt ? Date.parse(w.resetsAt) : NaN;
  if (w.resetsAt && Number.isFinite(resetTs)) {
    resetHTML = `<span>重置 <span class="countdown" data-reset-at="${resetTs}">${esc(formatCountdown(resetTs - Date.now()))}</span></span>`;
  } else {
    resetHTML = '<span>重置 <span class="countdown countdown-missing">未开始计时</span></span>';
  }
  return `<div class="quota-item">
    <div class="quota-head"><span class="quota-label">${esc(w.label)}</span><span class="quota-pct${pctCls}">${esc(fmtPct(used))}%<small>已用</small></span></div>
    ${progressBar(used, tone)}
    <div class="quota-foot">
      <span>剩余 ${esc(fmtPct(remain))}%</span>
      ${resetHTML}
    </div>
  </div>`;
}

function planWindowsHTML(p: QuotaProvider): string {
  if (!p.windows.length) return '<div class="quota-empty">暂无额度窗口</div>';
  return `<div class="quota-list">${p.windows.map(quotaWindowHTML).join('')}</div>`;
}

function balanceBlockHTML(p: QuotaProvider): string {
  const readAt = p.readAt ? `更新于 ${formatDateTime(p.readAt)}` : '暂无读取时间';
  return `<div class="quota-balance">
    <div class="balance-value">${esc(p.balance ?? '—')}</div>
    <div class="balance-meta"><span>可用余额 · 按量计费</span><span class="balance-read">${esc(readAt)}</span></div>
  </div>`;
}

function providerBodyHTML(p: QuotaProvider): string {
  return p.kind === 'balance' ? balanceBlockHTML(p) : planWindowsHTML(p);
}

/** 总览卡片中的紧凑 provider 区块（通用结构，不写死品牌与数量）。 */
export function providerBlockHTML(p: QuotaProvider): string {
  const meta = providerMeta(p);
  const sub = p.kind === 'balance' ? '按量计费 · 可用余额' : `${p.windows.length} 个额度窗口`;
  return `<div class="quota-provider">
    <div class="quota-provider-head">
      <div class="provider-id">
        <span class="tone-tile tone-${meta.tone}">${icon(meta.icon, 15)}</span>
        <div style="min-width:0">
          <div class="provider-name">${esc(p.name)}</div>
          <div class="provider-sub">${esc(sub)}</div>
        </div>
      </div>
      <span class="tag">${p.kind === 'balance' ? '余额' : '订阅'}</span>
    </div>
    ${providerBodyHTML(p)}
  </div>`;
}

/** AI 用量页的 provider 额度/余额卡片。 */
export function providerCardHTML(p: QuotaProvider, fetchedAt: string | null): string {
  const meta = providerMeta(p);
  const kindLabel = p.kind === 'balance' ? '余额' : '订阅';
  const windowNames = p.windows.map((w) => w.label).join(' / ');
  const sub =
    p.kind === 'balance'
      ? '按量计费 · 可用余额'
      : `${p.windows.length} 个额度窗口${windowNames ? ` · ${windowNames}` : ''}`;
  const updated = fetchedAt ? ` · 更新于 ${formatDateTime(fetchedAt)}` : '';
  return `<section class="card card-pad quota-card-lg span-6">
    <div class="card-head">
      <div class="card-title-wrap">
        <span class="tone-tile tone-${meta.tone}">${icon(meta.icon, 15)}</span>
        <h2 class="card-title">${esc(p.name)}</h2>
        <span class="tag">${kindLabel}</span>
        <span class="tag tag-source">Magpie</span>
      </div>
    </div>
    <div class="quota-provider">
      <div class="quota-provider-head">
        <div class="provider-sub">${esc(sub)}</div>
      </div>
      ${providerBodyHTML(p)}
    </div>
    <div class="ai-footnote">额度由 Magpie 实时读取${esc(updated)}；重置时间为倒计时，页面保持打开时会每秒更新。</div>
  </section>`;
}

export function quotaFootnoteHTML(fetchedAt: string | null): string {
  const updated = fetchedAt ? ` · 更新于 ${formatDateTime(fetchedAt)}` : '';
  return `<div class="ai-footnote">额度与余额由 Magpie 实时读取${esc(updated)}；重置时间为倒计时。</div>`;
}
