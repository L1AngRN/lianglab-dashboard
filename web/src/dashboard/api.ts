import type {
  AppPayload,
  AppsResponse,
  AppInfo,
  AssetDeleteResponse,
  AssetPayload,
  AssetRenewResponse,
  AssetResponse,
  BootstrapData,
  HeatmapResponse,
  OrderResponse,
  QuotasResponse,
  ReadNotifsResponse,
  ServersResponse,
  Settings,
  SettingsResponse,
  SourcesResponse,
  UsageRange,
  UsageResponse,
} from './types';

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function extractErrorMessage(data: unknown, status: number): string {
  if (data && typeof data === 'object' && 'error' in data) {
    const err = (data as { error?: unknown }).error;
    if (err && typeof err === 'object' && 'message' in err) {
      const msg = (err as { message?: unknown }).message;
      if (typeof msg === 'string' && msg.trim()) return msg;
    }
  }
  return `请求失败（HTTP ${status}）`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError('无法连接服务，请检查服务状态或网络后重试', 0);
  }
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    throw new ApiError(extractErrorMessage(data, res.status), res.status);
  }
  if (data == null) {
    throw new ApiError('服务返回了无法解析的数据', res.status);
  }
  return data as T;
}

function jsonInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

export function errorText(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return '操作失败，请稍后重试';
}

/* ---------- 只读接口 ---------- */

export function fetchBootstrap(): Promise<BootstrapData> {
  return request<BootstrapData>('/api/bootstrap');
}

export function fetchServers(): Promise<ServersResponse> {
  return request<ServersResponse>('/api/servers');
}

export function fetchQuotas(): Promise<QuotasResponse> {
  return request<QuotasResponse>('/api/ai/quotas');
}

export function fetchUsage(range: UsageRange): Promise<UsageResponse> {
  return request<UsageResponse>(`/api/ai/usage?period=${encodeURIComponent(range)}`);
}

export function fetchHeatmap(): Promise<HeatmapResponse> {
  return request<HeatmapResponse>('/api/ai/heatmap');
}

export function fetchApps(): Promise<AppsResponse> {
  return request<AppsResponse>('/api/apps');
}

export function fetchSourcesStatus(): Promise<SourcesResponse> {
  return request<SourcesResponse>('/api/sources/status');
}

/* ---------- 资产 ---------- */

export function createAsset(payload: AssetPayload): Promise<AssetResponse> {
  return request<AssetResponse>('/api/assets', jsonInit('POST', payload));
}

export function updateAsset(id: string, payload: Partial<AssetPayload>): Promise<AssetResponse> {
  return request<AssetResponse>(`/api/assets/${encodeURIComponent(id)}`, jsonInit('PUT', payload));
}

export function deleteAsset(id: string): Promise<AssetDeleteResponse> {
  return request<AssetDeleteResponse>(`/api/assets/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function renewAsset(id: string): Promise<AssetRenewResponse> {
  return request<AssetRenewResponse>(`/api/assets/${encodeURIComponent(id)}/renew`, { method: 'POST' });
}

/* ---------- 应用服务 ---------- */

export function createApp(payload: AppPayload): Promise<AppsResponse> {
  return request<AppsResponse>('/api/apps', jsonInit('POST', payload));
}

export function updateApp(id: string, payload: Partial<AppPayload>): Promise<AppsResponse> {
  return request<AppsResponse>(`/api/apps/${encodeURIComponent(id)}`, jsonInit('PUT', payload));
}

export function deleteApp(id: string): Promise<AppsResponse> {
  return request<AppsResponse>(`/api/apps/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function moveApp(id: string, dir: -1 | 1): Promise<AppsResponse> {
  return request<AppsResponse>(`/api/apps/${encodeURIComponent(id)}/move`, jsonInit('POST', { dir }));
}

/* ---------- 排序 ---------- */

export function reorderAssets(ids: string[]): Promise<OrderResponse> {
  return request<OrderResponse>('/api/orders/assets', jsonInit('PUT', { ids }));
}

export function reorderServers(ids: string[]): Promise<OrderResponse> {
  return request<OrderResponse>('/api/orders/servers', jsonInit('PUT', { ids }));
}

export function reorderApps(ids: string[]): Promise<OrderResponse> {
  return request<OrderResponse>('/api/orders/apps', jsonInit('PUT', { ids }));
}

export function resetAssetOrder(): Promise<OrderResponse> {
  return request<OrderResponse>('/api/orders/assets', { method: 'DELETE' });
}

/* ---------- 设置 / 通知已读 ---------- */

export function updateSettings(partial: Partial<Settings>): Promise<SettingsResponse> {
  return request<SettingsResponse>('/api/settings', jsonInit('PUT', partial));
}

export function updateReadNotifs(ids: string[]): Promise<ReadNotifsResponse> {
  return request<ReadNotifsResponse>('/api/read-notifs', jsonInit('PUT', { ids }));
}

export function sendTestEmail(): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>('/api/email/test', { method: 'POST' });
}

export type { AppInfo };
