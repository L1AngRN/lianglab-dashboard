import { esc, fmtPct, fmtTok } from '../../shared/format';
import { barChartHTML, hbarRowsHTML } from '../charts';
import { icon, tokenRangeLabel, tokenTotalLabel } from '../lib';
import type { UsageDimensionItem, UsageView } from '../types';

export function tokenCompareText(usage: UsageView): string {
  if (usage.range === 'today') {
    if (!usage.compare) return '暂无历史对比';
    const delta = Number(usage.compare.deltaPct) || 0;
    const sign = delta >= 0 ? '+' : '';
    return `较前 ${usage.compare.days} 日均值 ${sign}${fmtPct(delta)}%`;
  }
  const days = usage.range === '7d' ? 7 : 30;
  return `日均 ${fmtTok(usage.total / days)}`;
}

function tokenListHTML(title: string, rangeLabel: string, items: UsageDimensionItem[], total: number): string {
  return `<div class="token-list">
    <div class="list-title"><span>${esc(title)}</span><span>${esc(rangeLabel)}</span></div>
    ${hbarRowsHTML(items, total)}
  </div>`;
}

export function tokenListsHTML(usage: UsageView): string {
  const label = tokenRangeLabel(usage.range);
  return `<div class="token-lists">
    ${tokenListHTML('Agent 使用量', label, usage.agents, usage.total)}
    ${tokenListHTML('模型使用量', label, usage.models, usage.total)}
  </div>`;
}

/** Token 摘要 + 柱状图 +（可选）Agent/模型列表；总消耗为 0 时展示空态。 */
export function tokenBodyHTML(usage: UsageView, includeLists: boolean): string {
  const breakdown: Array<[string, number]> = [
    ['输入 Token', usage.input],
    ['输出 Token', usage.output],
    ['缓存读取', usage.cacheRead],
    ['缓存写入', usage.cacheWrite],
  ];
  const breakdownHTML = breakdown
    .map(([label, value]) => `<div class="tb-item"><div class="tb-label">${esc(label)}</div><div class="tb-val">${fmtTok(value)}</div></div>`)
    .join('');

  let chartHTML: string;
  if (usage.total <= 0) {
    chartHTML = `<div class="token-empty">${icon('trending-up', 22)}<span>暂无 Token 消耗记录</span></div>`;
  } else if (usage.series.length) {
    chartHTML = barChartHTML(usage.series, usage.range);
  } else {
    chartHTML = `<div class="token-empty">${icon('trending-up', 22)}<span>暂无 Token 消耗记录</span></div>`;
  }

  return `<div class="token-summary">
      <div class="token-total">
        <div class="token-total-label">${esc(tokenTotalLabel(usage.range))}</div>
        <div class="token-total-value">${fmtTok(usage.total)}</div>
        <div class="token-total-sub">${esc(tokenCompareText(usage))}</div>
      </div>
      <div class="token-breakdown">${breakdownHTML}</div>
    </div>
    ${chartHTML}
    ${includeLists ? tokenListsHTML(usage) : ''}`;
}
