import {
  errorText,
  fetchApps,
  fetchBootstrap,
  fetchHeatmap,
  fetchQuotas,
  fetchServers,
  fetchSourcesStatus,
  fetchUsage,
} from './api';
import { syncReadNotifsBaseline, updateNotificationViews } from './alerts';
import { isAiUsageEnabled, isServerMonitorEnabled, state } from './state';
import type { PageKey, UsageRange } from './types';
import { requestRender, toast } from './ui';
import { syncSettingsBaseline } from './views/settings';

interface LoadOptions {
  /** 轮询触发的软刷新：不打断用户操作（由渲染器统一判断跳过）。 */
  soft?: boolean;
}

export const POLL_INTERVAL_MS = 15_000;
export const APPS_POLL_INTERVAL_MS = 25_000;
export const HEATMAP_POLL_INTERVAL_MS = 45_000;
export const SOURCES_POLL_INTERVAL_MS = 60_000;

let bootstrapPromise: Promise<void> | null = null;
let serversInflight: Promise<void> | null = null;
let quotasInflight: Promise<void> | null = null;
let heatmapInflight: Promise<void> | null = null;
let appsInflight: Promise<void> | null = null;
let sourcesInflight: Promise<void> | null = null;
const usageInflight = new Map<UsageRange, Promise<void>>();

export async function loadBootstrap(): Promise<void> {
  if (bootstrapPromise) return bootstrapPromise;
  if (!state.boot.loaded) {
    state.boot.loading = true;
    state.boot.error = null;
    requestRender(true);
  }
  const run = (async () => {
    try {
      const data = await fetchBootstrap();
      state.assets = data.assets;
      state.assetOrder = data.assetOrder;
      state.apps = data.apps;
      state.settings = data.settings;
      state.readNotifs = data.readNotifs;
      state.serverOrder = data.serverOrder;
      syncSettingsBaseline(data.settings);
      syncReadNotifsBaseline(data.readNotifs);
      state.sources = {
        komari: data.sources.komari,
        magpie: data.sources.magpie,
        access: data.sources.access,
      };
      state.email = data.email ?? { configured: false, sendHour: 9 };
      state.appsCheckedAt = Date.now();
      state.boot = { loading: false, loaded: true, error: null };
      requestRender(true);
      ensurePageData(state.page);
      // 已启用且已接入的数据源才加载；非当前页区块后台静默加载。
      if (isServerMonitorEnabled()) void loadServers({ soft: true });
      if (isAiUsageEnabled()) void loadQuotas({ soft: true });
    } catch (err) {
      if (!state.boot.loaded) {
        state.boot = { loading: false, loaded: false, error: errorText(err) };
        requestRender(true);
      } else {
        toast(`刷新基础数据失败：${errorText(err)}`, 'error');
      }
    } finally {
      bootstrapPromise = null;
    }
  })();
  bootstrapPromise = run;
  return run;
}

export function retryBootstrap(): void {
  void loadBootstrap();
}

export function loadServers(opts: LoadOptions = {}): Promise<void> {
  if (!isServerMonitorEnabled()) return Promise.resolve();
  if (serversInflight) return serversInflight;
  const soft = opts.soft === true;
  if (!state.servers.data) {
    state.servers = { ...state.servers, loading: true, error: null };
    if (!soft) requestRender(true);
  } else if (!soft) {
    state.servers = { ...state.servers, error: null };
    requestRender(true);
  }
  const run = (async () => {
    try {
      const res = await fetchServers();
      state.servers = { data: res.servers, loading: false, error: null, updatedAt: Date.now(), fetchedAt: res.fetchedAt };
      state.serverOrder = res.order;
      if (!soft) updateNotificationViews();
      requestRender(!soft);
    } catch (err) {
      state.servers = { ...state.servers, loading: false, error: errorText(err) };
      if (!soft) updateNotificationViews();
      requestRender(!soft);
    } finally {
      serversInflight = null;
    }
  })();
  serversInflight = run;
  return run;
}

