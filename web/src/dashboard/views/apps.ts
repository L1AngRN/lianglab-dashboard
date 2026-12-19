import { createApp, deleteApp as apiDeleteApp, errorText, moveApp as apiMoveApp, updateApp } from '../api';
import { esc, hostOf } from '../../shared/format';
import { APP_TONES, ASSET_ICON_OPTIONS, dragHandleHTML, icon } from '../lib';
import { sortedApps } from '../orders';
import { state } from '../state';
import type { AppInfo, AppPayload } from '../types';
import { closeModal, openConfirm, openModal, requestRender, toast } from '../ui';

/* ---------- 筛选 ---------- */

export function filteredApps(): AppInfo[] {
  const f = state.appFilters;
  const q = f.search.trim().toLowerCase();
  return sortedApps().filter((a) => {
    const group = a.group || '其他';
    if (f.group !== 'all' && group !== f.group) return false;
    if (q) {
      const hay = `${a.name} ${a.desc || ''} ${group} ${hostOf(a.url)}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function appsGridInnerHTML(): string {
  const list = filteredApps();
  if (!list.length) {
    const f = state.appFilters;
    const hasFilter = Boolean(f.search) || f.group !== 'all';
    return `<div class="empty-state" style="grid-column:1/-1">
      ${icon('layout-grid', 26)}
      <div class="empty-title">${hasFilter ? '没有匹配的应用' : '还没有应用'}</div>
      <div class="empty-desc">${hasFilter ? '尝试调整搜索关键词或分组' : '添加第一个自建服务入口'}</div>
      ${
        hasFilter
          ? '<button class="btn btn-sm" type="button" data-action="clear-app-filters">清除筛选</button>'
          : `<button class="btn btn-sm btn-primary" type="button" data-action="add-app">${icon('plus', 14)}新增应用</button>`
      }
    </div>`;
  }
  const all = sortedApps();
  return list
    .map((app) => {
      const idx = all.findIndex((x) => x.id === app.id);
      const isFirst = idx === 0;
      const isLast = idx === all.length - 1;
      const online = app.status !== 'offline';
      return `<article class="card app-manage" data-drag-item="${esc(app.id)}">
        <a class="app-open" href="${esc(app.url)}" target="_blank" rel="noopener noreferrer" aria-label="打开 ${esc(app.name)}">
          <div class="app-open-top">
            <span class="tone-tile app-icon-lg tone-${esc(app.tone || 'blue')}">${icon(app.icon || 'layout-grid', 19)}</span>
            <div class="app-open-title"><div class="app-name-lg">${esc(app.name)}</div><div class="app-group">${esc(app.group || '其他')}</div></div>
            <span class="qa-ext">${icon('arrow-up-right', 16)}</span>
          </div>
          <p class="app-desc">${esc(app.desc || '—')}</p>
          <div class="app-open-bottom">
            <span class="qa-domain">${esc(hostOf(app.url))}</span>
            <span class="qa-status"><i class="dot ${online ? 'green' : 'red'}"></i>${online ? '在线' : '离线'}</span>
          </div>
        </a>
        <div class="app-manage-bar">
          <span class="app-order">排序 ${app.order}</span>
          <div class="app-actions">
            ${dragHandleHTML()}
            <button class="icon-btn btn-sm" type="button" data-action="move-app" data-id="${esc(app.id)}" data-dir="-1" title="上移" aria-label="上移 ${esc(app.name)}"${isFirst ? ' disabled' : ''}>${icon('chevron-up', 15)}</button>
            <button class="icon-btn btn-sm" type="button" data-action="move-app" data-id="${esc(app.id)}" data-dir="1" title="下移" aria-label="下移 ${esc(app.name)}"${isLast ? ' disabled' : ''}>${icon('chevron-down', 15)}</button>
            <button class="icon-btn btn-sm" type="button" data-action="edit-app" data-id="${esc(app.id)}" title="编辑" aria-label="编辑 ${esc(app.name)}">${icon('pencil', 15)}</button>
            <button class="icon-btn btn-sm danger" type="button" data-action="delete-app" data-id="${esc(app.id)}" title="删除" aria-label="删除 ${esc(app.name)}">${icon('trash', 15)}</button>
          </div>
        </div>
      </article>`;
    })
    .join('');
}

export function refreshAppsGrid(): void {
  const grid = document.getElementById('appsGrid');
  if (grid) grid.innerHTML = appsGridInnerHTML();
  updateAppCountLabel();
}

export function updateAppCountLabel(): void {
  const el = document.getElementById('appCount');
  if (!el) return;
  el.textContent = `显示 ${filteredApps().length} / ${state.apps.length} 个服务`;
}

export function bindAppsControls(): void {
  const search = document.getElementById('appSearch') as HTMLInputElement | null;
  if (search) {
    search.addEventListener('input', () => {
      state.appFilters.search = search.value;
      refreshAppsGrid();
    });
  }
  const group = document.getElementById('appGroup') as HTMLSelectElement | null;
  if (group) {
    group.addEventListener('change', () => {
      state.appFilters.group = group.value;
      refreshAppsGrid();
    });
  }
}

export function renderAppsPage(): string {
  const groups = Array.from(new Set(state.apps.map((a) => a.group || '其他')));
  const f = state.appFilters;
  return `<div class="page-toolbar">
      <div class="input-wrap search">${icon('search', 15)}<input class="input" id="appSearch" type="search" placeholder="搜索应用名称、描述或域名" value="${esc(f.search)}" aria-label="搜索应用"></div>
      <select class="select" id="appGroup" aria-label="按分组筛选">
        <option value="all">全部分组</option>
        ${groups.map((g) => `<option value="${esc(g)}"${f.group === g ? ' selected' : ''}>${esc(g)}</option>`).join('')}
      </select>
      <div class="spacer"></div>
      <span class="toolbar-count" id="appCount">显示 ${filteredApps().length} / ${state.apps.length} 个服务</span>
      <button class="btn btn-primary" type="button" data-action="add-app">${icon('plus', 15)}新增应用</button>
    </div>
    <div class="apps-grid" id="appsGrid" data-drag-list="apps" data-drag-axis="grid">${appsGridInnerHTML()}</div>`;
}

/* ---------- 新增 / 编辑应用弹窗 ---------- */

export function setAppIcon(ic: string): void {
  const input = document.getElementById('pf-icon') as HTMLInputElement | null;
  if (input) input.value = ic;
  document.querySelectorAll<HTMLElement>('#pf-icon-picker .icon-opt').forEach((b) => {
    const on = b.dataset.icon === ic;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

export function setAppTone(tone: string): void {
  const input = document.getElementById('pf-tone') as HTMLInputElement | null;
  if (input) input.value = tone;
  document.querySelectorAll<HTMLElement>('#pf-tone-group .chip').forEach((c) => {
    const on = c.dataset.tone === tone;
    c.classList.toggle('active', on);
    c.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

export function openAppModal(appId?: string): void {
  const editing = appId ? state.apps.find((a) => a.id === appId) : null;
  const maxOrder = state.apps.reduce((m, a) => Math.max(m, Number(a.order) || 0), 0);
  const a: AppPayload & { id: string | null } = editing
    ? {
        id: editing.id,
        name: editing.name,
        url: editing.url,
        desc: editing.desc,
        group: editing.group || '其他',
        icon: editing.icon || 'layout-grid',
        tone: editing.tone || 'blue',
        order: editing.order,
      }
    : {
        id: null,
        name: '',
        url: '',
        desc: '',
        group: '工具',
        icon: 'layout-grid',
        tone: 'blue',
        order: maxOrder + 1,
      };
  const groups = Array.from(new Set(['AI', '存储', '网络', '监控', '工具', '其他', ...state.apps.map((x) => x.group || '其他')]));
  const iconName = a.icon || 'layout-grid';
  const tone = APP_TONES.includes(a.tone) ? a.tone : 'blue';
  const html = `<div class="modal" role="dialog" aria-modal="true" aria-label="${editing ? '编辑应用' : '新增应用'}">
    <div class="modal-head">
      <h3 class="modal-title">${editing ? '编辑应用' : '新增应用'}</h3>
      <button class="icon-btn" type="button" data-action="close-modal" aria-label="关闭">${icon('x', 16)}</button>
    </div>
    <form class="modal-form" id="appForm" novalidate>
      <div class="modal-body">
        <div class="form-grid">
          <div class="field span2">
            <label for="pf-name">应用名称 *</label>
            <input class="input" id="pf-name" name="name" value="${esc(a.name)}" maxlength="80" placeholder="例如：我的应用" autocomplete="off">
          </div>
          <div class="field span2">
            <label for="pf-url">服务地址 *</label>
            <input class="input" id="pf-url" name="url" type="url" value="${esc(a.url)}" maxlength="500" placeholder="https://...">
          </div>
          <div class="field span2">
            <label for="pf-desc">简短描述</label>
            <input class="input" id="pf-desc" name="desc" value="${esc(a.desc || '')}" maxlength="200" placeholder="例如：AI 对话与知识库">
          </div>
          <div class="field">
            <label for="pf-group">分组</label>
            <input class="input" id="pf-group" name="group" value="${esc(a.group || '其他')}" maxlength="40" list="pf-group-list" placeholder="AI / 存储 / 网络 / 监控">
            <datalist id="pf-group-list">${groups.map((g) => `<option value="${esc(g)}"></option>`).join('')}</datalist>
          </div>
          <div class="field">
            <label for="pf-order">排序（数字越小越靠前）</label>
            <input class="input" id="pf-order" name="order" type="number" min="1" step="1" value="${esc(a.order)}">
          </div>
          <div class="field span2">
            <span class="field-label">图标</span>
            <div class="icon-picker" id="pf-icon-picker">
              ${ASSET_ICON_OPTIONS.map((ic) => `<button type="button" class="icon-opt${ic === iconName ? ' active' : ''}" data-action="set-app-icon" data-icon="${ic}" title="${ic}" aria-label="图标 ${ic}" aria-pressed="${ic === iconName}">${icon(ic, 16)}</button>`).join('')}
            </div>
            <input type="hidden" name="icon" id="pf-icon" value="${esc(iconName)}">
          </div>
          <div class="field span2">
            <span class="field-label">图标色调</span>
            <div class="chip-group" id="pf-tone-group">
              ${APP_TONES.map((t) => `<button type="button" class="chip tone-${t}${t === tone ? ' active' : ''}" data-action="set-app-tone" data-tone="${t}" aria-pressed="${t === tone}"><i class="dot" style="background:var(--tone-fg);margin-right:5px"></i>${t}</button>`).join('')}
            </div>
            <input type="hidden" name="tone" id="pf-tone" value="${esc(tone)}">
          </div>
        </div>
        <div class="form-error" id="appFormError" hidden></div>
      </div>
      <div class="modal-foot">
        ${editing ? `<button class="btn btn-danger" type="button" data-action="delete-app" data-id="${esc(editing.id)}" style="margin-right:auto">${icon('trash', 14)}删除应用</button>` : ''}
        <button class="btn" type="button" data-action="close-modal">取消</button>
        <button class="btn btn-primary" type="submit">${icon('check', 14)}${editing ? '保存修改' : '添加应用'}</button>
      </div>
    </form>
  </div>`;
  openModal(html, () => {
    document.getElementById('pf-name')?.focus();
  });
  const form = document.getElementById('appForm') as HTMLFormElement | null;
  if (!form) return;
  form.dataset.editingId = editing ? editing.id : '';
  form.addEventListener('submit', (e) => {
    void onAppSubmit(e);
  });
}

function showAppFormError(message: string): void {
  const errEl = document.getElementById('appFormError');
  if (!errEl) return;
  errEl.textContent = message;
  errEl.hidden = false;
}

async function onAppSubmit(e: Event): Promise<void> {
  e.preventDefault();
  const form = e.currentTarget as HTMLFormElement | null;
  if (!form || form.dataset.submitting === '1') return;
  const fd = new FormData(form);
  const name = String(fd.get('name') ?? '').trim();
  const url = String(fd.get('url') ?? '').trim();
  const desc = String(fd.get('desc') ?? '').trim();
  const group = String(fd.get('group') ?? '其他').trim() || '其他';
  const iconName = String(fd.get('icon') ?? 'layout-grid');
  const tone = String(fd.get('tone') ?? 'blue');
  const orderRaw = String(fd.get('order') ?? '').trim();
  const order = Number(orderRaw);

  const errors: string[] = [];
  if (!name) errors.push('请填写应用名称');
  else if (name.length > 80) errors.push('应用名称不能超过 80 个字符');
  if (!/^https?:\/\/\S+$/i.test(url) || url.length > 500) errors.push('服务地址需以 http:// 或 https:// 开头且不超过 500 个字符');
  if (desc.length > 200) errors.push('描述不能超过 200 个字符');
  if (group.length > 40) errors.push('分组不能超过 40 个字符');
  if (!Number.isInteger(order) || order < 1) errors.push('排序需为不小于 1 的整数');
  if (errors.length) {
    showAppFormError(errors.join('；'));
    return;
  }
  const errEl = document.getElementById('appFormError');
  if (errEl) errEl.hidden = true;
  const payload: AppPayload = { name, url, desc, group, icon: iconName, tone, order };
  const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  form.dataset.submitting = '1';
  if (submitBtn) submitBtn.disabled = true;
  try {
    const editingId = form.dataset.editingId ?? '';
    if (editingId) {
      const res = await updateApp(editingId, payload);
      state.apps = res.apps;
      state.appsCheckedAt = Date.now();
      closeModal();
      requestRender(true);
      toast('应用已更新');
    } else {
      const res = await createApp(payload);
      state.apps = res.apps;
      state.appsCheckedAt = Date.now();
      closeModal();
      requestRender(true);
      toast('应用已添加');
    }
  } catch (err) {
    form.dataset.submitting = '0';
    if (submitBtn) submitBtn.disabled = false;
    showAppFormError(errorText(err));
  }
}

const movingIds = new Set<string>();

export async function moveAppById(id: string, dir: -1 | 1): Promise<void> {
  if (movingIds.has(id)) return;
  movingIds.add(id);
  try {
    const res = await apiMoveApp(id, dir);
    state.apps = res.apps;
    state.appsCheckedAt = Date.now();
    requestRender(true);
  } catch (err) {
    toast(`移动应用失败：${errorText(err)}`, 'error');
  } finally {
    movingIds.delete(id);
  }
}

export function promptDeleteApp(id: string): void {
  const app = state.apps.find((x) => x.id === id);
  if (!app) return;
  openConfirm({
    title: '删除应用',
    danger: true,
    confirmText: '删除',
    message: `确定删除 <strong>${esc(app.name)}</strong> 吗？此操作不可恢复。`,
    onConfirm: async () => {
      try {
        const res = await apiDeleteApp(id);
        state.apps = res.apps;
        state.appsCheckedAt = Date.now();
        requestRender(true);
        toast('应用已删除', 'info');
      } catch (err) {
        toast(`删除应用失败：${errorText(err)}`, 'error');
      }
    },
  });
}
