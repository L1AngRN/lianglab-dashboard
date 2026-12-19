import {
  errorText,
  sendTestEmail as apiSendTestEmail,
  updateSettings,
} from '../api';
import { esc, formatDateTime } from '../../shared/format';
import { icon, normalizeRemindDays } from '../lib';
import { updateNotificationViews } from '../alerts';
import { state } from '../state';
import type { Settings, SourceStatus } from '../types';
import { requestRender, toast } from '../ui';

const THEMES: Array<{ key: 'dark' | 'light' | 'system'; name: string; desc: string; icon: string }> = [
  { key: 'dark', name: '深色', desc: '近黑背景与深灰卡片', icon: 'moon' },
  { key: 'light', name: '浅色', desc: '明亮背景，适合白天使用', icon: 'sun' },
  { key: 'system', name: '跟随系统', desc: '随操作系统外观自动切换', icon: 'monitor' },
];

function sourceStatusHTML(
  title: string,
  ic: string,
  status: SourceStatus | null,
  envName: string,
  enabled: boolean,
): string {
  const s = status;
  if (!s) {
    return `<div class="ds-block">
      <div class="ds-head"><span class="ds-name">${icon(ic, 14)}${esc(title)}</span><span class="tag tag-muted">检查中</span></div>
      <div class="ds-desc">正在读取数据源状态…</div>
    </div>`;
  }
  if (!s.configured) {
    return `<div class="ds-block">
      <div class="ds-head"><span class="ds-name">${icon(ic, 14)}${esc(title)}</span><span class="tag tag-muted">未接入</span></div>
      <div class="ds-desc">未配置 ${esc(envName)}，对应页面保持关闭</div>
    </div>`;
  }
  if (!enabled) {
    return `<div class="ds-block">
      <div class="ds-head"><span class="ds-name">${icon(ic, 14)}${esc(title)}</span><span class="tag tag-muted">已关闭</span></div>
      <div class="ds-desc">已在「页面功能」中关闭，不再请求数据源；开启后恢复检查</div>
    </div>`;
  }
  const ok = s.ok === true;
  const version = s.version ? `v${String(s.version).replace(/^v/i, '')}` : '';
  const detail = [version, s.detail].filter(Boolean).join(' · ');
  const checked = s.checkedAt ? formatDateTime(s.checkedAt) : '';
  if (!ok && !s.error) {
    return `<div class="ds-block">
      <div class="ds-head">
        <span class="ds-name">${icon(ic, 14)}${esc(title)}</span>
        <span class="tag tag-muted">待检查</span>
      </div>
      <div class="ds-url">${esc(s.url || '—')}</div>
      <div class="ds-desc">尚未检查数据源状态；稍后自动刷新或点击「重新检查」</div>
    </div>`;
  }
  return `<div class="ds-block">
    <div class="ds-head">
      <span class="ds-name">${icon(ic, 14)}${esc(title)}</span>
      <span class="tag ${ok ? 'tag-green' : 'tag-red'}"><i class="dot ${ok ? 'green' : 'red'}"></i>${ok ? '已连接' : '连接异常'}</span>
    </div>
    <div class="ds-url">${esc(s.url || '—')}</div>
    <div class="ds-meta">
      ${detail ? `<span>${esc(detail)}</span>` : ''}
      ${checked ? `<span>检查于 ${esc(checked)}</span>` : ''}
    </div>
    ${ok ? '' : `<div class="ds-error">${esc(s.error || '数据源请求失败')}</div>`}
  </div>`;
}

function featureRowHTML(
  name: string,
  desc: string,
  configured: boolean,
  enabled: boolean,
  setting: 'serverMonitorEnabled' | 'aiUsageEnabled',
): string {
  const control = configured
    ? `<button type="button" class="switch" role="switch" aria-checked="${enabled}" data-action="toggle-setting" data-setting="${setting}" aria-label="${esc(name)}"><span></span></button>`
    : `<span class="tag tag-muted">未接入</span><button type="button" class="switch" role="switch" aria-checked="false" disabled aria-label="${esc(name)}"><span></span></button>`;
  return `<div class="setting-row">
    <div class="setting-info"><div class="setting-name">${esc(name)}</div><div class="setting-desc">${esc(desc)}</div></div>
    <div class="setting-control">${control}</div>
  </div>`;
}

