import { esc, fmtMoney } from '../shared/format';
import { errorText, updateReadNotifs } from './api';
import { activeRemindThreshold, assetStatus, CYCLES } from './lib';
import { isServerMonitorEnabled, state } from './state';
import type { PageKey } from './types';
import { closeMenus, navigate, toast } from './ui';

export type AlertTone = 'red' | 'orange';

export interface AlertItem {
  id: string;
  tone: AlertTone;
  title: string;
  desc: string;
  page: PageKey;
}

export function getAlerts(): AlertItem[] {
  const alerts: AlertItem[] = [];
  if (state.settings.notifyEnabled !== false) {
    state.assets
      .slice()
      .sort((a, b) => assetStatus(a).dl - assetStatus(b).dl)
      .forEach((asset) => {
        const st = assetStatus(asset);
        const cycleLabel = CYCLES[asset.cycle]?.label ?? asset.cycle;
        if (st.key === 'expired') {
          alerts.push({
            id: `asset:${asset.id}:${asset.nextDate}:expired`,
            tone: 'red',
            title: `${asset.name} 已过期 ${Math.abs(st.dl)} 天`,
            desc: `${asset.category} · 下次续费 ${asset.nextDate}`,
            page: 'assets',
          });
        } else if (st.key === 'urgent' || st.key === 'soon') {
          const threshold = activeRemindThreshold(asset) ?? 0;
          alerts.push({
            id: `asset:${asset.id}:${asset.nextDate}:${threshold}`,
            tone: 'orange',
            title: `${asset.name} 将在 ${st.dl} 天后到期`,
            desc: `${asset.category} · ${fmtMoney(asset.amount, asset.currency)} ${asset.currency} ${cycleLabel}`,
            page: 'assets',
          });
        }
      });
  }
  if (isServerMonitorEnabled()) {
    for (const server of state.servers.data ?? []) {
      if (!server.online) {
        alerts.push({
          // 带上最后在线时间：同一服务器恢复后再次离线会产生新的告警 ID，不会被旧的已读记录吞掉。
          id: `server:${server.id}:offline:${server.lastSeen ?? 'unknown'}`,
          tone: 'red',
          title: `${server.name} 离线`,
          desc: `${server.provider} · ${server.region}`,
          page: 'servers',
        });
      }
    }
  }
  return alerts;
}

export function unreadAlerts(): AlertItem[] {
  const read = new Set(state.readNotifs);
  return getAlerts().filter((a) => !read.has(a.id));
}

export function renderNotifBadge(): void {
  const unread = unreadAlerts().length;
  const badge = document.getElementById('notifBadge');
  if (!badge) return;
  badge.textContent = unread > 99 ? '99+' : String(unread);
  badge.style.display = unread > 0 ? 'grid' : 'none';
  const btn = document.getElementById('notifBtn');
  if (btn) btn.setAttribute('aria-label', unread > 0 ? `通知（${unread} 条未读）` : '通知');
}

export function renderNotifList(): void {
  const list = document.getElementById('notifList');
  if (!list) return;
  const alerts = getAlerts();
  if (!alerts.length) {
    list.innerHTML = `<div class="notif-empty">${state.settings.notifyEnabled === false ? '到期提醒已在设置中关闭' : '暂无通知'}</div>`;
    return;
  }
  const read = new Set(state.readNotifs);
  list.innerHTML = alerts
    .map((a) => {
      const isRead = read.has(a.id);
      return `<button type="button" class="notif-item${isRead ? ' read' : ''}" data-action="open-notif" data-id="${esc(a.id)}" data-page="${esc(a.page)}">
        <span class="notif-dot ${a.tone}"></span>
        <span class="notif-body"><span class="notif-title" style="display:block">${esc(a.title)}</span><span class="notif-desc" style="display:block">${esc(a.desc)}</span></span>
        <span class="notif-unread" aria-hidden="true"></span>
      </button>`;
    })
    .join('');
}

function pruneReadNotifs(ids: string[]): string[] {
  const alive = new Set(getAlerts().map((a) => a.id));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (alive.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

let readWriteSeq = 0;
let readWriteChain: Promise<void> = Promise.resolve();
let confirmedReadNotifs: string[] | null = null;

/** bootstrap 后同步服务端已读基线，用于写入失败时回滚。 */
export function syncReadNotifsBaseline(ids: string[]): void {
  confirmedReadNotifs = ids.slice();
}

function ensureReadBaseline(): void {
  if (confirmedReadNotifs === null) confirmedReadNotifs = state.readNotifs.slice();
}

/** 串行写入已读列表，避免快速连续操作时服务端请求乱序覆盖。 */
function persistReadNotifs(ids: string[], seq: number): void {
  const run = async (): Promise<void> => {
    try {
      const res = await updateReadNotifs(ids);
      confirmedReadNotifs = res.readNotifs.slice();
      if (seq === readWriteSeq) {
        state.readNotifs = res.readNotifs;
        renderNotifBadge();
        renderNotifList();
      }
    } catch (err) {
      if (seq === readWriteSeq) {
        state.readNotifs = (confirmedReadNotifs ?? []).slice();
        renderNotifBadge();
        renderNotifList();
        toast(`保存已读状态失败：${errorText(err)}`, 'error');
      }
    }
  };
  readWriteChain = readWriteChain.then(run, run);
}

export function markNotifRead(id: string, page: PageKey): void {
  ensureReadBaseline();
  if (!state.readNotifs.includes(id)) state.readNotifs = [...state.readNotifs, id];
  const seq = ++readWriteSeq;
  renderNotifBadge();
  renderNotifList();
  closeMenus();
  navigate(page);
  const ids = pruneReadNotifs(state.readNotifs);
  persistReadNotifs(ids, seq);
}

export function markAllNotifsRead(): void {
  const alerts = getAlerts();
  if (!alerts.length) return;
  ensureReadBaseline();
  const next = new Set(state.readNotifs);
  for (const a of alerts) next.add(a.id);
  const ids = pruneReadNotifs([...next]);
  state.readNotifs = ids;
  const seq = ++readWriteSeq;
  renderNotifBadge();
  renderNotifList();
  persistReadNotifs(ids, seq);
}

export function updateNotificationViews(): void {
  renderNotifBadge();
  renderNotifList();
}

export function renderNavBadge(): void {
  const due = state.assets.filter((a) => assetStatus(a).key !== 'normal').length;
  const el = document.getElementById('navBadgeAssets');
  if (!el) return;
  el.textContent = due > 0 ? String(due) : '';
  el.title = due > 0 ? `${due} 项需要关注` : '';
}
