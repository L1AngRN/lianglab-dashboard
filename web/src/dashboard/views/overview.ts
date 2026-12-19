import { clamp, esc, fmtMoney, fmtPct, fmtSpeed, fmtTok, fmtTraffic, formatUptime, hostOf } from '../../shared/format';
import { sparkline } from '../charts';
import { assetStatus, CATEGORY_META, CYCLES, dragHandleHTML, flag, fmtGiB, icon, progressBar, usageTone } from '../lib';
import { orderedAssets, orderedServers, sortedApps } from '../orders';
import { isAiUsageEnabled, isServerMonitorEnabled, state } from '../state';
import type { AppInfo, Asset, ServerInfo } from '../types';
import { emptyHTML, errorStateHTML, inlineErrorHTML, loadingHTML } from './partials';
import { providerBlockHTML, quotaFootnoteHTML } from './quota';
import { tokenBodyHTML } from './token';

function categoryMeta(category: string): { icon: string; tone: string } {
  return CATEGORY_META[category] ?? { icon: 'package', tone: 'gray' };
}

function overviewAssetRowHTML(a: Asset): string {
  const st = assetStatus(a);
  const meta = categoryMeta(a.category);
  const ic = a.icon || meta.icon;
  const cycle = CYCLES[a.cycle];
  const cycleLabel = cycle?.label ?? a.cycle;
  const cycleShort = cycle?.short ?? '';
  const link = a.url
    ? `<a class="icon-btn" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer" title="打开续费链接" aria-label="打开 ${esc(a.name)} 续费链接">${icon('external-link', 15)}</a>`
    : `<span class="icon-btn" title="未设置续费链接" aria-disabled="true" style="opacity:.35">${icon('external-link', 15)}</span>`;
  return `<div class="ov-asset-row" data-drag-item="${esc(a.id)}">
    <span class="tone-tile ov-asset-icon tone-${meta.tone}">${icon(ic, 16)}</span>
    <div class="ov-asset-main">
      <div class="ov-asset-name">${esc(a.name)}</div>
      <div class="ov-asset-sub">${esc(a.category)} · ${esc(a.provider || '—')} · ${esc(cycleLabel)} · ${a.autoRenew ? '自动续费' : '手动续费'}</div>
      <div class="ov-asset-mobile-meta">
        <div class="mm-line"><span class="mm-price">${fmtMoney(a.amount, a.currency)} ${esc(a.currency)}</span><span>${esc(a.nextDate)}</span></div>
        <span class="tag tag-${st.tone}">${esc(st.tag)}</span>
      </div>
    </div>
    <div class="ov-asset-price">${fmtMoney(a.amount, a.currency)}<span>${esc(a.currency)} ${esc(cycleShort)}</span></div>
    <div class="ov-asset-due"><span class="tag tag-${st.tone}">${esc(st.tag)}</span><span class="due-date">${esc(a.nextDate)}</span></div>
    <div class="ov-asset-actions">
      ${dragHandleHTML()}
      ${link}
      <button class="icon-btn" type="button" data-action="renew-asset" data-id="${esc(a.id)}" title="标记已续费" aria-label="标记 ${esc(a.name)} 已续费">${icon('check', 15)}</button>
      <button class="icon-btn" type="button" data-action="edit-asset" data-id="${esc(a.id)}" title="编辑" aria-label="编辑 ${esc(a.name)}">${icon('pencil', 15)}</button>
    </div>
  </div>`;
}

function quickAppHTML(app: AppInfo): string {
  const online = app.status !== 'offline';
  return `<a class="quick-app" href="${esc(app.url)}" target="_blank" rel="noopener noreferrer" aria-label="打开 ${esc(app.name)}" data-drag-item="${esc(app.id)}">
    <div class="qa-top">
      <span class="tone-tile qa-icon tone-${esc(app.tone || 'blue')}">${icon(app.icon || 'layout-grid', 18)}</span>
      <div class="qa-text">
        <div class="qa-name">${esc(app.name)}</div>
        <div class="qa-desc">${esc(app.desc || '—')}</div>
      </div>
      <span class="qa-ext">${icon('arrow-up-right', 16)}</span>
    </div>
    <div class="qa-bottom">
      <span class="qa-domain">${esc(hostOf(app.url))}</span>
      <span class="qa-meta">
        <span class="qa-status"><i class="dot ${online ? 'green' : 'red'}"></i>${online ? '在线' : '离线'}</span>
        ${dragHandleHTML()}
      </span>
    </div>
  </a>`;
}