export function renderSettingsPage(): string {
  const s = state.settings;
  const email = state.email;
  const pref = state.themePref;
  const access = state.sources.access;
  const emailHour = `${String(email.sendHour).padStart(2, '0')}:00`;
  const emailDesc = email.configured
    ? s.notifyEnabled === false
      ? `仅发送资产订阅到期提醒；已配置 SMTP，开启「到期提醒」后才会发送`
      : `仅发送资产订阅到期提醒；已配置 SMTP，每天 ${emailHour} 发送`
    : '仅发送资产订阅到期提醒；在环境变量中配置 SMTP_HOST、MAIL_TO 等后启用';
  const authLabel = access.enabled ? 'Cloudflare Access 已启用' : '本地开放模式';
  const authDesc = access.enabled
    ? '所有页面与 /api/* 请求均校验 Cloudflare Access JWT；/api/health 用于健康检查，无需认证。'
    : '尚未配置 Cloudflare Access，仅监听本机回环地址供本地访问；公网部署请在环境变量中配置 ACCESS_TEAM_DOMAIN 与 ACCESS_AUD。';
  const serverConfigured = state.sources.komari?.configured === true;
  const aiConfigured = state.sources.magpie?.configured === true;
  const serverDesc = serverConfigured
    ? '控制左侧「服务器」页面与总览中的服务器监控区块；关闭后不加载服务器监控数据，也不生成服务器离线提醒'
    : '未配置 KOMARI_URL，服务器监控页面与总览区块保持关闭';
  const aiDesc = aiConfigured
    ? '控制左侧「AI 用量」页面与总览中的额度、Token 消耗区块；关闭后不加载额度与用量数据'
    : '未配置 MAGPIE_URL，AI 用量页面与总览区块保持关闭';

  return `<div class="bento">
    <section class="card card-pad span-12">
      <div class="card-head">
        <div class="card-title-wrap">${icon('palette', 16, 'card-title-icon')}<h2 class="card-title">外观主题</h2></div>
        <span class="card-sub">选择会保存在浏览器本地</span>
      </div>
      <div class="theme-grid">
        ${THEMES.map(
          (t) => `<button type="button" class="theme-opt${pref === t.key ? ' active' : ''}" data-action="set-theme" data-theme="${t.key}" aria-pressed="${pref === t.key}">
            <span class="theme-thumb ${t.key}" aria-hidden="true"><span class="tt-side"></span><span class="tt-body"><span class="tt-bar"></span><span class="tt-card"></span><span class="tt-card"></span></span></span>
            <span class="theme-opt-text"><span class="theme-opt-name">${icon(t.icon, 14)}${t.name}</span><span class="theme-opt-desc">${t.desc}</span></span>
            <span class="theme-opt-check">${icon('check', 16)}</span>
          </button>`,
        ).join('')}
      </div>
    </section>

    <section class="card card-pad span-6">
      <div class="card-head"><div class="card-title-wrap">${icon('bell-ring', 16, 'card-title-icon')}<h2 class="card-title">通知提醒</h2></div></div>
      <div class="setting-row">
        <div class="setting-info"><div class="setting-name">到期提醒</div><div class="setting-desc">资产进入提醒窗口或已过期时在通知中心提示；配置 SMTP 后同时发送邮件</div></div>
        <div class="setting-control"><button type="button" class="switch" role="switch" aria-checked="${s.notifyEnabled !== false}" data-action="toggle-setting" data-setting="notifyEnabled" aria-label="到期提醒"><span></span></button></div>
      </div>
      <div class="setting-row">
        <div class="setting-info"><div class="setting-name">邮件提醒</div><div class="setting-desc">${esc(emailDesc)}</div></div>
        <div class="setting-control">
          <span class="tag ${email.configured ? 'tag-green' : 'tag-muted'}">${email.configured ? '已配置' : '未配置'}</span>
          ${email.configured ? '<button class="btn btn-sm" type="button" data-action="send-test-email">发送测试</button>' : ''}
        </div>
      </div>
      <div class="setting-row stack">
        <div class="setting-info"><div class="setting-name">新增资产默认提前提醒天数</div><div class="setting-desc">可多选，新增资产时默认选中；也可在单个资产中单独修改</div></div>
        <div class="setting-control"><div class="chip-group" id="defaultRemindChips" role="group" aria-label="新增资产默认提前提醒天数">
          ${[1, 3, 7, 15, 30].map((n) => {
            const active = normalizeRemindDays(s.defaultRemindDays).includes(n);
            return `<button type="button" class="chip${active ? ' active' : ''}" data-action="set-default-remind" data-days="${n}" aria-pressed="${active}">${n} 天</button>`;
          }).join('')}
        </div></div>
      </div>
    </section>

    <section class="card card-pad span-6" id="settingsSources">
      <div class="card-head">
        <div class="card-title-wrap">${icon('plug', 16, 'card-title-icon')}<h2 class="card-title">数据源与访问</h2></div>
        <button class="btn btn-sm" type="button" data-action="refresh-sources"${state.sourcesChecking ? ' disabled' : ''}>${icon('refresh', 13, state.sourcesChecking ? 'spin' : '')}${state.sourcesChecking ? '检查中…' : '重新检查'}</button>
      </div>
      <div class="ds-list">
        ${sourceStatusHTML('服务器监控 · Komari', 'server', state.sources.komari, 'KOMARI_URL', s.serverMonitorEnabled !== false)}
        ${sourceStatusHTML('AI 用量 · Magpie', 'sparkles', state.sources.magpie, 'MAGPIE_URL', s.aiUsageEnabled !== false)}
        <div class="ds-block">
          <div class="ds-head">
            <span class="ds-name">${icon('lock', 14)}身份认证</span>
            <span class="tag ${access.enabled ? 'tag-green' : 'tag-muted'}">${esc(authLabel)}</span>
          </div>
          <div class="ds-desc">${esc(authDesc)}</div>
        </div>
      </div>
      <div class="card-foot-note">数据源地址由服务端环境变量配置，此处只读展示；控制台仅发起只读 GET 请求读取监控与额度数据。</div>
    </section>

    <section class="card card-pad span-12">
      <div class="card-head">
        <div class="card-title-wrap">${icon('layout-grid', 16, 'card-title-icon')}<h2 class="card-title">页面功能</h2></div>
        <span class="card-sub">未接入对应数据源时保持关闭</span>
      </div>
      ${featureRowHTML('服务器监控', serverDesc, serverConfigured, s.serverMonitorEnabled !== false, 'serverMonitorEnabled')}
      ${featureRowHTML('AI 用量', aiDesc, aiConfigured, s.aiUsageEnabled !== false, 'aiUsageEnabled')}
    </section>
  </div>`;
}

