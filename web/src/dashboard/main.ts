import { watchSystemTheme } from '../shared/theme';
import {
  markAllNotifsRead,
  markNotifRead,
  renderNavBadge,
  renderNotifList,
  updateNotificationViews,
} from './alerts';
import { bindChartTooltip, bindLineChartHover, tickCountdowns } from './charts';
import {
  ensurePageData,
  loadBootstrap,
  loadHeatmap,
  loadQuotas,
  loadServers,
  loadSourcesStatus,
  loadUsage,
  retryBootstrap,
  selectTokenRange,
  startPolling,
} from './data';
import { bindSortableDrag } from './drag';
import { icon } from './lib';
import { restoreAssetOrder } from './orders';
import {
  DEFAULT_APP_FILTERS,
  DEFAULT_ASSET_FILTERS,
  isPageAvailable,
  state,
} from './state';
import type { PageKey, UsageRange } from './types';
import {
  applySidebarState,
  applyTheme,
  closeMenus,
  closeModal,
  closeMobileNav,
  consumePendingAnchor,
  isAnyModalOpen,
  isInteractionBusy,
  isPageKey,
  navigate,
  openMobileNav,
  PAGE_META,
  requestRender,
  runConfirm,
  scrollToAnchor,
  setRenderer,
  setTheme,
  toggleMenu,
  toggleSidebar,
} from './ui';
import { renderAiPage } from './views/ai';
import {
  bindAppsControls,
  moveAppById,
  openAppModal,
  promptDeleteApp,
  renderAppsPage,
  setAppIcon,
  setAppTone,
  updateAppCountLabel,
} from './views/apps';
import {
  bindAssetsControls,
  openAssetModal,
  promptDeleteAsset,
  renderAssetsPage,
  renewAssetById,
  setAssetIcon,
  toggleAssetRemindDay,
  toggleAutoRenewSwitch,
  updateAssetCountLabel,
} from './views/assets';
import { renderOverview } from './views/overview';
import { errorStateHTML, loadingHTML } from './views/partials';
import { renderServersPage } from './views/servers';
import {
  renderSettingsPage,
  sendTestEmail,
  setDefaultRemind,
  toggleSetting,
} from './views/settings';

const RENDERERS: Record<PageKey, () => string> = {
  overview: renderOverview,
  assets: renderAssetsPage,
  servers: renderServersPage,
  ai: renderAiPage,
  apps: renderAppsPage,
  settings: renderSettingsPage,
};

function applyPageChrome(page: PageKey): void {
  const meta = PAGE_META[page];
  document.title = `${meta.title} · LiangLab Dashboard`;
  const title = document.getElementById('pageTitle');
  if (title) title.textContent = meta.title;
  document.querySelectorAll<HTMLElement>('.nav-item[data-page]').forEach((item) => {
    const key = item.dataset.page as PageKey;
    const hidden = state.boot.loaded && !isPageAvailable(key);
    item.hidden = hidden;
    const active = !hidden && key === page;
    item.classList.toggle('active', active);
    if (active) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });
}

function renderSourceHealth(): void {
  const dot = document.getElementById('sourceHealthDot');
  const text = document.getElementById('sourceHealthText');
  if (!dot || !text) return;
  const k = state.sources.komari;
  const m = state.sources.magpie;
  if (!k || !m) {
    dot.className = 'dot orange';
    text.textContent = '数据源连接中';
    return;
  }
  if (!k.configured && !m.configured) {
    dot.className = 'dot';
    text.textContent = '未接入数据源';
    return;
  }
  const kEnabled = k.configured && state.settings.serverMonitorEnabled !== false;
  const mEnabled = m.configured && state.settings.aiUsageEnabled !== false;
  if (!kEnabled && !mEnabled) {
    dot.className = 'dot';
    text.textContent = '数据源已在设置中关闭';
    return;
  }
  const healthText = (s: typeof k, name: string): { dotClass: string; text: string } => {
    if (!s.ok && !s.error) return { dotClass: 'dot', text: `${name} 待检查` };
    return s.ok
      ? { dotClass: 'dot green', text: `${name} 正常` }
      : { dotClass: 'dot orange', text: `${name} 连接异常` };
  };
  if (kEnabled && mEnabled) {
    if (k.ok && m.ok) {
      dot.className = 'dot green';
      text.textContent = 'Komari · Magpie 正常';
    } else if ((!k.ok && !k.error) || (!m.ok && !m.error)) {
      dot.className = 'dot';
      text.textContent = '数据源待检查';
    } else {
      dot.className = 'dot orange';
      text.textContent = 'Komari · Magpie 部分异常';
    }
    return;
  }
  const enabledOne = kEnabled ? k : m;
  const enabledName = kEnabled ? 'Komari' : 'Magpie';
  const result = healthText(enabledOne, enabledName);
  dot.className = result.dotClass;
  text.textContent = result.text;
}

