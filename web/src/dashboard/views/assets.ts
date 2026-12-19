import { errorText, createAsset, deleteAsset as apiDeleteAsset, renewAsset as apiRenewAsset, updateAsset } from '../api';
import { esc, fmtMoney } from '../../shared/format';
import {
  ASSET_ICON_OPTIONS,
  assetStatus,
  CATEGORIES,
  CATEGORY_META,
  CURRENCIES,
  CYCLES,
  FX_TO_CNY,
  icon,
  normalizeRemindDays,
  parseIsoDateUtc,
  shiftIsoDate,
  todayShanghai,
} from '../lib';
import { state } from '../state';
import type { Asset, AssetPayload } from '../types';
import { closeModal, openConfirm, openModal, requestRender, toast } from '../ui';

/* ---------- 筛选与排序 ---------- */

export function filteredSortedAssets(): Asset[] {
  const f = state.assetFilters;
  const q = f.search.trim().toLowerCase();
  const list = state.assets.filter((a) => {
    const st = assetStatus(a);
    if (f.category !== 'all' && a.category !== f.category) return false;
    if (f.status === 'expired' && st.key !== 'expired') return false;
    if (f.status === 'due' && !(st.key === 'urgent' || st.key === 'soon')) return false;
    if (f.status === 'normal' && st.key !== 'normal') return false;
    if (q) {
      const hay = `${a.name} ${a.provider || ''} ${a.note || ''} ${a.category}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const sorter = f.sort;
  list.sort((a, b) => {
    if (sorter === 'expiry-desc') return assetStatus(b).dl - assetStatus(a).dl || String(a.name).localeCompare(String(b.name), 'zh');
    if (sorter === 'amount-desc') {
      const av = (Number(a.amount) || 0) * (FX_TO_CNY[a.currency] ?? 1);
      const bv = (Number(b.amount) || 0) * (FX_TO_CNY[b.currency] ?? 1);
      return bv - av || String(a.name).localeCompare(String(b.name), 'zh');
    }
    if (sorter === 'name-asc') return String(a.name).localeCompare(String(b.name), 'zh');
    return assetStatus(a).dl - assetStatus(b).dl || String(a.name).localeCompare(String(b.name), 'zh');
  });
  return list;
}

function categoryMeta(category: string): { icon: string; tone: string } {
  return CATEGORY_META[category] ?? { icon: 'package', tone: 'gray' };
}

function remindDaysLabel(a: Pick<Asset, 'remindDays'>): string {
  const days = normalizeRemindDays(a.remindDays);
  return days.length ? `提前 ${days.join('、')} 天` : '当天';
}

function remindDaysHTML(a: Pick<Asset, 'remindDays'>): string {
  const days = normalizeRemindDays(a.remindDays);
  if (!days.length) return '<span class="remind-none">当天</span>';
  return `<span class="remind-chips">${days.map((d) => `<span class="remind-chip">${d}<i>天</i></span>`).join('')}</span>`;
}

function assetRowHTML(a: Asset): string {
  const st = assetStatus(a);
  const meta = categoryMeta(a.category);
  const ic = a.icon || meta.icon;
  const cycleLabel = CYCLES[a.cycle]?.label ?? a.cycle;
  const linkBtn = a.url
    ? `<a class="icon-btn btn-sm accent" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer" title="打开续费链接" aria-label="打开 ${esc(a.name)} 续费链接">${icon('external-link', 15)}</a>`
    : `<span class="icon-btn btn-sm" title="未设置续费链接" aria-disabled="true" style="opacity:.35">${icon('external-link', 15)}</span>`;
  return `<div class="asset-row" data-id="${esc(a.id)}">
    <div class="ar-asset">
      <span class="tone-tile tone-${meta.tone}">${icon(ic, 16)}</span>
      <div style="min-width:0">
        <div class="ar-name">${esc(a.name)}</div>
        <div class="ar-provider">${esc(a.provider || '—')}${a.note ? ` · ${esc(a.note)}` : ''}</div>
      </div>
    </div>
    <div class="ar-meta">
      <div class="ar-cell ar-cat"><span class="ar-label-m">分类</span><span class="tag">${esc(a.category)}</span></div>
      <div class="ar-cell ar-price"><span class="ar-label-m">费用</span><strong>${fmtMoney(a.amount, a.currency)}</strong><span>${esc(a.currency)} · ${esc(cycleLabel)}</span></div>
      <div class="ar-cell ar-date"><span class="ar-label-m">下次续费</span>${esc(a.nextDate)}</div>
      <div class="ar-cell ar-remind" title="${esc(remindDaysLabel(a))}"><span class="ar-label-m">提醒天数</span>${remindDaysHTML(a)}</div>
      <div class="ar-cell ar-status"><span class="tag tag-${st.tone}">${esc(st.tag)}</span></div>
      <div class="ar-cell ar-auto"><span class="ar-label-m">自动续费</span><span class="ar-auto-val"><i class="dot ${a.autoRenew ? 'blue' : 'gray'}"></i><span>${a.autoRenew ? '自动' : '手动'}</span></span></div>
    </div>
    <div class="ar-actions">
      ${linkBtn}
      <button class="icon-btn btn-sm" type="button" data-action="renew-asset" data-id="${esc(a.id)}" title="标记已续费（按周期顺延）" aria-label="标记 ${esc(a.name)} 已续费">${icon('check', 15)}</button>
      <button class="icon-btn btn-sm" type="button" data-action="edit-asset" data-id="${esc(a.id)}" title="编辑" aria-label="编辑 ${esc(a.name)}">${icon('pencil', 15)}</button>
      <button class="icon-btn btn-sm danger" type="button" data-action="delete-asset" data-id="${esc(a.id)}" title="删除" aria-label="删除 ${esc(a.name)}">${icon('trash', 15)}</button>
    </div>
  </div>`;
}

function assetsListInnerHTML(): string {
  const list = filteredSortedAssets();
  if (!list.length) {
    const f = state.assetFilters;
    const hasFilter = Boolean(f.search) || f.category !== 'all' || f.status !== 'all';
    return `<div class="empty-state">
      ${icon('search', 26)}
      <div class="empty-title">${hasFilter ? '没有匹配的资产' : '还没有资产'}</div>
      <div class="empty-desc">${hasFilter ? '尝试调整搜索关键词或筛选条件' : '添加第一个域名、订阅或服务'}</div>
      ${
        hasFilter
          ? '<button class="btn btn-sm" type="button" data-action="clear-asset-filters">清除筛选</button>'
          : `<button class="btn btn-sm btn-primary" type="button" data-action="open-asset-modal">${icon('plus', 14)}新增资产</button>`
      }
    </div>`;
  }
  return `<div class="asset-head"><span>资产</span><span>分类</span><span>费用</span><span>下次续费</span><span>提醒天数</span><span>状态</span><span>自动续费</span><span style="text-align:right">操作</span></div>${list.map(assetRowHTML).join('')}`;
}

export function refreshAssetsList(): void {
  const card = document.getElementById('assetListCard');
  if (card) card.innerHTML = assetsListInnerHTML();
  updateAssetCountLabel();
}

export function updateAssetCountLabel(): void {
  const el = document.getElementById('assetCount');
  if (!el) return;
  el.textContent = `显示 ${filteredSortedAssets().length} / ${state.assets.length} 项`;
}

export function bindAssetsControls(): void {
  const search = document.getElementById('assetSearch') as HTMLInputElement | null;
  if (search) {
    search.addEventListener('input', () => {
      state.assetFilters.search = search.value;
      refreshAssetsList();
    });
  }
  const cat = document.getElementById('assetCategory') as HTMLSelectElement | null;
  if (cat) {
    cat.addEventListener('change', () => {
      state.assetFilters.category = cat.value;
      refreshAssetsList();
    });
  }
  const st = document.getElementById('assetStatus') as HTMLSelectElement | null;
  if (st) {
    st.addEventListener('change', () => {
      state.assetFilters.status = st.value;
      refreshAssetsList();
    });
  }
  const sort = document.getElementById('assetSort') as HTMLSelectElement | null;
  if (sort) {
    sort.addEventListener('change', () => {
      state.assetFilters.sort = sort.value;
      refreshAssetsList();
    });
  }
}

export function renderAssetsPage(): string {
  const f = state.assetFilters;
  const total = state.assets.length;
  const soon = state.assets.filter((a) => {
    const dl = assetStatus(a).dl;
    return dl >= 0 && dl <= 15;
  }).length;
  const expired = state.assets.filter((a) => assetStatus(a).dl < 0).length;
  const auto = state.assets.filter((a) => a.autoRenew).length;
  return `<div class="mini-stats">
      <div class="mini-stat"><div class="mini-stat-label">全部资产</div><div class="mini-stat-value">${total}</div></div>
      <div class="mini-stat"><div class="mini-stat-label">15 天内到期</div><div class="mini-stat-value${soon ? ' warn' : ''}">${soon}</div></div>
      <div class="mini-stat"><div class="mini-stat-label">已过期</div><div class="mini-stat-value${expired ? ' bad' : ''}">${expired}</div></div>
      <div class="mini-stat"><div class="mini-stat-label">自动续费</div><div class="mini-stat-value">${auto}</div></div>
    </div>
    <div class="page-toolbar">
      <div class="input-wrap search">${icon('search', 15)}<input class="input" id="assetSearch" type="search" placeholder="搜索名称、服务商或备注" value="${esc(f.search)}" aria-label="搜索资产"></div>
      <select class="select" id="assetCategory" aria-label="按分类筛选">
        <option value="all">全部分类</option>
        ${CATEGORIES.map((c) => `<option value="${esc(c)}"${f.category === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}
      </select>
      <select class="select" id="assetStatus" aria-label="按状态筛选">
        ${(
          [
            ['all', '全部状态'],
            ['due', '即将到期'],
            ['expired', '已过期'],
            ['normal', '正常'],
          ] as const
        )
          .map(([v, l]) => `<option value="${v}"${f.status === v ? ' selected' : ''}>${l}</option>`)
          .join('')}
      </select>
      <select class="select" id="assetSort" aria-label="排序方式">
        ${(
          [
            ['expiry-asc', '到期时间：近 → 远'],
            ['expiry-desc', '到期时间：远 → 近'],
            ['amount-desc', '金额：高 → 低'],
            ['name-asc', '名称：A → Z'],
          ] as const
        )
          .map(([v, l]) => `<option value="${v}"${f.sort === v ? ' selected' : ''}>${l}</option>`)
          .join('')}
      </select>
      <div class="spacer"></div>
      <span class="toolbar-count" id="assetCount">显示 ${filteredSortedAssets().length} / ${total} 项</span>
      <button class="btn btn-primary" type="button" data-action="open-asset-modal">${icon('plus', 15)}新增资产</button>
    </div>
    <div class="card asset-list-card" id="assetListCard">${assetsListInnerHTML()}</div>`;
}

/* ---------- 新增 / 编辑资产弹窗 ---------- */

function applyIconPicker(ic: string): void {
  const input = document.getElementById('af-icon') as HTMLInputElement | null;
  if (input) input.value = ic;
  document.querySelectorAll<HTMLElement>('#af-icon-picker .icon-opt').forEach((b) => {
    const on = b.dataset.icon === ic;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

/** 用户主动选择图标：同时标记已手动修改，切换分类时不再自动覆盖。 */
export function setAssetIcon(ic: string): void {
  applyIconPicker(ic);
  const form = document.getElementById('assetForm');
  if (form) form.dataset.iconTouched = 'true';
}

function parseRemindDaysInput(raw: string): { days: number[]; invalid: boolean } {
  const tokens = raw.split(/[\s,，]+/).filter(Boolean);
  const values: number[] = [];
  let invalid = false;
  for (const token of tokens) {
    if (!/^\d+$/.test(token)) {
      invalid = true;
      continue;
    }
    const n = Number(token);
    if (!Number.isInteger(n) || n < 0 || n > 365) {
      invalid = true;
      continue;
    }
    values.push(n);
  }
  return { days: normalizeRemindDays(values), invalid };
}

function syncAssetRemindChips(days: number[]): void {
  document.querySelectorAll<HTMLElement>('#af-remind-chips .chip').forEach((c) => {
    const on = days.includes(Number(c.dataset.days));
    c.classList.toggle('active', on);
    c.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

/** 用户点击快捷天数：多选切换，并同步到输入框。 */
export function toggleAssetRemindDay(days: number): void {
  if (!Number.isInteger(days) || days < 0 || days > 365) return;
  const input = document.getElementById('af-remind') as HTMLInputElement | null;
  const current = parseRemindDaysInput(input?.value ?? '').days;
  const nextSet = new Set(current);
  if (nextSet.has(days)) nextSet.delete(days);
  else nextSet.add(days);
  const next = normalizeRemindDays([...nextSet]);
  if (input) input.value = next.join(',');
  syncAssetRemindChips(next);
}

export function toggleAutoRenewSwitch(el: HTMLElement): void {
  const next = el.getAttribute('aria-checked') !== 'true';
  el.setAttribute('aria-checked', next ? 'true' : 'false');
  const input = document.getElementById('af-auto-input') as HTMLInputElement | null;
  if (input) input.value = next ? 'true' : 'false';
  const txt = document.getElementById('af-auto-text');
  if (txt) txt.textContent = next ? '已开启（仅作标记，不会自动扣款）' : '未开启';
}

export function openAssetModal(assetId?: string): void {
  const editing = assetId ? state.assets.find((a) => a.id === assetId) : null;
  const today = todayShanghai();
  const metaDefault = categoryMeta(editing?.category ?? '域名');
  const selectedRemindDays = editing
    ? normalizeRemindDays(editing.remindDays)
    : normalizeRemindDays(state.settings.defaultRemindDays);
  const a: AssetPayload & { id: string | null } = editing
    ? {
        id: editing.id,
        name: editing.name,
        category: editing.category,
        icon: editing.icon || metaDefault.icon,
        provider: editing.provider,
        amount: editing.amount,
        currency: editing.currency,
        cycle: editing.cycle,
        nextDate: editing.nextDate,
        autoRenew: editing.autoRenew,
        url: editing.url,
        remindDays: selectedRemindDays,
        note: editing.note,
      }
    : {
        id: null,
        name: '',
        category: '域名',
        icon: 'globe',
        provider: '',
        amount: 0,
        currency: 'CNY',
        cycle: 'monthly',
        nextDate: shiftIsoDate(today, 30),
        autoRenew: false,
        url: '',
        remindDays: selectedRemindDays,
        note: '',
      };
  const category = CATEGORIES.includes(a.category) ? a.category : '其他';
  const cycle = CYCLES[a.cycle] ? a.cycle : 'monthly';
  const currency = CURRENCIES.includes(a.currency) ? a.currency : 'CNY';
  const html = `<div class="modal" role="dialog" aria-modal="true" aria-label="${editing ? '编辑资产' : '新增资产'}">
    <div class="modal-head">
      <h3 class="modal-title">${editing ? '编辑资产' : '新增资产'}</h3>
      <button class="icon-btn" type="button" data-action="close-modal" aria-label="关闭">${icon('x', 16)}</button>
    </div>
    <form class="modal-form" id="assetForm" novalidate>
      <div class="modal-body">
        <div class="form-grid">
          <div class="field span2">
            <label for="af-name">服务名称 *</label>
            <input class="input" id="af-name" name="name" value="${esc(a.name)}" placeholder="例如：example.com" maxlength="120" autocomplete="off">
          </div>
          <div class="field">
            <label for="af-category">分类</label>
            <select class="select" id="af-category" name="category">
              ${CATEGORIES.map((c) => `<option value="${esc(c)}"${c === category ? ' selected' : ''}>${esc(c)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="af-provider">服务商</label>
            <input class="input" id="af-provider" name="provider" value="${esc(a.provider)}" placeholder="例如：Cloudflare" maxlength="120">
          </div>
          <div class="field span2">
            <span class="field-label">图标</span>
            <div class="icon-picker" id="af-icon-picker">
              ${ASSET_ICON_OPTIONS.map((ic) => `<button type="button" class="icon-opt${ic === a.icon ? ' active' : ''}" data-action="set-icon" data-icon="${ic}" title="${ic}" aria-label="图标 ${ic}" aria-pressed="${ic === a.icon}">${icon(ic, 16)}</button>`).join('')}
            </div>
            <input type="hidden" name="icon" id="af-icon" value="${esc(a.icon)}">
          </div>
          <div class="field">
            <label for="af-amount">金额</label>
            <div class="amount-row">
              <input class="input" id="af-amount" name="amount" type="number" min="0" max="1000000000" step="0.01" value="${a.amount === 0 ? '' : esc(a.amount)}" placeholder="0.00">
              <select class="select" name="currency" id="af-currency" aria-label="币种">
                ${CURRENCIES.map((c) => `<option value="${c}"${c === currency ? ' selected' : ''}>${c}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="field">
            <label for="af-cycle">计费周期</label>
            <select class="select" id="af-cycle" name="cycle">
              ${Object.keys(CYCLES).map((k) => `<option value="${k}"${k === cycle ? ' selected' : ''}>${esc(CYCLES[k]?.label ?? k)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="af-date">下次续费日期 *</label>
            <input class="input" id="af-date" name="nextDate" type="date" value="${esc(a.nextDate)}">
          </div>
          <div class="field">
            <span class="field-label">自动续费</span>
            <label class="switch-row">
              <button type="button" class="switch" role="switch" id="af-auto" aria-checked="${a.autoRenew ? 'true' : 'false'}" data-action="toggle-switch" aria-label="自动续费"><span></span></button>
              <span id="af-auto-text">${a.autoRenew ? '已开启（仅作标记，不会自动扣款）' : '未开启'}</span>
            </label>
            <input type="hidden" name="autoRenew" id="af-auto-input" value="${a.autoRenew ? 'true' : 'false'}">
          </div>
          <div class="field span2">
            <label for="af-url">自定义续费链接</label>
            <input class="input" id="af-url" name="url" type="url" value="${esc(a.url)}" placeholder="https://..." maxlength="500">
            <span class="field-hint">点击续费入口时将在新标签页打开；留空则不显示续费入口。</span>
          </div>
          <div class="field span2">
            <label for="af-remind">提前提醒天数</label>
            <div class="remind-row">
              <input class="input" id="af-remind" name="remindDays" type="text" value="${esc(a.remindDays.join(','))}" placeholder="如 7,3" maxlength="1600" autocomplete="off" aria-describedby="af-remind-hint">
              <div class="chip-group" id="af-remind-chips" role="group" aria-label="快捷提醒天数">
                ${[1, 3, 7, 15, 30].map((n) => {
                  const active = a.remindDays.includes(n);
                  return `<button type="button" class="chip${active ? ' active' : ''}" data-action="set-remind" data-days="${n}" aria-pressed="${active}">${n} 天</button>`;
                }).join('')}
              </div>
            </div>
            <span class="field-hint" id="af-remind-hint">可多选；也可输入 0–365 的整数并用逗号分隔多个，留空表示仅在到期当天提醒。</span>
          </div>
          <div class="field span2">
            <label for="af-note">备注</label>
            <textarea class="textarea" id="af-note" name="note" maxlength="500" placeholder="可选">${esc(a.note)}</textarea>
          </div>
        </div>
        <div class="form-error" id="assetFormError" hidden></div>
      </div>
      <div class="modal-foot">
        ${editing ? `<button class="btn btn-danger" type="button" data-action="delete-asset" data-id="${esc(editing.id)}" style="margin-right:auto">${icon('trash', 14)}删除资产</button>` : ''}
        <button class="btn" type="button" data-action="close-modal">取消</button>
        <button class="btn btn-primary" type="submit">${icon('check', 14)}${editing ? '保存修改' : '添加资产'}</button>
      </div>
    </form>
  </div>`;
  openModal(html, () => {
    const first = document.getElementById('af-name');
    first?.focus();
  });
  const form = document.getElementById('assetForm') as HTMLFormElement | null;
  if (!form) return;
  form.dataset.editingId = editing ? editing.id : '';
  form.dataset.iconTouched = editing ? 'true' : 'false';
  form.addEventListener('submit', (e) => {
    void onAssetSubmit(e);
  });
  const catSel = document.getElementById('af-category') as HTMLSelectElement | null;
  if (catSel) {
    catSel.addEventListener('change', () => {
      if (form.dataset.editingId) return;
      if (form.dataset.iconTouched === 'true') return;
      const meta = CATEGORY_META[catSel.value];
      if (meta) applyIconPicker(meta.icon);
    });
  }
  const remindInput = document.getElementById('af-remind') as HTMLInputElement | null;
  if (remindInput) {
    remindInput.addEventListener('input', () => {
      syncAssetRemindChips(parseRemindDaysInput(remindInput.value).days);
    });
  }
}

function showAssetFormError(message: string): void {
  const errEl = document.getElementById('assetFormError');
  if (!errEl) return;
  errEl.textContent = message;
  errEl.hidden = false;
}

async function onAssetSubmit(e: SubmitEvent): Promise<void> {
  e.preventDefault();
  const form = e.currentTarget as HTMLFormElement | null;
  if (!form || form.dataset.submitting === '1') return;
  const fd = new FormData(form);
  const name = String(fd.get('name') ?? '').trim();
  const category = String(fd.get('category') ?? '其他');
  const provider = String(fd.get('provider') ?? '').trim();
  const amountRaw = String(fd.get('amount') ?? '').trim();
  const amount = amountRaw === '' ? 0 : Number(amountRaw);
  const currency = String(fd.get('currency') ?? 'CNY');
  const cycle = String(fd.get('cycle') ?? 'monthly');
  const nextDate = String(fd.get('nextDate') ?? '').trim();
  const url = String(fd.get('url') ?? '').trim();
  const remindParsed = parseRemindDaysInput(String(fd.get('remindDays') ?? ''));
  const remindDays = remindParsed.days;
  const note = String(fd.get('note') ?? '').trim();
  const autoRenew = String(fd.get('autoRenew') ?? 'false') === 'true';
  const meta = categoryMeta(category);
  const iconName = String(fd.get('icon') || meta.icon);

  const errors: string[] = [];
  if (!name) errors.push('请填写服务名称');
  else if (name.length > 120) errors.push('服务名称不能超过 120 个字符');
  if (!parseIsoDateUtc(nextDate)) errors.push('请选择合法的下次续费日期');
  if (!Number.isFinite(amount) || amount < 0 || amount > 1e9) errors.push('金额需为 0–1000000000 之间的数字');
  if (url && (!/^https?:\/\/\S+$/i.test(url) || url.length > 500)) errors.push('续费链接需以 http:// 或 https:// 开头且不超过 500 个字符');
  if (remindParsed.invalid) errors.push('提前提醒天数需为 0–365 的整数，多个可用逗号分隔');
  if (provider.length > 120) errors.push('服务商不能超过 120 个字符');
  if (note.length > 500) errors.push('备注不能超过 500 个字符');
  if (errors.length) {
    showAssetFormError(errors.join('；'));
    return;
  }
  const errEl = document.getElementById('assetFormError');
  if (errEl) errEl.hidden = true;
  const payload: AssetPayload = {
    name,
    category,
    icon: iconName,
    provider,
    amount,
    currency,
    cycle,
    nextDate,
    autoRenew,
    url,
    remindDays,
    note,
  };
  const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  form.dataset.submitting = '1';
  if (submitBtn) submitBtn.disabled = true;
  try {
    const editingId = form.dataset.editingId ?? '';
    if (editingId) {
      const res = await updateAsset(editingId, payload);
      state.assets = state.assets.map((a) => (a.id === editingId ? res.asset : a));
      closeModal();
      requestRender(true);
      toast('资产已更新');
    } else {
      const res = await createAsset(payload);
      state.assets = [...state.assets, res.asset];
      if (state.assetOrder.length > 0) state.assetOrder = [...state.assetOrder, res.asset.id];
      closeModal();
      requestRender(true);
      toast('资产已添加');
    }
  } catch (err) {
    form.dataset.submitting = '0';
    if (submitBtn) submitBtn.disabled = false;
    showAssetFormError(errorText(err));
  }
}

/* ---------- 续费 / 删除 ---------- */

const renewingIds = new Set<string>();

export async function renewAssetById(id: string): Promise<void> {
  if (renewingIds.has(id)) return;
  renewingIds.add(id);
  try {
    const res = await apiRenewAsset(id);
    state.assets = state.assets.map((a) => (a.id === id ? res.asset : a));
    requestRender(true);
    toast(`已标记续费，${res.asset.name} 下次续费日期顺延至 ${res.asset.nextDate}`);
  } catch (err) {
    toast(`标记续费失败：${errorText(err)}`, 'error');
  } finally {
    renewingIds.delete(id);
  }
}

export function promptDeleteAsset(id: string): void {
  const a = state.assets.find((x) => x.id === id);
  if (!a) return;
  openConfirm({
    title: '删除资产',
    danger: true,
    confirmText: '删除',
    message: `确定删除 <strong>${esc(a.name)}</strong> 吗？删除后该资产的续费记录将从控制台移除。`,
    onConfirm: async () => {
      try {
        const res = await apiDeleteAsset(id);
        state.assets = state.assets.filter((x) => x.id !== id);
        state.assetOrder = res.assetOrder ?? state.assetOrder.filter((x) => x !== id);
        requestRender(true);
        toast('资产已删除', 'info');
      } catch (err) {
        toast(`删除资产失败：${errorText(err)}`, 'error');
      }
    },
  });
}

