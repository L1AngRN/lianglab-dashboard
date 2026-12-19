export type PageKey = 'overview' | 'assets' | 'servers' | 'ai' | 'apps' | 'settings';
export type UsageRange = 'today' | '7d' | '30d';

export interface AssetStatusInfo {
  key: 'expired' | 'urgent' | 'soon' | 'normal';
  tone: 'red' | 'orange' | 'green';
  urgency: string;
  dl: number;
  tag: string;
}

export interface Asset {
  id: string;
  name: string;
  category: string;
  icon: string;
  provider: string;
  amount: number;
  currency: string;
  cycle: string;
  nextDate: string;
  autoRenew: boolean;
  url: string;
  remindDays: number[];
  note: string;
  createdAt: string;
  updatedAt: string;
  status?: AssetStatusInfo;
}

export interface AppInfo {
  id: string;
  name: string;
  url: string;
  desc: string;
  group: string;
  order: number;
  icon: string;
  tone: string;
  status: 'online' | 'offline';
  createdAt?: string;
  updatedAt?: string;
}

export interface Settings {
  defaultRemindDays: number[];
  notifyEnabled: boolean;
  serverMonitorEnabled: boolean;
  aiUsageEnabled: boolean;
}

export interface SourceStatus {
  name: string;
  url: string;
  configured: boolean;
  ok: boolean;
  version: string | null;
  detail: string;
  error: string | null;
  checkedAt: string;
}

export interface AccessInfo {
  enabled: boolean;
  mode: 'cloudflare-access' | 'open';
}

export interface EmailInfo {
  configured: boolean;
  sendHour: number;
}

export interface BootstrapData {
  assets: Asset[];
  assetOrder: string[];
  apps: AppInfo[];
  settings: Settings;
  readNotifs: string[];
  serverOrder: string[];
  sources: {
    komari: SourceStatus;
    magpie: SourceStatus;
    access: AccessInfo;
  };
  email: EmailInfo;
}

export interface ServerHistoryPoint {
  label: string;
  cpu: number;
  mem: number;
}

export interface ServerInfo {
  id: string;
  name: string;
  online: boolean;
  lastSeen: string | null;
  provider: string;
  region: string;
  countryCode: string;
  os: string;
  arch: string;
  cpuName: string;
  vcpu: number;
  cpuPct: number | null;
  memUsed: number | null;
  memTotal: number;
  memPct: number | null;
  diskUsed: number | null;
  diskTotal: number;
  diskPct: number | null;
  load: [number, number, number] | null;
  netUp: number | null;
  netDown: number | null;
  trafficIn: number | null;
  trafficOut: number | null;
  uptimeSeconds: number | null;
  history: ServerHistoryPoint[];
}

export interface ServersResponse {
  servers: ServerInfo[];
  fetchedAt: string;
  order: string[];
}

export interface QuotaWindow {
  key: string;
  name: string;
  label: string;
  used: number;
  remaining: number;
  resetsAt: string | null;
}

export interface QuotaProvider {
  id: string;
  provider: string;
  name: string;
  kind: 'plan' | 'balance';
  windows: QuotaWindow[];
  balance: string | null;
  readAt: string | null;
  lastServedAt: string | null;
}

export interface QuotasResponse {
  providers: QuotaProvider[];
  fetchedAt: string;
}

export interface UsageSeriesPoint {
  label: string;
  time: string;
  value: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  calls: number;
  errors: number;
  cost: number;
}

export interface UsageDimensionItem {
  id: string;
  name: string;
  value: number;
  calls: number;
  cost: number;
}

export interface UsageCompare {
  days: number;
  avg: number;
  deltaPct: number;
}

export interface UsageView {
  range: UsageRange;
  period: string;
  since: string | null;
  total: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number;
  calls: number;
  errors: number;
  cost: number;
  series: UsageSeriesPoint[];
  agents: UsageDimensionItem[];
  models: UsageDimensionItem[];
  compare: UsageCompare | null;
}

export interface UsageResponse {
  usage: UsageView;
}

export interface HeatmapDay {
  date: string;
  value: number;
}

export interface Heatmap {
  days: HeatmapDay[];
  activeDays: number;
  avgActive: number;
  peak: number;
  syncedAt: string | null;
}

export interface HeatmapResponse {
  heatmap: Heatmap;
}

export interface SourcesResponse {
  komari: SourceStatus;
  magpie: SourceStatus;
}

export interface AssetPayload {
  name: string;
  category: string;
  icon: string;
  provider: string;
  amount: number;
  currency: string;
  cycle: string;
  nextDate: string;
  autoRenew: boolean;
  url: string;
  remindDays: number[];
  note: string;
}

export interface AppPayload {
  name: string;
  url: string;
  desc: string;
  group: string;
  icon: string;
  tone: string;
  order: number;
}

export interface AssetResponse {
  asset: Asset;
}

export interface AssetDeleteResponse {
  ok: boolean;
  assetOrder: string[];
}

export interface AssetRenewResponse {
  asset: Asset;
  previousDate: string;
}

export interface AppsResponse {
  apps: AppInfo[];
}

export interface OrderResponse {
  type: 'assets' | 'servers' | 'apps';
  order?: string[];
  apps?: AppInfo[];
}

export interface SettingsResponse {
  settings: Settings;
}

export interface ReadNotifsResponse {
  readNotifs: string[];
}