function serverPanelHTML(s: ServerInfo): string {
  const online = s.online;
  const cpu = online && s.cpuPct != null ? clamp(Number(s.cpuPct), 0, 100) : 0;
  const mem = online && s.memPct != null ? clamp(Number(s.memPct), 0, 100) : 0;
  const disk = online && s.diskPct != null ? clamp(Number(s.diskPct), 0, 100) : 0;
  const cpuVal = online && s.cpuPct != null ? `${fmtPct(s.cpuPct)}%` : '—';
  const memVal = online && s.memUsed != null ? `${fmtGiB(s.memUsed)} / ${fmtGiB(s.memTotal)} GB <small>· ${fmtPct(s.memPct)}%</small>` : '—';
  const diskVal = online && s.diskUsed != null ? `${fmtGiB(s.diskUsed)} / ${fmtGiB(s.diskTotal)} GB <small>· ${fmtPct(s.diskPct)}%</small>` : '—';
  const loadText = s.load ? s.load.map((v) => Number(v).toFixed(2)).join(' / ') : '—';
  const history = s.history ?? [];
  const cpuHistory = history.map((p) => Number(p.cpu) || 0);
  return `<div class="server-panel" data-drag-item="${esc(s.id)}">
    <div class="sp-main">
      <div class="server-top">
        <div class="server-id">
          <span class="server-glyph">${icon('server', 17)}</span>
          <div style="min-width:0">
            <div class="server-name">${esc(s.name)}</div>
            <div class="server-provider">${flag(s.countryCode)}<span>${esc(s.provider)} · ${esc(s.region)}</span></div>
          </div>
        </div>
        <div class="server-top-right">
          <span class="status-badge${online ? '' : ' offline'}"><i class="dot ${online ? 'green' : 'red'}"></i>${online ? '在线' : '离线'}</span>
          ${dragHandleHTML()}
        </div>
      </div>
      <div class="server-specs">${esc(s.os || '—')}<span class="sep">·</span>${esc(s.arch || '—')}<span class="sep">·</span>${s.vcpu} vCPU</div>
    </div>
    <div class="sp-metrics">
      <div class="metric-row">
        <div class="metric-head"><span class="metric-name">CPU</span><span class="metric-val">${esc(cpuVal)}</span></div>
        ${progressBar(online ? cpu : 0, online ? usageTone(cpu) : 'blue', true)}
      </div>
      <div class="metric-row">
        <div class="metric-head"><span class="metric-name">内存</span><span class="metric-val">${online && s.memUsed != null ? memVal : '—'}</span></div>
        ${progressBar(online ? mem : 0, online ? usageTone(mem) : 'blue', true)}
      </div>
      <div class="metric-row">
        <div class="metric-head"><span class="metric-name">磁盘</span><span class="metric-val">${online && s.diskUsed != null ? diskVal : '—'}</span></div>
        ${progressBar(online ? disk : 0, online ? usageTone(disk) : 'blue', true)}
      </div>
    </div>
    <div class="sp-side">
      <div class="server-net">
        <div class="net-rates">
          <span class="net-rate up" title="实时上传">${icon('upload', 13)}${esc(fmtSpeed(s.netUp))}</span>
          <span class="net-rate down" title="实时下载">${icon('download', 13)}${esc(fmtSpeed(s.netDown))}</span>
        </div>
        <div class="server-spark" title="CPU 24 小时趋势">${sparkline(cpuHistory, 'var(--chart-1)')}</div>
      </div>
      <div class="stats-grid">
        <div class="stat-cell"><span class="stat-k">运行时间</span><span class="stat-v">${esc(formatUptime(s.uptimeSeconds))}</span></div>
        <div class="stat-cell"><span class="stat-k">系统负载</span><span class="stat-v">${esc(loadText)}</span></div>
        <div class="stat-cell"><span class="stat-k">累计入站</span><span class="stat-v">${esc(fmtTraffic(s.trafficIn))}</span></div>
        <div class="stat-cell"><span class="stat-k">累计出站</span><span class="stat-v">${esc(fmtTraffic(s.trafficOut))}</span></div>
      </div>
    </div>
  </div>`;
}

