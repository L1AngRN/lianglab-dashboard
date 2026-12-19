import { esc } from '../shared/format';
import { applyThemeToDocument, isThemePref, resolveTheme, saveThemePref } from '../shared/theme';
import { icon } from './lib';
import { state, writeSidebarCollapsed } from './state';
import type { PageKey } from './types';

export const PAGE_META: Record<PageKey, { title: string }> = {
  overview: { title: '总览' },
  assets: { title: '资产订阅' },
  servers: { title: '服务器' },
  ai: { title: 'AI 用量' },
  apps: { title: '应用服务' },
  settings: { title: '设置' },
};

export function isPageKey(value: unknown): value is PageKey {
  return typeof value === 'string' && value in PAGE_META;
}

type Renderer = (force: boolean) => void;
let renderer: Renderer | null = null;

export function setRenderer(fn: Renderer): void {
  renderer = fn;
}

/** 请求重渲染；force=false 为轮询软刷新（弹窗/菜单打开或输入聚焦时由渲染器跳过）。 */
export function requestRender(force = true): void {
  renderer?.(force);
}

export function isAnyModalOpen(): boolean {
  const root = document.getElementById('modalRoot');
  if (!root || root.hidden) return false;
  return true;
}

export function isAnyMenuOpen(): boolean {
  return document.querySelector('.menu.open') !== null;
}

export function isInteractionBusy(): boolean {
  if (isAnyModalOpen() || isAnyMenuOpen()) return true;
  if (document.getElementById('app')?.classList.contains('mobile-nav-open')) return true;
  const active = document.activeElement;
  if (active instanceof HTMLElement) {
    const tag = active.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (active.isContentEditable) return true;
  }
  return false;
}

/* ---------- 主题 ---------- */

const THEME_ICON: Record<string, string> = { light: 'sun', dark: 'moon', system: 'monitor' };

export function applyTheme(): void {
  const pref = state.themePref;
  applyThemeToDocument(resolveTheme(pref));
  document.documentElement.dataset.themePref = pref;
  const use = document.querySelector('#themeBtnIcon use');
  if (use) use.setAttribute('href', `#i-${THEME_ICON[pref] ?? 'monitor'}`);
  document.querySelectorAll<HTMLElement>('#themeMenu .menu-item').forEach((el) => {
    el.classList.toggle('active', el.dataset.theme === pref);
  });
}

export function setTheme(pref: string | undefined): void {
  if (!isThemePref(pref)) return;
  state.themePref = pref;
  saveThemePref(pref);
  applyTheme();
  closeMenus();
  if (state.page === 'settings') requestRender(true);
}

/* ---------- 菜单与导航 ---------- */

export function closeMenus(): void {
  document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open'));
  for (const id of ['themeBtn', 'notifBtn', 'userBtn']) {
    const btn = document.getElementById(id);
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }
}

export function toggleMenu(btnId: string, menuId: string): void {
  const menu = document.getElementById(menuId);
  const btn = document.getElementById(btnId);
  if (!menu || !btn) return;
  const wasOpen = menu.classList.contains('open');
  closeMenus();
  if (!wasOpen) {
    menu.classList.add('open');
    btn.setAttribute('aria-expanded', 'true');
  }
}

export function openMobileNav(): void {
  document.getElementById('app')?.classList.add('mobile-nav-open');
}

export function closeMobileNav(): void {
  document.getElementById('app')?.classList.remove('mobile-nav-open');
}

export function applySidebarState(): void {
  const app = document.getElementById('app');
  if (!app) return;
  app.classList.toggle('collapsed', state.sidebarCollapsed);
  const use = document.querySelector('#sidebarToggleIcon use');
  if (use) use.setAttribute('href', state.sidebarCollapsed ? '#i-panel-open' : '#i-panel-close');
  const label = document.querySelector('#sidebarToggle span');
  if (label) label.textContent = state.sidebarCollapsed ? '展开侧边栏' : '折叠侧边栏';
  const btn = document.getElementById('sidebarToggle');
  if (btn) btn.setAttribute('aria-label', state.sidebarCollapsed ? '展开侧边栏' : '折叠侧边栏');
}

export function toggleSidebar(): void {
  state.sidebarCollapsed = !state.sidebarCollapsed;
  writeSidebarCollapsed(state.sidebarCollapsed);
  applySidebarState();
}

let pendingAnchor: string | null = null;

export function consumePendingAnchor(): string | null {
  const anchor = pendingAnchor;
  pendingAnchor = null;
  return anchor;
}

export function scrollToAnchor(id: string): void {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function navigate(page: PageKey, anchor?: string | null): void {
  if (!isPageKey(page)) return;
  const target = `#/${page}`;
  if (location.hash === target) {
    requestRender(true);
    if (anchor) requestAnimationFrame(() => scrollToAnchor(anchor));
  } else {
    pendingAnchor = anchor ?? null;
    location.hash = target;
  }
}

/* ---------- Toast ---------- */

export function toast(msg: string, type: 'success' | 'error' | 'info' = 'success'): void {
  const stack = document.getElementById('toastStack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = `toast${type === 'error' ? ' error' : type === 'info' ? ' info' : ''}`;
  const ic = type === 'error' ? 'circle-alert' : type === 'info' ? 'info' : 'circle-check';
  el.innerHTML = `${icon(ic, 16)}<span></span>`;
  const text = el.querySelector('span');
  if (text) text.textContent = msg;
  else el.textContent = msg;
  stack.appendChild(el);
  window.setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity .2s';
    window.setTimeout(() => el.remove(), 220);
  }, 3200);
}

/* ---------- 弹窗 ---------- */

interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  danger?: boolean;
  onConfirm?: () => void | Promise<void>;
}

let confirmHandler: (() => void | Promise<void>) | null = null;

export function openModal(html: string, onOpen?: () => void): void {
  const root = document.getElementById('modalRoot');
  if (!root) return;
  root.innerHTML = html;
  root.hidden = false;
  document.body.classList.add('modal-open');
  closeMenus();
  if (onOpen) onOpen();
}

export function closeModal(): void {
  const root = document.getElementById('modalRoot');
  if (!root) return;
  root.hidden = true;
  root.innerHTML = '';
  document.body.classList.remove('modal-open');
  confirmHandler = null;
}

export function openConfirm(opts: ConfirmOptions): void {
  const html = `<div class="modal modal-sm" role="dialog" aria-modal="true" aria-label="${esc(opts.title)}">
    <div class="modal-head"><h3 class="modal-title">${esc(opts.title)}</h3><button class="icon-btn" type="button" data-action="close-modal" aria-label="关闭">${icon('x', 16)}</button></div>
    <div class="confirm-body">${opts.message}</div>
    <div class="modal-foot">
      <button class="btn" type="button" data-action="close-modal">取消</button>
      <button class="btn ${opts.danger ? 'btn-danger' : 'btn-primary'}" type="button" data-action="confirm-ok">${esc(opts.confirmText || '确认')}</button>
    </div>
  </div>`;
  openModal(html, () => {
    const btn = document.querySelector<HTMLButtonElement>('.modal [data-action="confirm-ok"]');
    btn?.focus();
  });
  confirmHandler = opts.onConfirm ?? null;
}

/** 执行确认弹窗的回调；调用方应先关闭弹窗。 */
export function runConfirm(): void {
  const fn = confirmHandler;
  confirmHandler = null;
  if (!fn) return;
  void Promise.resolve(fn()).catch(() => undefined);
}
