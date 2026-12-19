import { getThemePref, type ThemePref } from '../shared/theme';
import type {
  AccessInfo,
  AppInfo,
  Asset,
  EmailInfo,
  Heatmap,
  PageKey,
  QuotaProvider,
  ServerInfo,
  Settings,
  SourceStatus,
  UsageRange,
  UsageView,
} from './types';

export interface AsyncBlock<T> {
  data: T | null;
  /** 仅在没有可展示数据、首次加载时为 true；保留旧数据的刷新不进入加载态。 */
  loading: boolean;
  error: string | null;
  updatedAt: number | null;
  /** 后端返回的抓取时间（如额度/服务器快照的 fetchedAt）。 */
  fetchedAt?: string | null;
}

export const SIDEBAR_KEY = 'lianglab.sidebarCollapsed';

export interface SourcesState {
  komari: SourceStatus | null;
  magpie: SourceStatus | null;
  access: AccessInfo;
}

export interface AssetFilters {
  search: string;
  category: string;
  status: string;
  sort: string;
}

export interface AppFilters {
  search: string;
  group: string;
}

export interface AppState {
  page: PageKey;
  themePref: ThemePref;
  sidebarCollapsed: boolean;
  boot: { loading: boolean; loaded: boolean; error: string | null };
  assets: Asset[];
  assetOrder: string[];
  apps: AppInfo[];
  settings: Settings;
  readNotifs: string[];
  serverOrder: string[];
  sources: SourcesState;
  email: EmailInfo;
  servers: AsyncBlock<ServerInfo[]>;
  quotas: AsyncBlock<QuotaProvider[]>;
  heatmap: AsyncBlock<Heatmap>;
  usage: Record<UsageRange, AsyncBlock<UsageView>>;
  sourcesChecking: boolean;
  tokenRange: UsageRange;
  assetFilters: AssetFilters;
  appFilters: AppFilters;
  /** 应用在线状态最近一次轮询时刻（ms）。 */
  appsCheckedAt: number;
}

export const DEFAULT_SETTINGS: Settings = {
  defaultRemindDays: [7],
  notifyEnabled: true,
  serverMonitorEnabled: true,
  aiUsageEnabled: true,
};

/** 服务器监控是否可用：已配置 Komari 且页面开关开启。 */
export function isServerMonitorEnabled(): boolean {
  return state.settings.serverMonitorEnabled !== false && state.sources.komari?.configured === true;
}

/** AI 用量是否可用：已配置 Magpie 且页面开关开启。 */
export function isAiUsageEnabled(): boolean {
  return state.settings.aiUsageEnabled !== false && state.sources.magpie?.configured === true;
}

export function isPageAvailable(page: PageKey): boolean {
  if (page === 'servers') return isServerMonitorEnabled();
  if (page === 'ai') return isAiUsageEnabled();
  return true;
}

export const DEFAULT_ASSET_FILTERS: AssetFilters = {
  search: '',
  category: 'all',
  status: 'all',
  sort: 'expiry-asc',
};

export const DEFAULT_APP_FILTERS: AppFilters = {
  search: '',
  group: 'all',
};

function emptyBlock<T>(): AsyncBlock<T> {
  return { data: null, loading: false, error: null, updatedAt: null, fetchedAt: null };
}

export function readSidebarCollapsed(): boolean {
  try {
    const raw = localStorage.getItem(SIDEBAR_KEY);
    if (raw == null) return false;
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return JSON.parse(raw) === true;
  } catch {
    return false;
  }
}

export function writeSidebarCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(SIDEBAR_KEY, collapsed ? 'true' : 'false');
  } catch {
    // 存储不可用时仅当前会话生效。
  }
}

export function createState(): AppState {
  return {
    page: 'overview',
    themePref: getThemePref(),
    sidebarCollapsed: readSidebarCollapsed(),
    boot: { loading: true, loaded: false, error: null },
    assets: [],
    assetOrder: [],
    apps: [],
    settings: { ...DEFAULT_SETTINGS },
    readNotifs: [],
    serverOrder: [],
    sources: { komari: null, magpie: null, access: { enabled: false, mode: 'open' } },
    email: { configured: false, sendHour: 9 },
    servers: emptyBlock<ServerInfo[]>(),
    quotas: emptyBlock<QuotaProvider[]>(),
    heatmap: emptyBlock<Heatmap>(),
    usage: {
      today: emptyBlock<UsageView>(),
      '7d': emptyBlock<UsageView>(),
      '30d': emptyBlock<UsageView>(),
    },
    sourcesChecking: false,
    tokenRange: 'today',
    assetFilters: { ...DEFAULT_ASSET_FILTERS },
    appFilters: { ...DEFAULT_APP_FILTERS },
    appsCheckedAt: 0,
  };
}

export const state: AppState = createState();