function renderView(force = true): void {
  if (!force && isInteractionBusy()) return;
  const view = document.getElementById('view');
  if (!view) return;
  let page = state.page;
  if (state.boot.loaded && !isPageAvailable(page)) {
    page = 'overview';
    state.page = 'overview';
    if (location.hash !== '#/overview') history.replaceState(null, '', '#/overview');
  }
  applyPageChrome(page);

  if (!state.boot.loaded) {
    if (state.boot.error && !state.boot.loading) {
      view.innerHTML = `<div class="bento">
        <section class="card card-pad span-12">
          <div class="card-head"><div class="card-title-wrap">${icon('alert-triangle', 16, 'card-title-icon')}<h2 class="card-title">控制台加载失败</h2></div></div>
          ${errorStateHTML(state.boot.error, 'retry-bootstrap')}
        </section>
      </div>`;
    } else {
      view.innerHTML = `<div class="bento"><section class="card card-pad span-12">${loadingHTML('正在初始化控制台…')}</section></div>`;
    }
    renderSourceHealth();
    updateNotificationViews();
    return;
  }

  const html = RENDERERS[page]();
  view.innerHTML = html;
  if (page === 'assets') {
    bindAssetsControls();
    updateAssetCountLabel();
  } else if (page === 'apps') {
    bindAppsControls();
    updateAppCountLabel();
  }
  renderSourceHealth();
  updateNotificationViews();
  renderNavBadge();
  tickCountdowns();
  closeMenus();
  const tip = document.getElementById('chartTip');
  if (tip) tip.hidden = true;
}

/* ---------- 路由 ---------- */

function normalizeHashRoute(): PageKey {
  const raw = location.hash;
  const match = /^#\/([a-z]+)$/.exec(raw);
  const key = match?.[1];
  if (isPageKey(key)) return key;
  history.replaceState(null, '', '#/overview');
  return 'overview';
}

function onHashChange(): void {
  const next = normalizeHashRoute();
  const changed = next !== state.page;
  state.page = next;
  const anchor = consumePendingAnchor();
  closeMenus();
  closeMobileNav();
  if (changed) window.scrollTo(0, 0);
  renderView(true);
  if (state.boot.loaded) ensurePageData(state.page);
  if (anchor) {
    requestAnimationFrame(() => scrollToAnchor(anchor));
  }
}

/* ---------- 事件委托 ---------- */

function asUsageRange(value: string | undefined): UsageRange | null {
  return value === 'today' || value === '7d' || value === '30d' ? value : null;
}