/* ---------- 设置项写入 ---------- */

type ToggleSettingKey = 'notifyEnabled' | 'serverMonitorEnabled' | 'aiUsageEnabled';

const settingNames: Record<ToggleSettingKey, string> = {
  notifyEnabled: '到期提醒',
  serverMonitorEnabled: '服务器监控',
  aiUsageEnabled: 'AI 用量',
};

const settingSeq: Record<string, number> = {};
const remindSeq = { value: 0 };
let settingsWriteChain: Promise<void> = Promise.resolve();
let confirmedSettings: Settings | null = null;

const SETTING_KEYS: ToggleSettingKey[] = ['notifyEnabled', 'serverMonitorEnabled', 'aiUsageEnabled'];

/** bootstrap 后同步服务端设置基线，用于写入失败时回滚。 */
export function syncSettingsBaseline(settings: Settings): void {
  confirmedSettings = { ...settings };
}

function ensureSettingsBaseline(): void {
  if (confirmedSettings === null) confirmedSettings = { ...state.settings };
}

function enqueueSettingsWrite(task: () => Promise<void>): void {
  const run = async (): Promise<void> => {
    await task();
  };
  settingsWriteChain = settingsWriteChain.then(run, run);
}

export async function toggleSetting(key: string): Promise<void> {
  if (!SETTING_KEYS.includes(key as ToggleSettingKey)) return;
  ensureSettingsBaseline();
  const k = key as ToggleSettingKey;
  const prev = state.settings[k] === true;
  const next = !prev;
  const seq = (settingSeq[k] = (settingSeq[k] ?? 0) + 1);
  state.settings = { ...state.settings, [k]: next };
  requestRender(true);
  updateNotificationViews();
  enqueueSettingsWrite(async () => {
    try {
      const patch: Partial<Settings> = {};
      patch[k] = next;
      const res = await updateSettings(patch);
      confirmedSettings = { ...res.settings };
      if (settingSeq[k] === seq) {
        state.settings = { ...state.settings, [k]: res.settings[k] };
        requestRender(true);
        updateNotificationViews();
        toast(`${settingNames[k]}已${next ? '开启' : '关闭'}`, 'info');
      }
    } catch (err) {
      if (settingSeq[k] === seq) {
        const rollback = confirmedSettings ? confirmedSettings[k] : prev;
        state.settings = { ...state.settings, [k]: rollback };
        requestRender(true);
        updateNotificationViews();
        toast(`保存设置失败：${errorText(err)}`, 'error');
      }
    }
  });
}