export function loadQuotas(opts: LoadOptions = {}): Promise<void> {
  if (!isAiUsageEnabled()) return Promise.resolve();
  if (quotasInflight) return quotasInflight;
  const soft = opts.soft === true;
  if (!state.quotas.data) {
    state.quotas = { ...state.quotas, loading: true, error: null };
    if (!soft) requestRender(true);
  } else if (!soft) {
    state.quotas = { ...state.quotas, error: null };
    requestRender(true);
  }
  const run = (async () => {
    try {
      const res = await fetchQuotas();
      state.quotas = { data: res.providers, loading: false, error: null, updatedAt: Date.now(), fetchedAt: res.fetchedAt };
      if (!soft) updateNotificationViews();
      requestRender(!soft);
    } catch (err) {
      state.quotas = { ...state.quotas, loading: false, error: errorText(err) };
      requestRender(!soft);
    } finally {
      quotasInflight = null;
    }
  })();
  quotasInflight = run;
  return run;
}

export function loadUsage(range: UsageRange, opts: LoadOptions = {}): Promise<void> {
  if (!isAiUsageEnabled()) return Promise.resolve();
  const existing = usageInflight.get(range);
  if (existing) return existing;
  const soft = opts.soft === true;
  const block = state.usage[range];
  if (!block.data) {
    state.usage[range] = { ...block, loading: true, error: null };
    if (!soft) requestRender(true);
  } else if (!soft) {
    state.usage[range] = { ...block, error: null };
    requestRender(true);
  }
  const run = (async () => {
    try {
      const res = await fetchUsage(range);
      state.usage[range] = { data: res.usage, loading: false, error: null, updatedAt: Date.now() };
      requestRender(!soft);
    } catch (err) {
      state.usage[range] = { ...state.usage[range], loading: false, error: errorText(err) };
      requestRender(!soft);
    } finally {
      usageInflight.delete(range);
    }
  })();
  usageInflight.set(range, run);
  return run;
}

export function loadHeatmap(opts: LoadOptions = {}): Promise<void> {
  if (!isAiUsageEnabled()) return Promise.resolve();
  if (heatmapInflight) return heatmapInflight;
  const soft = opts.soft === true;
  if (!state.heatmap.data) {
    state.heatmap = { ...state.heatmap, loading: true, error: null };
    if (!soft) requestRender(true);
  } else if (!soft) {
    state.heatmap = { ...state.heatmap, error: null };
    requestRender(true);
  }
  const run = (async () => {
    try {
      const res = await fetchHeatmap();
      state.heatmap = { data: res.heatmap, loading: false, error: null, updatedAt: Date.now() };
      requestRender(!soft);
    } catch (err) {
      state.heatmap = { ...state.heatmap, loading: false, error: errorText(err) };
      requestRender(!soft);
    } finally {
      heatmapInflight = null;
    }
  })();
  heatmapInflight = run;
  return run;
}

export function loadAppsStatus(opts: LoadOptions = {}): Promise<void> {
  if (appsInflight) return appsInflight;
  const soft = opts.soft === true;
  const run = (async () => {
    try {
      const res = await fetchApps();
      state.apps = res.apps;
      state.appsCheckedAt = Date.now();
      requestRender(!soft);
    } catch {
      // 健康探测轮询失败时保留上次状态，不打断用户操作。
    } finally {
      appsInflight = null;
    }
  })();
  appsInflight = run;
  return run;
}

