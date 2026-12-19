import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP_NAME = 'LiangLab Dashboard';
export const APP_VERSION = '1.0.0';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// server/src 或 server/dist 的上级再上级即仓库根目录
export const REPO_ROOT = path.resolve(HERE, '../..');

export interface AccessConfig {
  enabled: boolean;
  teamDomain: string;
  aud: string;
  issuer: string;
  certsUrl: string;
}

export interface EmailConfig {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  to: string[];
  sendHour: number;
}

export interface Config {
  name: string;
  version: string;
  port: number;
  host: string;
  dbPath: string;
  webDist: string;
  komariUrl: string;
  magpieUrl: string;
  homepageUrl: string;
  access: AccessConfig;
  email: EmailConfig;
}

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

function parseOptionalBaseUrl(raw: string | undefined, name: string): string {
  const value = (raw ?? '').trim();
  if (!value) return '';
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} 必须是合法的 http(s) 地址`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`${name} 必须是合法的 http(s) 地址`);
  }
  return stripTrailingSlash(parsed.toString());
}

function parsePort(raw: string | undefined): number {
  const value = (raw ?? '').trim();
  if (!value) return 8787;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 65535) {
    throw new Error('PORT 必须是 1–65535 之间的整数');
  }
  return n;
}

function parseAccess(env: NodeJS.ProcessEnv): AccessConfig {
  const teamRaw = String(env.ACCESS_TEAM_DOMAIN ?? '').trim();
  const audRaw = String(env.ACCESS_AUD ?? '').trim();
  const hasTeam = teamRaw.length > 0;
  const hasAud = audRaw.length > 0;
  if (hasTeam !== hasAud) {
    throw new Error('ACCESS_TEAM_DOMAIN 与 ACCESS_AUD 必须同时设置或同时留空');
  }
  if (!hasTeam) {
    return { enabled: false, teamDomain: '', aud: '', issuer: '', certsUrl: '' };
  }
  const withScheme = /^https?:\/\//i.test(teamRaw) ? teamRaw : `https://${teamRaw}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('ACCESS_TEAM_DOMAIN 格式无效');
  }
  if (!parsed.host || /\s/.test(parsed.host)) {
    throw new Error('ACCESS_TEAM_DOMAIN 格式无效');
  }
  const issuer = `${parsed.protocol}//${parsed.host}`;
  return {
    enabled: true,
    teamDomain: parsed.host,
    aud: audRaw,
    issuer,
    certsUrl: `${issuer}/cdn-cgi/access/certs`,
  };
}

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:]+\.[^\s@<>(),;:]+$/;

function isValidMailbox(value: string): boolean {
  return EMAIL_RE.test(value);
}

function parseSendHour(raw: string | undefined): number {
  const value = (raw ?? '').trim();
  if (!value) return 9;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 23) {
    throw new Error('EMAIL_SEND_HOUR 必须是 0–23 之间的整数');
  }
  return n;
}

function parseSecure(raw: string | undefined, port: number): boolean {
  const value = (raw ?? '').trim().toLowerCase();
  if (!value) return port === 465;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  throw new Error('SMTP_SECURE 需为 true 或 false');
}

function parseMailTo(raw: string | undefined): string[] {
  const tokens = String(raw ?? '')
    .split(/[\s,;，；]+/)
    .map((v) => v.trim())
    .filter(Boolean);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    if (!isValidMailbox(token)) throw new Error('MAIL_TO 包含无效邮箱地址');
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(token);
  }
  return out;
}

function parseEmail(env: NodeJS.ProcessEnv): EmailConfig {
  const sendHour = parseSendHour(env.EMAIL_SEND_HOUR);
  const host = String(env.SMTP_HOST ?? '').trim();
  if (!host) {
    return { enabled: false, host: '', port: 465, secure: true, user: '', pass: '', from: '', to: [], sendHour };
  }
  if (/\s|\//.test(host)) throw new Error('SMTP_HOST 格式无效');
  const portRaw = String(env.SMTP_PORT ?? '').trim();
  const port = portRaw ? Number(portRaw) : 465;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SMTP_PORT 必须是 1–65535 之间的整数');
  }
  const secure = parseSecure(env.SMTP_SECURE, port);
  const user = String(env.SMTP_USER ?? '').trim();
  const pass = String(env.SMTP_PASS ?? '');
  if (Boolean(user) !== Boolean(pass)) {
    throw new Error('SMTP_USER 与 SMTP_PASS 必须同时设置或同时留空');
  }
  const fromRaw = String(env.MAIL_FROM ?? '').trim();
  const from = fromRaw || user;
  if (!from) throw new Error('SMTP_HOST 已设置时必须配置 MAIL_FROM 或 SMTP_USER');
  if (/[\r\n]/.test(from)) throw new Error('MAIL_FROM 格式无效');
  const angle = /<([^>]+)>\s*$/.exec(from);
  if (!isValidMailbox(angle ? angle[1]!.trim() : from)) {
    throw new Error('MAIL_FROM 格式无效');
  }
  const to = parseMailTo(env.MAIL_TO);
  if (to.length === 0) throw new Error('SMTP_HOST 已设置时必须配置 MAIL_TO');
  return { enabled: true, host, port, secure, user, pass, from, to, sendHour };
}

/** 读取并校验环境变量；参数便于单测注入。 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, rootDir: string = REPO_ROOT): Config {
  const port = parsePort(env.PORT);
  const host = String(env.HOST ?? '').trim() || '127.0.0.1';
  const dbRaw = String(env.DASHBOARD_DB ?? '').trim();
  const webRaw = String(env.WEB_DIST ?? '').trim();
  const dbPath = dbRaw ? path.resolve(rootDir, dbRaw) : path.resolve(rootDir, 'server/data/dashboard.db');
  const webDist = webRaw ? path.resolve(rootDir, webRaw) : path.resolve(rootDir, 'web/dist');
  const komariUrl = parseOptionalBaseUrl(env.KOMARI_URL, 'KOMARI_URL');
  const magpieUrl = parseOptionalBaseUrl(env.MAGPIE_URL, 'MAGPIE_URL');
  const homepageUrl = parseOptionalBaseUrl(env.HOMEPAGE_URL, 'HOMEPAGE_URL');
  const access = parseAccess(env);
  const email = parseEmail(env);
  return {
    name: APP_NAME,
    version: APP_VERSION,
    port,
    host,
    dbPath,
    webDist,
    komariUrl,
    magpieUrl,
    homepageUrl,
    access,
    email,
  };
}
