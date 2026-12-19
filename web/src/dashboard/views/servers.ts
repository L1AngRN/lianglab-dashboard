import { clamp, esc, fmtPct, fmtSpeed, fmtTraffic, formatLastSeen, formatUptime } from '../../shared/format';
import { lineChartHTML } from '../charts';
import { dragHandleHTML, flag, fmtGiB, icon, progressBar, usageTone } from '../lib';
import { orderedServers } from '../orders';
import { state } from '../state';
import type { ServerInfo } from '../types';
import { emptyHTML, errorStateHTML, inlineErrorHTML, loadingHTML } from './partials';

function fmtOne(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function loadTextOf(s: ServerInfo): string {
  if (!s.load) return '—';
  return s.load.map((v) => Number(v).toFixed(2)).join(' / ');
}

export function serverDetailHTML(s: ServerInfo): string {
  const online = s.online;
  const cpu = online && s.cpuPct != null ? clamp(Number(s.cpuPct), 0, 100) : 0;
  const mem = online && s.memPct != null ? clamp(Number(s.memPct), 0, 100) : 0;
  const disk = online && s.diskPct != null ? clamp(Number(s.diskPct), 0, 100) : 0;
  const memVal = online && s.memUsed != null ? `${fmtGiB(s.memUsed)} / ${fmtGiB(s.memTotal)} GB <small>· ${esc(fmtPct(s.memPct))}%</small>` : '—';
  const diskVal = online && s.diskUsed != null ? `${fmtGiB(s.diskUsed)} / ${fmtGiB(s.diskTotal)} GB <small>· ${esc(fmtPct(s.diskPct))}%</small>` : '—';
  const cpuVal = online && s.cpuPct != null ? `${esc(fmtPct(s.cpuPct))}%` : '—';
  const history = s.history ?? [];
  let chartHTML: string;
  if (history.length && online) {
    const labels = history.map((p) => p.label || '');
    chartHTML = lineChartHTML(
      [
        { name: 'CPU', color: 'var(--chart-1)', data: history.map((p) => Number(p.cpu) || 0) },
        { name: '内存', color: 'var(--chart-2)', data: history.map((p) => Number(p.mem) || 0) },
      ],
      labels,
      `${s.name} 24 小时资源趋势`,
      100,
    );
  } else {
    chartHTML = `<div class="chart-empty">${online ? '暂无 24 小时历史数据' : '节点离线，暂无 24 小时趋势'}</div>`;
  }
  const headerMeta = online
    ? `运行 ${formatUptime(s.uptimeSeconds)}`
    : `离线 · 上次在线 ${formatLastSeen(s.lastSeen)}`;
  const year = online ? formatUptime(s.uptimeSeconds) : '—';

  return `<section class="card server-detail span-12" data-drag-item="${esc(s.id)}">
    <div class="sd-head">
      <div class="server-id">
        <span class="server-glyph" style="width:38px;height:38px" title="${esc(s.cpuName || s.name)}">${icon('server', 19)}</span>
        <div style="min-width:0">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span class="server-name" style="font-size:15px">${esc(s.name)}</span>
            <span class="tag tag-${online ? 'green' : 'red'}"><i class="dot ${online ? 'green' : 'red'}"></i>${online ? '在线' : '离线'}</span>
          </div>
          <div class="server-provider" style="font-size:12px">${flag(s.countryCode)}<span>${esc(s.provider)} · ${esc(s.region)} · ${esc(s.os || '—')} · ${esc(s.arch || '—')} · ${s.vcpu} vCPU</span></div>
        </div>
      </div>
      <div class="card-actions">
        <span class="tag tag-source">Komari</span>
        <span class="card-sub">${esc(headerMeta)}</span>
        ${dragHandleHTML()}
      </div>
    </div>
    <div class="sd-body">
      <div class="sd-left">
        <div class="sd-metrics">
          <div class="metric-row">
            <div class="metric-head"><span class="metric-name">CPU 使用率</span><span class="metric-val">${esc(cpuVal)}</span></div>
            ${progressBar(online ? cpu : 0, online ? usageTone(cpu) : 'blue')}
          </div>
          <div class="metric-row">
            <div class="metric-head"><span class="metric-name">内存</span><span class="metric-val">${online && s.memUsed != null ? memVal : '—'}</span></div>
            ${progressBar(online ? mem : 0, online ? usageTone(mem) : 'blue')}
          </div>
          <div class="metric-row">
            <div class="metric-head"><span class="metric-name">磁盘</span><span class="metric-val">${online && s.diskUsed != null ? diskVal : '—'}</span></div>
            ${progressBar(online ? disk : 0, online ? usageTone(disk) : 'blue')}
          </div>
        </div>
        <div class="sd-net-row">
          <div class="net-box"><span class="stat-k">${icon('upload', 11)}实时上传</span><span class="stat-v">${esc(fmtSpeed(s.netUp))}</span></div>
          <div class="net-box"><span class="stat-k">${icon('download', 11)}实时下载</span><span class="stat-v">${esc(fmtSpeed(s.netDown))}</span></div>
          <div class="net-box"><span class="stat-k">累计入站流量</span><span class="stat-v">${esc(fmtTraffic(s.trafficIn))}</span></div>
          <div class="net-box"><span class="stat-k">累计出站流量</span><span class="stat-v">${esc(fmtTraffic(s.trafficOut))}</span></div>
        </div>
        <div class="stats-grid" style="gap:8px 14px">
          <div class="stat-cell"><span class="stat-k">系统负载（1 / 5 / 15 分钟）</span><span class="stat-v">${esc(online ? loadTextOf(s) : '—')}</span></div>
          <div class="stat-cell"><span class="stat-k">运行时间</span><span class="stat-v">${esc(year)}</span></div>
        </div>
      </div>
      <div class="sd-chart">
        <div class="sd-chart-head">
          <span class="sd-chart-title">24 小时资源趋势</span>
          <div class="legend">
            <span class="legend-item"><i class="legend-swatch" style="background:var(--chart-1)"></i>CPU</span>
            <span class="legend-item"><i class="legend-swatch" style="background:var(--chart-2)"></i>内存</span>
          </div>
        </div>
        ${chartHTML}
      </div>
    </div>
  </section>`;
}

export function renderServersPage(): string {
  const block = state.servers;
  const list = block.data;
  const total = list ? list.length : 0;
  const online = list ? list.filter((s) => s.online).length : 0;
  const totalCores = list ? list.reduce((acc, s) => acc + (Number(s.vcpu) || 0), 0) : 0;
  const totalMem = list ? list.reduce((acc, s) => acc + (Number(s.memTotal) || 0), 0) : 0;
  const totalDisk = list ? list.reduce((acc, s) => acc + (Number(s.diskTotal) || 0), 0) : 0;
  const summary = list
    ? `${online} / ${total} 台在线 · ${totalCores} vCPU · ${fmtOne(totalMem)} GB 内存 · ${fmtOne(totalDisk)} GB 磁盘`
    : '正在读取服务器状态…';
  const komariUrl = state.sources.komari?.url ?? '';
  const external = komariUrl
    ? `<a class="btn btn-sm" href="${esc(komariUrl)}" target="_blank" rel="noopener noreferrer">${icon('external-link', 13)}打开 Komari 监控</a>`
    : '';

  let body: string;
  if (list) {
    const stale = block.error ? inlineErrorHTML(block.error, 'retry-servers') : '';
    const content = list.length
      ? `<div class="bento" data-drag-list="servers" data-drag-axis="y">${orderedServers(list).map(serverDetailHTML).join('')}</div>`
      : emptyHTML('server', '暂无服务器', 'Komari 当前未返回任何节点');
    body = stale + content;
  } else if (block.error) {
    body = errorStateHTML(block.error, 'retry-servers');
  } else {
    body = loadingHTML('正在加载服务器状态…');
  }

  return `<div class="page-toolbar">
      <span class="toolbar-count">${esc(summary)}</span>
      <div class="spacer"></div>
      <span class="tag tag-source">Komari</span>
      ${external}
    </div>
    ${body}`;
}
