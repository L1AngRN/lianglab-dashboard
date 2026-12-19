import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { AccessConfig } from './config.js';

export interface AccessVerifier {
  /** 校验 Access JWT；通过返回 payload 摘要，失败返回 null（不抛出、不记录 token）。 */
  verify(token: string): Promise<{ sub?: string; email?: string } | null>;
}

/** 从请求头/Cookie 中提取 Cloudflare Access JWT：优先请求头，其次 Cookie。 */
export function extractAccessToken(headers: Headers): string | null {
  const header = headers.get('cf-access-jwt-assertion');
  if (header && header.trim()) return header.trim();
  const cookie = headers.get('cookie');
  if (!cookie) return null;
  for (const part of cookie.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const name = part.slice(0, eq).trim();
    if (name !== 'CF_Authorization') continue;
    let value = part.slice(eq + 1).trim();
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    if (value) return value;
  }
  return null;
}

/**
 * 创建 Cloudflare Access JWT 校验器：校验远程 JWKS 签名、issuer、audience。
 * 仅在 ACCESS_TEAM_DOMAIN 与 ACCESS_AUD 同时配置时可用。
 */
export function createAccessVerifier(access: AccessConfig): AccessVerifier {
  if (!access.enabled) {
    throw new Error('Access 未启用，无法创建校验器');
  }
  const jwks = createRemoteJWKSet(new URL(access.certsUrl), { timeoutDuration: 3000, cooldownDuration: 30_000 });
  return {
    async verify(token: string) {
      try {
        const { payload } = await jwtVerify(token, jwks, {
          issuer: access.issuer,
          audience: access.aud,
          clockTolerance: 5,
        });
        return {
          sub: typeof payload.sub === 'string' ? payload.sub : undefined,
          email: typeof payload.email === 'string' ? payload.email : undefined,
        };
      } catch {
        return null;
      }
    },
  };
}
