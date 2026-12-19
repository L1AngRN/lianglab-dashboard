import { errorText, reorderApps, reorderAssets, reorderServers, resetAssetOrder as apiResetAssetOrder } from './api';
import { assetStatus } from './lib';
import { state } from './state';
import type { AppInfo, ServerInfo } from './types';
import { requestRender, toast } from './ui';

export type OrderType = 'assets' | 'servers' | 'apps';

const ORDER_TYPE_LABEL: Record<OrderType, string> = {
  assets: '资产',
  apps: '快捷服务',
  servers: '服务器',
};

export function orderedAssets() {
  const byExpiry = state.assets.slice().sort((a, b) => assetStatus(a).dl - assetStatus(b).dl);
  const ord = state.assetOrder;
  if (!ord.length) return byExpiry;
  const pos = new Map(ord.map((id, i) => [id, i]));
  return byExpiry.sort((a, b) => {
    const ia = pos.has(a.id) ? (pos.get(a.id) as number) : Infinity;
    const ib = pos.has(b.id) ? (pos.get(b.id) as number) : Infinity;
    return ia === ib ? 0 : ia - ib;
  });
}

export function orderedServers(servers: ServerInfo[] = state.servers.data ?? []): ServerInfo[] {
  const ord = state.serverOrder;
  if (!ord.length) return servers.slice();
  const pos = new Map(ord.map((id, i) => [id, i]));
  return servers.slice().sort((a, b) => {
    const ia = pos.has(a.id) ? (pos.get(a.id) as number) : Infinity;
    const ib = pos.has(b.id) ? (pos.get(b.id) as number) : Infinity;
    return ia === ib ? 0 : ia - ib;
  });
}

export function sortedApps(): AppInfo[] {
  return state.apps.slice().sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || String(a.name).localeCompare(String(b.name), 'zh'));
}

function mergeOrder(current: string[], ids: string[], known: Set<string>): string[] {
  const next = ids.filter((id) => known.has(id));
  const set = new Set(next);
  for (const id of current) {
    if (known.has(id) && !set.has(id)) {
      next.push(id);
      set.add(id);
    }
  }
  return next;
}

function mergeAppOrder(ids: string[]): AppInfo[] | null {
  const allIds = sortedApps().map((a) => a.id);
  const visible = new Set(ids);
  const slots: number[] = [];
  allIds.forEach((id, i) => {
    if (visible.has(id)) slots.push(i);
  });
  const orderedIds = ids.filter((id) => visible.has(id));
  if (slots.length !== orderedIds.length) return null;
  const merged = allIds.slice();
  slots.forEach((slot, i) => {
    const id = orderedIds[i];
    if (id) merged[slot] = id;
  });
  const pos = new Map(merged.map((id, i) => [id, i]));
  return state.apps.map((app) => ({ ...app, order: (pos.get(app.id) ?? 0) + 1 }));
}

const orderSeq: Record<OrderType, number> = { assets: 0, servers: 0, apps: 0 };
const orderChains: Record<OrderType, Promise<void>> = {
  assets: Promise.resolve(),
  servers: Promise.resolve(),
  apps: Promise.resolve(),
};

/** 串行提交同类型排序，避免连续拖拽时请求乱序覆盖彼此结果。 */
function enqueueOrderWrite(type: OrderType, task: () => Promise<void>): Promise<void> {
  const run = async (): Promise<void> => {
    await task();
  };
  const next = orderChains[type].then(run, run);
  orderChains[type] = next;
  return next;
}

export function commitOrder(type: OrderType, ids: string[]): Promise<void> {
  if (type === 'assets') {
    const prev = state.assetOrder.slice();
    const known = new Set(state.assets.map((a) => a.id));
    const current = orderedAssets().map((a) => a.id);
    const next = mergeOrder(current, ids, known);
    state.assetOrder = next;
    requestRender(true);
    const seq = ++orderSeq.assets;
    return enqueueOrderWrite('assets', async () => {
      try {
        const res = await reorderAssets(next);
        if (orderSeq.assets === seq) {
          state.assetOrder = res.order ?? state.assetOrder;
          requestRender(true);
          toast(`${ORDER_TYPE_LABEL[type]}顺序已更新`, 'info');
        }
      } catch (err) {
        if (orderSeq.assets === seq) {
          state.assetOrder = prev;
          requestRender(true);
          toast(`更新${ORDER_TYPE_LABEL[type]}顺序失败：${errorText(err)}`, 'error');
        }
      }
    });
  }
  if (type === 'servers') {
    const prev = state.serverOrder.slice();
    const servers = state.servers.data ?? [];
    const known = new Set(servers.map((s) => s.id));
    const current = orderedServers(servers).map((s) => s.id);
    const next = mergeOrder(current, ids, known);
    state.serverOrder = next;
    requestRender(true);
    const seq = ++orderSeq.servers;
    return enqueueOrderWrite('servers', async () => {
      try {
        const res = await reorderServers(next);
        if (orderSeq.servers === seq) {
          state.serverOrder = res.order ?? state.serverOrder;
          requestRender(true);
          toast(`${ORDER_TYPE_LABEL[type]}顺序已更新`, 'info');
        }
      } catch (err) {
        if (orderSeq.servers === seq) {
          state.serverOrder = prev;
          requestRender(true);
          toast(`更新${ORDER_TYPE_LABEL[type]}顺序失败：${errorText(err)}`, 'error');
        }
      }
    });
  }
  const prevApps = state.apps.map((a) => ({ ...a }));
  const nextApps = mergeAppOrder(ids);
  if (!nextApps) return Promise.resolve();
  state.apps = nextApps;
  requestRender(true);
  const seq = ++orderSeq.apps;
  return enqueueOrderWrite('apps', async () => {
    try {
      const res = await reorderApps(ids);
      if (orderSeq.apps === seq) {
        if (res.apps) state.apps = res.apps;
        requestRender(true);
        toast(`${ORDER_TYPE_LABEL[type]}顺序已更新`, 'info');
      }
    } catch (err) {
      if (orderSeq.apps === seq) {
        state.apps = prevApps;
        requestRender(true);
        toast(`更新${ORDER_TYPE_LABEL[type]}顺序失败：${errorText(err)}`, 'error');
      }
    }
  });
}

export function restoreAssetOrder(): Promise<void> {
  const seq = ++orderSeq.assets;
  return enqueueOrderWrite('assets', async () => {
    try {
      const res = await apiResetAssetOrder();
      if (orderSeq.assets === seq) {
        state.assetOrder = res.order ?? [];
        requestRender(true);
        toast('已恢复按到期时间排序', 'info');
      }
    } catch (err) {
      if (orderSeq.assets === seq) {
        toast(`恢复默认排序失败：${errorText(err)}`, 'error');
      }
    }
  });
}