export function renderOverview(): string {
  const serversBlock = state.servers;
  const serverList = serversBlock.data;
  const onlineServers = serverList ? serverList.filter((s) => s.online).length : 0;
  const totalServers = serverList ? serverList.length : 0;

  const assets = state.assets;
  const soon = assets.filter((a) => {
    const dl = assetStatus(a).dl;
    return dl >= 0 && dl <= 15;
  }).length;
  const expired = assets.filter((a) => assetStatus(a).dl < 0).length;
  const dueTotal = assets.filter((a) => assetStatus(a).key !== 'normal').length;
  const sortedByExpiry = assets.slice().sort((a, b) => assetStatus(a).dl - assetStatus(b).dl);
  const nextUpcoming = sortedByExpiry.find((a) => assetStatus(a).dl >= 0);
  const topAssets = orderedAssets().slice(0, 6);
  const customAssetOrder = state.assetOrder.length > 0;
  const apps = sortedApps();

  /* ---------- KPI 1：在线服务器 ---------- */
  let serverKpiValue = '—';
  let serverKpiFoot: string;
  if (serverList) {
    serverKpiValue = `${onlineServers}<span class="kpi-den">/ ${totalServers}</span>`;
    if (totalServers === 0) {
      serverKpiFoot = '<span class="kf-item"><span class="dot blue"></span><span>暂无服务器节点</span></span>';
    } else if (onlineServers === totalServers) {
      serverKpiFoot = '<span class="kf-item"><span class="dot green"></span><span class="good">全部在线</span><span>· 0 告警</span></span>';
    } else {
      serverKpiFoot = `<span class="kf-item"><span class="dot red"></span><span class="bad">${totalServers - onlineServers} 台离线</span></span>`;
    }
  } else if (serversBlock.error) {
    serverKpiFoot = '<span class="kf-item"><span class="dot red"></span><span class="bad">Komari 连接失败</span></span>';
  } else {
    serverKpiFoot = '<span class="kf-item"><span class="dot blue"></span><span>连接中…</span></span>';
  }

  /* ---------- KPI 2：15 天内到期 ---------- */
  let dueFoot = '';
  if (expired > 0) {
    dueFoot += `<span class="kf-item"><span class="dot red"></span><span class="bad">${expired} 项已过期</span></span>`;
  }
  if (nextUpcoming) {
    const dl = assetStatus(nextUpcoming).dl;
    dueFoot += `<span class="kf-item"><span class="truncate">最近 ${esc(nextUpcoming.name)} ${dl === 0 ? '今天到期' : `${dl} 天后`}</span></span>`;
  }
  if (!dueFoot) dueFoot = '<span class="kf-item">暂无资产</span>';

  /* ---------- KPI 3：今日 Token 消耗 ---------- */
  const todayBlock = state.usage.today;
  let tokenKpiValue = '—';
  let tokenKpiFoot: string;
  if (todayBlock.data) {
    tokenKpiValue = fmtTok(todayBlock.data.total);
    tokenKpiFoot = `<span class="kf-item"><span class="dot blue"></span><span class="truncate">输入 ${fmtTok(todayBlock.data.input)} · 输出 ${fmtTok(todayBlock.data.output)}</span></span>`;
  } else if (todayBlock.error) {
    tokenKpiFoot = '<span class="kf-item"><span class="dot red"></span><span class="bad">Magpie 连接失败</span></span>';
  } else {
    tokenKpiFoot = '<span class="kf-item"><span class="dot blue"></span><span>连接中…</span></span>';
  }

  const showServers = isServerMonitorEnabled();
  const showAi = isAiUsageEnabled();
  const kpiCards: string[] = [];
  if (showServers) {
    kpiCards.push(`<a class="card kpi-card" href="#/servers">
      <div class="kpi-head"><span>在线服务器</span><span class="kpi-icon">${icon('server', 15)}</span></div>
      <div class="kpi-value">${serverKpiValue}</div>
      <div class="kpi-foot">${serverKpiFoot}</div>
    </a>`);
  }
  kpiCards.push(`<a class="card kpi-card" href="#/assets">
      <div class="kpi-head"><span>15 天内到期</span><span class="kpi-icon">${icon('calendar', 15)}</span></div>
      <div class="kpi-value">${soon}<span class="kpi-unit">项资产</span></div>
      <div class="kpi-foot">${dueFoot}</div>
    </a>`);
  if (showAi) {
    kpiCards.push(`<a class="card kpi-card" href="#/ai">
      <div class="kpi-head"><span>今日 Token 消耗</span><span class="kpi-icon">${icon('sparkles', 15)}</span></div>
      <div class="kpi-value">${tokenKpiValue}</div>
      <div class="kpi-foot">${tokenKpiFoot}</div>
    </a>`);
  }
  const kpis = kpiCards.join('');
  const kpiClass = `kpis-${kpiCards.length}`;

  /* ---------- 资产与续费 ---------- */
  const assetsCard = `<section class="card card-pad span-6">
    <div class="card-head">
      <div class="card-title-wrap">${icon('wallet', 16, 'card-title-icon')}<h2 class="card-title">资产与续费</h2><span class="tag tag-source">本地存储</span></div>
      <div class="card-actions">
        <button class="btn btn-sm" type="button" data-action="open-asset-modal">${icon('plus', 14)}新增</button>
        <a class="link" href="#/assets">全部资产 ${icon('chevron-right', 13)}</a>
      </div>
    </div>
    <div class="ov-asset-list" data-drag-list="assets" data-drag-axis="y">${
      topAssets.length
        ? topAssets.map(overviewAssetRowHTML).join('')
        : `<div class="empty-state" style="padding:26px 12px">${icon('wallet', 24)}<div class="empty-title">还没有资产</div><div class="empty-desc">添加域名、订阅或服务，开始跟踪续费</div><button class="btn btn-sm btn-primary" type="button" data-action="open-asset-modal">${icon('plus', 14)}新增资产</button></div>`
    }</div>
    <div class="ov-asset-foot"><span>${dueTotal} 项需要关注${expired ? ` · ${expired} 项已过期` : ''}</span>${
      customAssetOrder
        ? '<button class="link-btn" type="button" data-action="reset-asset-order">恢复按到期排序</button>'
        : '<span>按到期时间排序</span>'
    }</div>
  </section>`;

  /* ---------- 快捷服务 ---------- */
  const quickCard = `<section class="card card-pad span-6">
    <div class="card-head">
      <div class="card-title-wrap">${icon('layout-grid', 16, 'card-title-icon')}<h2 class="card-title">快捷服务</h2><span class="tag tag-source">在线探测</span></div>
      <div class="card-actions"><a class="link" href="#/apps">管理 ${icon('chevron-right', 13)}</a></div>
    </div>
    <div class="quick-grid" data-drag-list="apps" data-drag-axis="grid">${
      apps.length
        ? apps.map(quickAppHTML).join('')
        : `${emptyHTML('layout-grid', '还没有应用', '在「应用服务」中添加自建服务入口', '<a class="btn btn-sm btn-primary" href="#/apps">前往应用服务</a>')}`
    }</div>
  </section>`;

  /* ---------- 服务器监控 ---------- */
  const komariUrl = state.sources.komari?.url ?? '';
  const komariLink = komariUrl
    ? `<a class="link" href="${esc(komariUrl)}" target="_blank" rel="noopener noreferrer">Komari 监控 ${icon('external-link', 13)}</a>`
    : '';
  let serversBody: string;
  if (serversBlock.data) {
    const stale = serversBlock.error ? inlineErrorHTML(serversBlock.error, 'retry-servers') : '';
    const grid = serversBlock.data.length
      ? `<div class="servers-grid" data-drag-list="servers" data-drag-axis="grid">${orderedServers(serversBlock.data).map(serverPanelHTML).join('')}</div>`
      : emptyHTML('server', '暂无服务器', 'Komari 当前未返回任何节点');
    serversBody = stale + grid;
  } else if (serversBlock.error) {
    serversBody = errorStateHTML(serversBlock.error, 'retry-servers');
  } else {
    serversBody = loadingHTML('正在加载服务器状态…');
  }
  const serversSub = serversBlock.data ? `${onlineServers} / ${totalServers} 在线` : '— / — 在线';
  const serversCard = `<section class="card card-pad span-12">
    <div class="card-head">
      <div class="card-title-wrap">${icon('server', 16, 'card-title-icon')}<h2 class="card-title">服务器监控</h2><span class="tag tag-source">Komari</span></div>
      <div class="card-actions">
        <span class="card-sub">${esc(serversSub)}</span>
        ${komariLink}
      </div>
    </div>
    ${serversBody}
  </section>`;

  /* ---------- AI 使用额度 ---------- */
  const quotasBlock = state.quotas;
  let aiBody: string;
  if (quotasBlock.data) {
    const stale = quotasBlock.error ? inlineErrorHTML(quotasBlock.error, 'retry-quotas') : '';
    if (quotasBlock.data.length) {
      aiBody = `${stale}${quotasBlock.data.map(providerBlockHTML).join('')}${quotaFootnoteHTML(quotasBlock.fetchedAt ?? null)}`;
    } else {
      aiBody = `${stale}${emptyHTML('sparkles', '暂无额度数据', 'Magpie 当前未返回额度或余额信息')}`;
    }
  } else if (quotasBlock.error) {
    aiBody = errorStateHTML(quotasBlock.error, 'retry-quotas');
  } else {
    aiBody = loadingHTML('正在加载 AI 额度…');
  }
  const aiCard = `<section class="card card-pad span-6">
    <div class="card-head">
      <div class="card-title-wrap">${icon('sparkles', 16, 'card-title-icon')}<h2 class="card-title">AI 使用额度</h2><span class="tag tag-source">Magpie</span></div>
      <div class="card-actions"><a class="link" href="#/ai">详情 ${icon('chevron-right', 13)}</a></div>
    </div>
    ${aiBody}
  </section>`;

  /* ---------- Token 消耗 ---------- */
  const range = state.tokenRange;
  const tokenBlock = state.usage[range];
  const rangeSeg = `<div class="segmented" role="group" aria-label="时间范围">
    ${(
      [
        ['today', '今日'],
        ['7d', '7 天'],
        ['30d', '30 天'],
      ] as const
    )
      .map(
        ([k, l]) =>
          `<button type="button" class="${range === k ? 'active' : ''}" data-action="set-token-range" data-range="${k}" aria-pressed="${range === k}">${l}</button>`,
      )
      .join('')}
  </div>`;
  let tokenBody: string;
  if (tokenBlock.data) {
    const stale = tokenBlock.error ? inlineErrorHTML(tokenBlock.error, 'retry-usage', `data-range="${range}"`) : '';
    tokenBody = stale + tokenBodyHTML(tokenBlock.data, true);
  } else if (tokenBlock.error) {
    tokenBody = errorStateHTML(tokenBlock.error, 'retry-usage', `data-range="${range}"`);
  } else {
    tokenBody = loadingHTML('正在加载 Token 用量…');
  }
  const tokenCard = `<section class="card card-pad span-6">
    <div class="card-head">
      <div class="card-title-wrap">${icon('trending-up', 16, 'card-title-icon')}<h2 class="card-title">Token 消耗</h2><span class="tag tag-source">Magpie</span></div>
      <div class="card-actions">${rangeSeg}</div>
    </div>
    ${tokenBody}
  </section>`;

  return `<div class="bento ${kpiClass}">${kpis}${assetsCard}${quickCard}${showServers ? serversCard : ''}${showAi ? `${aiCard}${tokenCard}` : ''}</div>`;
}