function handleAction(el: HTMLElement): void {
  const action = el.dataset.action;
  if (!action) return;
  const id = el.dataset.id ?? '';
  switch (action) {
    case 'set-theme':
      setTheme(el.dataset.theme);
      break;
    case 'toggle-switch':
      toggleAutoRenewSwitch(el);
      break;
    case 'set-icon':
      setAssetIcon(el.dataset.icon ?? '');
      break;
    case 'set-remind':
      toggleAssetRemindDay(Number(el.dataset.days));
      break;
    case 'open-asset-modal':
      openAssetModal();
      break;
    case 'edit-asset':
      openAssetModal(id);
      break;
    case 'delete-asset':
      promptDeleteAsset(id);
      break;
    case 'renew-asset':
      void renewAssetById(id);
      break;
    case 'clear-asset-filters':
      state.assetFilters = { ...DEFAULT_ASSET_FILTERS };
      requestRender(true);
      break;
    case 'set-app-icon':
      setAppIcon(el.dataset.icon ?? '');
      break;
    case 'set-app-tone':
      setAppTone(el.dataset.tone ?? '');
      break;
    case 'add-app':
      openAppModal();
      break;
    case 'edit-app':
      openAppModal(id);
      break;
    case 'delete-app':
      promptDeleteApp(id);
      break;
    case 'move-app': {
      const dir = Number(el.dataset.dir) === -1 ? -1 : 1;
      void moveAppById(id, dir);
      break;
    }
    case 'clear-app-filters':
      state.appFilters = { ...DEFAULT_APP_FILTERS };
      requestRender(true);
      break;
    case 'close-modal':
      closeModal();
      break;
    case 'confirm-ok':
      runConfirm();
      closeModal();
      break;
    case 'open-notif': {
      const page = el.dataset.page;
      markNotifRead(id, isPageKey(page) ? page : 'overview');
      break;
    }
    case 'read-all-notifs':
      markAllNotifsRead();
      break;
    case 'go-settings':
      closeMenus();
      navigate('settings', el.dataset.anchor ?? null);
      break;
    case 'reset-asset-order':
      void restoreAssetOrder();
      break;
    case 'toggle-setting':
      void toggleSetting(el.dataset.setting ?? '');
      break;
    case 'set-default-remind':
      void setDefaultRemind(Number(el.dataset.days));
      break;
    case 'send-test-email':
      void sendTestEmail(el);
      break;
    case 'set-token-range': {
      const range = asUsageRange(el.dataset.range);
      if (range) selectTokenRange(range);
      break;
    }
    case 'refresh-sources':
      void loadSourcesStatus({ manual: true });
      break;
    case 'retry-bootstrap':
      retryBootstrap();
      break;
    case 'retry-servers':
      void loadServers();
      break;
    case 'retry-quotas':
      void loadQuotas();
      break;
    case 'retry-heatmap':
      void loadHeatmap();
      break;
    case 'retry-usage': {
      const range = asUsageRange(el.dataset.range) ?? state.tokenRange;
      void loadUsage(range);
      break;
    }
    default:
      break;
  }
}

function onDocumentClick(e: MouseEvent): void {
  const target = e.target instanceof Element ? e.target : null;
  if (!target) return;
  if (!target.closest('.dropdown')) closeMenus();
  if (target.closest('.nav-item')) closeMobileNav();
  const actionEl = target.closest<HTMLElement>('[data-action]');
  if (!actionEl) return;
  if (actionEl instanceof HTMLButtonElement && actionEl.disabled) return;
  if (actionEl.getAttribute('aria-disabled') === 'true') return;
  handleAction(actionEl);
}

function toggleDropdown(btnId: string, menuId: string, beforeOpen?: () => void): void {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (beforeOpen) beforeOpen();
    toggleMenu(btnId, menuId);
  });
}

function bindEvents(): void {
  document.addEventListener('click', onDocumentClick);
  window.addEventListener('hashchange', onHashChange);

  toggleDropdown('themeBtn', 'themeMenu');
  toggleDropdown('notifBtn', 'notifMenu', () => renderNotifList());
  toggleDropdown('userBtn', 'userMenu');

  document.getElementById('mobileMenuBtn')?.addEventListener('click', () => openMobileNav());
  document.getElementById('sidebarBackdrop')?.addEventListener('click', () => closeMobileNav());
  document.getElementById('sidebarToggle')?.addEventListener('click', () => toggleSidebar());

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (isAnyModalOpen()) {
      closeModal();
      return;
    }
    closeMenus();
    closeMobileNav();
  });

  bindChartTooltip();
  bindLineChartHover();
  bindSortableDrag();
  window.setInterval(tickCountdowns, 1000);
}

function init(): void {
  applyTheme();
  applySidebarState();
  setRenderer((force) => renderView(force));
  state.page = normalizeHashRoute();
  bindEvents();
  watchSystemTheme(() => {
    if (state.themePref === 'system') applyTheme();
  });
  renderView(true);
  startPolling();
  void loadBootstrap();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
