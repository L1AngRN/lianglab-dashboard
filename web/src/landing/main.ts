import { applyThemeToDocument, getThemePref, resolveTheme, saveThemePref } from '../shared/theme';

interface ScriptLog {
  mark: string;
  key: string;
  val: string;
  tone?: string;
  wait: number;
}

const CMD_INIT = 'lianglab init --profile personal';
const CMD_OPEN = 'open dashboard --route overview';

// 静态示例日志：仅用于落地页初始化终端动画，不请求后端接口，也不代表实时数据。
const SCRIPT_LOGS: ScriptLog[] = [
  { mark: '◆', key: '初始化工作区', val: '~/lianglab', tone: 'is-dim', wait: 220 },
  { mark: '◇', key: '载入资产清单', val: '10 项 · 3 项 30 天内到期', wait: 260 },
  { mark: '◇', key: '轮询服务器节点', val: '3 / 3 在线', wait: 250 },
  { mark: '◇', key: '同步 AI 用量', val: '今日 18.42M tokens', wait: 300 },
  { mark: '◇', key: '挂载快捷服务', val: '6 个入口', wait: 220 },
  { mark: '◇', key: '校验访问策略', val: 'Cloudflare Access', wait: 260 },
  { mark: '✓', key: '控制台已就绪', val: '就绪', tone: 'is-ok', wait: 200 },
];

const root = document.documentElement;
const themeBtn = document.getElementById('themeToggle');
const themeLabel = document.getElementById('themeLabel');

function applyTheme(theme: 'light' | 'dark'): void {
  applyThemeToDocument(theme);
  if (!themeBtn || !themeLabel) return;
  const nextLabel = theme === 'dark' ? '浅色' : '深色';
  const title = `切换到${nextLabel}模式`;
  themeLabel.textContent = nextLabel;
  themeBtn.setAttribute('aria-label', title);
  themeBtn.setAttribute('title', title);
}

// 初始偏好由 <head> 内联脚本在 CSS 之前应用；这里同步按钮文案。
applyTheme(resolveTheme(getThemePref()));
root.dataset.themePref = getThemePref();

// 「查看个人主页」按钮：链接由服务端按 HOMEPAGE_URL 注入，未配置时隐藏。
const homeLink = document.getElementById('homeLink');
if (homeLink instanceof HTMLAnchorElement) {
  const homeUrl = homeLink.getAttribute('href') ?? '';
  if (/^https?:\/\//i.test(homeUrl)) homeLink.style.display = '';
  else homeLink.remove();
}

themeBtn?.addEventListener('click', () => {
  const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
  saveThemePref(next);
  root.dataset.themePref = next;
  applyTheme(next);
});

/* ---------- 网格聚光与视差（仅桌面精细指针，且未开启减少动效） ---------- */
const bg = document.getElementById('bg');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');

if (bg && finePointer.matches && !reduceMotion.matches) {
  let targetX = 0;
  let targetY = 0;
  let curX = 0;
  let curY = 0;
  let rafPending = false;

  const applyPointer = (): void => {
    rafPending = false;
    curX += (targetX - curX) * 0.18;
    curY += (targetY - curY) * 0.18;
    bg.style.setProperty('--gx', `${(68 + curX * 9).toFixed(2)}%`);
    bg.style.setProperty('--gy', `${(46 + curY * 8).toFixed(2)}%`);
    bg.style.setProperty('--px', curX.toFixed(3));
    bg.style.setProperty('--py', curY.toFixed(3));
    if (Math.abs(targetX - curX) > 0.001 || Math.abs(targetY - curY) > 0.001) schedulePointer();
  };
  const schedulePointer = (): void => {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(applyPointer);
  };
  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') return;
      targetX = (e.clientX / window.innerWidth - 0.5) * 2;
      targetY = (e.clientY / window.innerHeight - 0.5) * 2;
      schedulePointer();
    },
    { passive: true },
  );
  document.documentElement.addEventListener('mouseleave', () => {
    targetX = 0;
    targetY = 0;
    schedulePointer();
  });
}

/* ---------- 终端初始化动画 ---------- */
const termBody = document.getElementById('termBody');
const statusEl = document.getElementById('termStatus');
const statusText = document.getElementById('termStatusText');
const replayBtn = document.getElementById('replayBtn');

let runId = 0;
let timers: number[] = [];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const t = window.setTimeout(resolve, ms);
    timers.push(t);
  });
}

