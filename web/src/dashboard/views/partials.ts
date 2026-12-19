import { esc } from '../../shared/format';
import { icon } from '../lib';

export function retryButtonHTML(action: string, attrs = '', label = '重试'): string {
  return `<button class="btn btn-sm" type="button" data-action="${esc(action)}"${attrs ? ` ${attrs}` : ''}>${icon('refresh', 13)}${esc(label)}</button>`;
}

export function loadingHTML(text = '加载中…'): string {
  return `<div class="state-block" role="status" aria-live="polite"><span class="spinner" aria-hidden="true"></span><span>${esc(text)}</span></div>`;
}

/** 无数据时的失败态：说明 + 重试按钮。 */
export function errorStateHTML(message: string, action: string, attrs = ''): string {
  return `<div class="state-block error" role="alert">
    <span class="state-msg">${esc(message)}</span>
    ${retryButtonHTML(action, attrs)}
  </div>`;
}

/** 已有旧数据时刷新失败的提示条：保留旧数据并内联重试。 */
export function inlineErrorHTML(message: string, action: string, attrs = ''): string {
  return `<div class="inline-error" role="alert">
    <span class="inline-error-msg">${esc(message)}</span>
    ${retryButtonHTML(action, attrs)}
  </div>`;
}

export function emptyHTML(iconName: string, title: string, desc: string, actionHtml = ''): string {
  return `<div class="empty-state">
    ${icon(iconName, 26)}
    <div class="empty-title">${esc(title)}</div>
    <div class="empty-desc">${esc(desc)}</div>
    ${actionHtml}
  </div>`;
}
