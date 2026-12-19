import { esc, fmtTok } from '../../shared/format';
import { heatmapBodyHTML, hbarRowsHTML } from '../charts';
import { icon, tokenRangeLabel } from '../lib';
import { state } from '../state';
import type { UsageRange, UsageView } from '../types';
import { emptyHTML, errorStateHTML, inlineErrorHTML, loadingHTML } from './partials';
import { providerCardHTML } from './quota';
import { tokenBodyHTML } from './token';

function rangeSegmentedHTML(range: UsageRange): string {
  return `<div class="segmented" role="group" aria-label="时间范围">
    ${(
      [
        ['today', '今日'],
        ['7d', '7 天'],
        ['30d', '30 天'],
      ] as const
    )
      .map(
        ([k, l]) =>
          `<button type="button" class="${range === k ? 'active' : ''}" data-action="set-token-range" data-range="${k}" aria-pressed="${range === k}">${l}</button>`,
      )
      .join('')}
  </div>`;
}

function usageRetryAttrs(range: UsageRange): string {
  return `data-range="${range}"`;
}

function dimensionCardInner(range: UsageRange, pick: (usage: UsageView) => UsageView['agents']): string {
  const block = state.usage[range];
  const attrs = usageRetryAttrs(range);
  if (block.data) {
    const stale = block.error ? inlineErrorHTML(block.error, 'retry-usage', attrs) : '';
    return stale + hbarRowsHTML(pick(block.data), block.data.total);
  }
  if (block.error) return errorStateHTML(block.error, 'retry-usage', attrs);
  return loadingHTML('正在加载用量详情…');
}

export function renderAiPage(): string {
  const range = state.tokenRange;

  /* ---------- 额度 / 余额卡片 ---------- */
  const quotasBlock = state.quotas;
  let quotaSections: string;
  if (quotasBlock.data) {
    const stale = quotasBlock.error ? `<div class="span-12">${inlineErrorHTML(quotasBlock.error, 'retry-quotas')}</div>` : '';
    if (quotasBlock.data.length) {
      quotaSections = stale + quotasBlock.data.map((p) => providerCardHTML(p, quotasBlock.fetchedAt ?? null)).join('');
    } else {
      quotaSections = `<section class="card card-pad span-12">${stale}${emptyHTML('sparkles', '暂无额度数据', 'Magpie 当前未返回额度或余额信息')}</section>`;
    }
  } else if (quotasBlock.error) {
    quotaSections = `<section class="card card-pad span-12">${errorStateHTML(quotasBlock.error, 'retry-quotas')}</section>`;
  } else {
    quotaSections = `<section class="card card-pad span-12">${loadingHTML('正在加载 AI 额度…')}</section>`;
  }

  /* ---------- Token 消耗热力图 ---------- */
  const heatBlock = state.heatmap;
  let heatSub = '近一年';
  let heatBody: string;
  if (heatBlock.data) {
    const heat = heatBlock.data;
    const active = heat.activeDays > 0;
    heatSub = active
      ? `近一年 · 活跃 ${heat.activeDays} 天 · 日均 ${fmtTok(heat.avgActive)} · 峰值 ${fmtTok(heat.peak)}`
      : '近一年 · 暂无消耗记录';
    const stale = heatBlock.error ? inlineErrorHTML(heatBlock.error, 'retry-heatmap') : '';
    heatBody =
      stale +
      (active
        ? heatmapBodyHTML(heat)
        : emptyHTML('grid-3x3', '近一年暂无消耗记录', '产生 Token 消耗后，这里会显示每日热力图'));
  } else if (heatBlock.error) {
    heatBody = errorStateHTML(heatBlock.error, 'retry-heatmap');
  } else {
    heatBody = loadingHTML('正在加载 Token 消耗热力图…');
  }
  const heatmapCard = `<section class="card card-pad span-12">
    <div class="card-head">
      <div class="card-title-wrap">${icon('grid-3x3', 16, 'card-title-icon')}<h2 class="card-title">Token 消耗热力图</h2><span class="tag tag-source">Magpie</span></div>
      <div class="card-actions"><span class="card-sub">${esc(heatSub)}</span></div>
    </div>
    ${heatBody}
  </section>`;

  /* ---------- Token 消耗历史 ---------- */
  const usageBlock = state.usage[range];
  const retryAttrs = usageRetryAttrs(range);
  let historyBody: string;
  if (usageBlock.data) {
    const stale = usageBlock.error ? inlineErrorHTML(usageBlock.error, 'retry-usage', retryAttrs) : '';
    historyBody = stale + tokenBodyHTML(usageBlock.data, false);
  } else if (usageBlock.error) {
    historyBody = errorStateHTML(usageBlock.error, 'retry-usage', retryAttrs);
  } else {
    historyBody = loadingHTML('正在加载 Token 消耗历史…');
  }
  const historyCard = `<section class="card card-pad span-12">
    <div class="card-head">
      <div class="card-title-wrap">${icon('trending-up', 16, 'card-title-icon')}<h2 class="card-title">Token 消耗历史</h2><span class="tag tag-source">Magpie</span></div>
      <div class="card-actions">${rangeSegmentedHTML(range)}</div>
    </div>
    ${historyBody}
  </section>`;

  /* ---------- Agent / 模型使用量 ---------- */
  const rangeLabel = tokenRangeLabel(range);
  const agentsCard = `<section class="card card-pad span-6">
    <div class="card-head">
      <div class="card-title-wrap">${icon('bot', 16, 'card-title-icon')}<h2 class="card-title">Agent 使用量</h2><span class="tag tag-source">Magpie</span></div>
      <div class="card-actions"><span class="card-sub">${esc(rangeLabel)}</span></div>
    </div>
    ${dimensionCardInner(range, (u) => u.agents)}
  </section>`;
  const modelsCard = `<section class="card card-pad span-6">
    <div class="card-head">
      <div class="card-title-wrap">${icon('layers', 16, 'card-title-icon')}<h2 class="card-title">模型使用量</h2><span class="tag tag-source">Magpie</span></div>
      <div class="card-actions"><span class="card-sub">${esc(rangeLabel)}</span></div>
    </div>
    ${dimensionCardInner(range, (u) => u.models)}
  </section>`;

  return `<div class="bento">
    ${quotaSections}
    ${heatmapCard}
    ${historyCard}
    ${agentsCard}
    ${modelsCard}
  </div>`;
}