function clearTimers(): void {
  for (const t of timers) window.clearTimeout(t);
  timers = [];
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function makeLine(cls: string, animate = true): HTMLDivElement {
  return el('div', `t-line ${cls}${animate ? ' enter' : ''}`);
}

function makeCursor(): HTMLSpanElement {
  const cursor = el('span', 't-cursor');
  cursor.setAttribute('aria-hidden', 'true');
  return cursor;
}

function setStatus(mode: 'running' | 'ready'): void {
  if (!statusEl || !statusText) return;
  statusEl.classList.toggle('is-ready', mode === 'ready');
  statusText.textContent = mode === 'ready' ? '就绪' : '初始化中';
}

function addSpacer(): void {
  if (termBody) termBody.appendChild(el('div', 't-spacer'));
}

async function typeCommand(text: string, id: number, speed: number): Promise<void> {
  if (!termBody) return;
  const line = makeLine('t-cmd');
  line.appendChild(el('span', 't-prompt', '$'));
  const span = el('span', 't-text');
  line.appendChild(span);
  line.appendChild(makeCursor());
  termBody.appendChild(line);
  for (let i = 0; i < text.length; i++) {
    if (id !== runId) return;
    span.textContent += text.charAt(i);
    const ch = text.charAt(i);
    const delay = speed + (ch === ' ' ? -8 : 0) + (ch === '-' ? 34 : 0) + ((i * 7) % 5) * 7;
    await sleep(Math.max(18, delay));
  }
}

function addLog(item: ScriptLog, animate = true): void {
  if (!termBody) return;
  const line = makeLine(`t-log${item.tone ? ` ${item.tone}` : ''}`, animate);
  line.appendChild(el('span', 't-mark', item.mark));
  line.appendChild(el('span', 't-key', item.key));
  line.appendChild(el('span', 't-dots'));
  line.appendChild(el('span', 't-val', item.val));
  termBody.appendChild(line);
}

function addResult(label: string, path: string, animate = true): void {
  if (!termBody) return;
  const line = makeLine('t-result', animate);
  line.appendChild(el('span', 't-mark', '→'));
  line.appendChild(el('span', 't-label', label));
  line.appendChild(el('span', 't-path', path));
  termBody.appendChild(line);
}

function addMeta(strong: string, animate = true): void {
  if (!termBody) return;
  const line = makeLine('t-meta', animate);
  line.appendChild(document.createTextNode('assets · servers · ai · services  —  '));
  line.appendChild(el('b', '', strong));
  termBody.appendChild(line);
}

function addFinalPrompt(animate = true): void {
  if (!termBody) return;
  const line = makeLine('t-cmd t-final', animate);
  line.appendChild(el('span', 't-prompt', '$'));
  line.appendChild(makeCursor());
  termBody.appendChild(line);
}

function removeCursors(): void {
  if (!termBody) return;
  termBody.querySelectorAll('.t-cursor').forEach((c) => c.remove());
}

async function play(): Promise<void> {
  if (!termBody) return;
  const myId = ++runId;
  clearTimers();
  termBody.innerHTML = '';
  setStatus('running');
  await sleep(520);
  if (myId !== runId) return;

  await typeCommand(CMD_INIT, myId, 34);
  if (myId !== runId) return;
  await sleep(260);
  if (myId !== runId) return;
  removeCursors();

  for (const item of SCRIPT_LOGS) {
    if (myId !== runId) return;
    addLog(item);
    await sleep(item.wait);
    if (myId !== runId) return;
  }

  await sleep(230);
  if (myId !== runId) return;
  addSpacer();
  await sleep(140);
  if (myId !== runId) return;

  await typeCommand(CMD_OPEN, myId, 32);
  if (myId !== runId) return;
  await sleep(260);
  if (myId !== runId) return;
  removeCursors();

  addResult('控制台入口', '/app#/overview');
  await sleep(220);
  if (myId !== runId) return;
  addMeta('ready');
  await sleep(200);
  if (myId !== runId) return;

  addSpacer();
  await sleep(90);
  if (myId !== runId) return;
  addFinalPrompt();
  setStatus('ready');
}

function renderFinalState(): void {
  if (!termBody) return;
  clearTimers();
  runId++;
  termBody.innerHTML = '';
  const line1 = makeLine('t-cmd', false);
  line1.appendChild(el('span', 't-prompt', '$'));
  line1.appendChild(el('span', 't-text', CMD_INIT));
  termBody.appendChild(line1);
  for (const item of SCRIPT_LOGS) addLog(item, false);
  addSpacer();
  const line2 = makeLine('t-cmd', false);
  line2.appendChild(el('span', 't-prompt', '$'));
  line2.appendChild(el('span', 't-text', CMD_OPEN));
  termBody.appendChild(line2);
  addResult('控制台入口', '/app#/overview', false);
  addMeta('ready', false);
  addSpacer();
  addFinalPrompt(false);
  setStatus('ready');
}

function replay(): void {
  replayBtn?.classList.remove('is-spin');
  // 强制重排以重新触发旋转动画。
  void replayBtn?.offsetWidth;
  replayBtn?.classList.add('is-spin');
  if (reduceMotion.matches) renderFinalState();
  else void play();
}

replayBtn?.addEventListener('click', replay);

if (reduceMotion.matches) {
  renderFinalState();
} else {
  void play();
}