let emailTesting = false;

export async function sendTestEmail(btn?: HTMLElement): Promise<void> {
  if (emailTesting) return;
  emailTesting = true;
  const label = btn?.textContent ?? '';
  if (btn instanceof HTMLButtonElement) {
    btn.disabled = true;
    btn.textContent = '发送中…';
  }
  try {
    await apiSendTestEmail();
    toast('测试邮件已发送，请查收收件箱', 'info');
  } catch (err) {
    toast(`发送测试邮件失败：${errorText(err)}`, 'error');
  } finally {
    emailTesting = false;
    if (btn instanceof HTMLButtonElement) {
      btn.disabled = false;
      btn.textContent = label;
    }
  }
}

export async function setDefaultRemind(days: number): Promise<void> {
  if (!Number.isInteger(days) || days < 0 || days > 365) return;
  const prev = normalizeRemindDays(state.settings.defaultRemindDays);
  const nextSet = new Set(prev);
  if (nextSet.has(days)) nextSet.delete(days);
  else nextSet.add(days);
  const next = normalizeRemindDays([...nextSet]);
  if (next.length === prev.length && next.every((v, i) => v === prev[i])) return;
  ensureSettingsBaseline();
  const seq = ++remindSeq.value;
  state.settings = { ...state.settings, defaultRemindDays: next };
  requestRender(true);
  enqueueSettingsWrite(async () => {
    try {
      const res = await updateSettings({ defaultRemindDays: next });
      confirmedSettings = { ...res.settings };
      if (remindSeq.value === seq) {
        state.settings = { ...state.settings, defaultRemindDays: res.settings.defaultRemindDays };
        toast(next.length ? `默认提前提醒天数设为 ${next.join('、')} 天` : '默认提前提醒天数已清空', 'info');
      }
    } catch (err) {
      if (remindSeq.value === seq) {
        const rollback = confirmedSettings ? confirmedSettings.defaultRemindDays : prev;
        state.settings = { ...state.settings, defaultRemindDays: rollback };
        requestRender(true);
        toast(`保存设置失败：${errorText(err)}`, 'error');
      }
    }
  });
}
