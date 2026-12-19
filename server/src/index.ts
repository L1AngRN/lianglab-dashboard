import { existsSync } from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { REPO_ROOT, loadConfig } from './config.js';
import { Store } from './db.js';
import { EmailNotifier, mailErrorCode } from './email.js';
import { errorMessage } from './errors.js';
import { KomariService } from './komari.js';
import { MagpieService } from './magpie.js';
import { ProbeService } from './probes.js';

const HEATMAP_SYNC_INTERVAL_MS = 5 * 60 * 1000;
const EMAIL_CHECK_INTERVAL_MS = 10 * 60 * 1000;

function loadDotEnv(): void {
  // 生产环境统一使用 systemd EnvironmentFile / 进程环境变量，避免误读仓库里残留的开发 .env
  if (process.env.NODE_ENV === 'production') return;
  const envPath = path.join(REPO_ROOT, '.env');
  if (!existsSync(envPath)) return;
  try {
    // Node 24 原生读取 .env；已存在的环境变量优先（loadEnvFile 不覆盖已有值）
    process.loadEnvFile(envPath);
  } catch (err) {
    console.warn(`[lianglab-dashboard] 读取 .env 失败：${errorMessage(err)}`);
  }
}

function main(): void {
  loadDotEnv();
  const config = loadConfig(process.env);
  const store = new Store(config.dbPath);
  const komari = new KomariService({ baseUrl: config.komariUrl });
  const magpie = new MagpieService({ baseUrl: config.magpieUrl });
  const probes = new ProbeService();
  const email = new EmailNotifier({ config: config.email, store });
  const app = createApp({ config, store, komari, magpie, probes, email });

  const runSync = (force = false) => {
    if (!config.magpieUrl) return;
    if (store.getSettings().aiUsageEnabled === false) return;
    magpie
      .syncDailyUsage(store, { force })
      .then((synced) => {
        if (synced) console.log('[lianglab-dashboard] 每日用量已同步');
      })
      .catch((err) => {
        console.warn(`[lianglab-dashboard] 每日用量同步失败：${errorMessage(err)}`);
      });
  };

  // 接入 Magpie 时：启动同步一次，此后每 5 分钟同步（AI 用量关闭时跳过）
  let syncTimer: NodeJS.Timeout | null = null;
  if (config.magpieUrl) {
    runSync();
    syncTimer = setInterval(() => runSync(), HEATMAP_SYNC_INTERVAL_MS);
    syncTimer.unref();
  }

  let emailTimer: NodeJS.Timeout | null = null;
  if (config.email.enabled) {
    const runEmail = () => {
      email
        .check()
        .then((result) => {
          if (result.reason === 'sent') {
            console.log(`[lianglab-dashboard] 已发送资产订阅提醒邮件（${result.sent} 项）`);
          }
        })
        .catch((err) => {
          const code = mailErrorCode(err);
          console.warn(`[lianglab-dashboard] 邮件提醒发送失败${code ? `（${code}）` : ''}`);
        });
    };
    runEmail();
    emailTimer = setInterval(runEmail, EMAIL_CHECK_INTERVAL_MS);
    emailTimer.unref();
  }

  const server = serve(
    { fetch: app.fetch, port: config.port, hostname: config.host },
    (info) => {
      console.log(
        `[lianglab-dashboard] 服务已启动 http://${config.host}:${info.port}（认证：${config.access.enabled ? 'Cloudflare Access' : '本地开放模式'}）`,
      );
    },
  );

  server.on('error', (err) => {
    console.error(`[lianglab-dashboard] 服务启动失败：${errorMessage(err)}`);
    if (syncTimer) clearInterval(syncTimer);
    if (emailTimer) clearInterval(emailTimer);
    store.close();
    process.exit(1);
  });

  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    if (syncTimer) clearInterval(syncTimer);
    if (emailTimer) clearInterval(emailTimer);
    console.log(`[lianglab-dashboard] 收到 ${signal}，正在关闭服务…`);
    server.close(() => {
      store.close();
      process.exit(0);
    });
    // 兜底：2 秒内未完成则强制退出
    setTimeout(() => {
      store.close();
      process.exit(0);
    }, 2000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

try {
  main();
} catch (err) {
  console.error(`[lianglab-dashboard] 启动失败：${errorMessage(err)}`);
  process.exit(1);
}