export function loadSourcesStatus(opts: LoadOptions & { manual?: boolean } = {}): Promise<void> {
  if (sourcesInflight) return sourcesInflight;
  const soft = opts.soft === true;
  if (opts.manual) {
    state.sourcesChecking = true;
    requestRender(true);
  }
  const run = (async () => {
    try {
      const res = await fetchSourcesStatus();
      state.sources.komari = res.komari;
      state.sources.magpie = res.magpie;
      if (opts.manual) toast('数据源状态已更新');
    } catch (err) {
      if (opts.manual) toast(`检查数据源失败：${errorText(err)}`, 'error');
    } finally {
      sourcesInflight = null;
      if (opts.manual) {
        state.sourcesChecking = false;
        requestRender(true);
      } else {
        requestRender(!soft);
      }
    }
  })();
  sourcesInflight = run;
  return run;
}

export function selectTokenRange(range: UsageRange): void {
  if (state.tokenRange === range) return;
  state.tokenRange = range;
  const block = state.usage[range];
  if (!block.data) {
    state.usage[range] = { ...block, loading: true, error: null };
  }
  requestRender(true);
  void loadUsage(range);
}

/** 进入页面时按需加载该页依赖的数据（保留旧数据刷新不展示全屏 loading）。 */
export function ensurePageData(page: PageKey): void {
  if (!state.boot.loaded) return;
  if (page === 'overview') {
    if (isServerMonitorEnabled()) void loadServers();
    if (isAiUsageEnabled()) {
      void loadQuotas();
      void loadUsage('today');
      if (state.tokenRange !== 'today') void loadUsage(state.tokenRange);
      void loadHeatmap();
    }
    if (Date.now() - state.appsCheckedAt >= APPS_POLL_INTERVAL_MS) void loadAppsStatus();
  } else if (page === 'servers') {
    if (isServerMonitorEnabled()) void loadServers();
  } else if (page === 'ai') {
    if (isAiUsageEnabled()) {
      void loadQuotas();
      void loadHeatmap();
      void loadUsage(state.tokenRange);
    }
  } else if (page === 'apps') {
    if (Date.now() - state.appsCheckedAt >= APPS_POLL_INTERVAL_MS) void loadAppsStatus();
  } else if (page === 'settings') {
    if (shouldPollSources() && Date.now() - lastSourcesPoll >= SOURCES_POLL_INTERVAL_MS) {
      lastSourcesPoll = Date.now();
      void loadSourcesStatus({ soft: true });
    }
  }
}

let pollTimer: number | null = null;
let lastHeatmapPoll = 0;
let lastSourcesPoll = 0;

/** 仅当至少有一个已接入且页面开关开启的数据源时才刷新状态（避免探测已关闭的数据源）。 */
function shouldPollSources(): boolean {
  return isServerMonitorEnabled() || isAiUsageEnabled();
}

function pollTick(): void {
  if (!state.boot.loaded || document.hidden) return;
  const page = state.page;
  const now = Date.now();
  // 服务器离线告警决定通知徽标；仅在已接入且开关开启时轮询。
  if (isServerMonitorEnabled()) void loadServers({ soft: true });
  if (isAiUsageEnabled()) {
    void loadQuotas({ soft: true });
    if (page === 'overview' || page === 'ai') {
      void loadUsage(state.tokenRange, { soft: true });
      if (page === 'overview' && state.tokenRange !== 'today') void loadUsage('today', { soft: true });
      if (now - lastHeatmapPoll >= HEATMAP_POLL_INTERVAL_MS) {
        lastHeatmapPoll = now;
        void loadHeatmap({ soft: true });
      }
    }
  }
  if (now - state.appsCheckedAt >= APPS_POLL_INTERVAL_MS) {
    void loadAppsStatus({ soft: true });
  }
  if (shouldPollSources() && now - lastSourcesPoll >= SOURCES_POLL_INTERVAL_MS) {
    lastSourcesPoll = now;
    void loadSourcesStatus({ soft: true });
  }
}

export function startPolling(): void {
  if (pollTimer != null) return;
  lastHeatmapPoll = Date.now();
  lastSourcesPoll = Date.now();
  pollTimer = window.setInterval(pollTick, POLL_INTERVAL_MS);
}

export function stopPolling(): void {
  if (pollTimer != null) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
}
