# LiangLab Dashboard

个人自用的自托管数字资产与服务管理面板：**单个 Node 进程同时托管落地页、控制台与 API**，数据持久化在本地 SQLite；上游 Komari 与 Magpie 为可选数据源，仅做只读访问。

- 落地页：`/`
- 控制台：`/app`（Hash 路由：`#/overview`、`#/assets`、`#/servers`、`#/ai`、`#/apps`、`#/settings`）
- 健康检查：`GET /api/health`
- 生产监听：`127.0.0.1:8787`（仅本机，由 Cloudflare Tunnel 反代）

需求与验收标准见 [docs/requirements.md](docs/requirements.md)。

## 功能

- **落地页 `/`**：等宽终端风格，硬编码与真实账户无关的固定示例文案，**不请求任何后端接口**；配置 `HOMEPAGE_URL` 时显示「查看个人主页」按钮，留空隐藏；主题偏好与控制台共用（`localStorage` 键 `lianglab.theme`），支持 `prefers-reduced-motion`。
- **总览**：资产提醒、快捷服务入口，以及已启用的服务器监控与 AI 用量（额度、Token 消耗）区块；未接入或关闭的区块不显示，支持桌面端拖拽排序。
- **资产订阅**：新增/编辑/删除/续费、筛选与排序、到期状态提醒、搜索；数据存入本地 SQLite。
- **服务器**（可选）：读取 Komari 节点状态、资源占用、24 小时曲线，支持自定义顺序与拖拽排序；未配置 `KOMARI_URL` 或设置中关闭后页面隐藏且不请求 Komari。
- **AI 用量**（可选）：读取 Magpie 的模型额度、余额/配额、今日/7 天/30 天用量、Agent 与模型统计、每日热力图；后端每 5 分钟同步一次每日用量并持久化；未配置 `MAGPIE_URL` 或设置中关闭后页面隐藏、停止请求与同步。
- **应用服务**：快捷入口的新增/编辑/删除/移动/筛选、入口在线探测、桌面端拖拽排序；初始为空，全部由用户通过接口/界面配置。
- **设置**：主题、到期提醒开关（含邮件配置状态与测试发送）、默认提醒天数（可多选）、服务器监控 / AI 用量页面功能开关、数据源状态检查；写入即时生效并持久化。未接入的数据源对应开关强制关闭。
- **通知与告警**：资产即将到期/已过期，以及服务器监控启用时的服务器离线提醒；未读徽标、通知列表、单条已读与全部已读均持久化。不包含浏览器通知与 AI 额度预警。可选 SMTP **邮件提醒仅针对资产订阅**：按提醒阶段去重发送（更紧提醒阶段与过期再次提醒），支持设置页一键发送测试邮件；AI 额度与服务器状态不会发邮件。
- **认证**：可选 Cloudflare Access JWT 校验（`Cf-Access-Jwt-Assertion` 请求头优先，其次 `CF_Authorization` Cookie；校验签名 JWKS、`iss`、`aud`）；未配置时为仅限本机开发的开放模式。
- **界面**：原生 TypeScript SPA + 原生 CSS 设计令牌，支持深/浅色与系统主题、1440 / 1024 / 768 / 390 响应式布局、键盘可达性与 Escape 关闭浮层。
- **排序**：仅桌面端鼠标（`pointerType === 'mouse'`）启用拖拽；触屏或窄屏不启用；失败自动回滚并提示。

## 技术栈

| 层次 | 选型 |
|---|---|
| 运行时 | Node.js 24、TypeScript 5.9（`strict`、`noUncheckedIndexedAccess`） |
| 后端 | Hono 4、`@hono/node-server`、`node:sqlite`（`DatabaseSync`）、zod 3、jose 6、nodemailer |
| 前端 | Vite 7 多页入口（`index.html` / `app.html`）+ 原生 TypeScript 模板渲染与事件委托，无前端框架 |
| 测试 | `node:test` + `tsx`，默认离线运行（临时 SQLite 与固定样例数据） |
| 包管理 | npm workspaces（`server`、`web`） |
| 运维 | systemd 用户服务 + Cloudflare Tunnel + Cloudflare Access |

## 目录结构

```text
lianglab-dashboard/
├── docs/requirements.md          # 需求与验收规范
├── package.json                  # workspaces 与统一脚本
├── .env.example                  # 环境变量模板（仅变量名与占位示例）
├── .gitignore                    # 忽略 .env*（保留 .env.example）、数据库、日志、构建产物
├── .github/workflows/
│   ├── ci.yml                    # CI：类型检查、单测、构建、产物与仓库文件检查
│   └── deploy.yml                # CD 模板：默认关闭，配置后启用
├── server/                       # 后端（Hono + SQLite）
│   ├── src/                      # index/app/config/auth/db/dates/cache/schemas/komari/magpie/email/probes
│   ├── test/                     # 单元测试（node:test，文件名与 src 模块一一对应）
│   └── dist/                     # 构建产物（不提交）
├── web/                          # 前端（Vite + TypeScript）
│   ├── index.html                # 落地页入口
│   ├── app.html                  # 控制台入口
│   ├── src/landing/              # 落地页脚本与样式
│   ├── src/dashboard/            # 控制台入口、状态、数据、视图、图表、拖拽、样式
│   ├── src/shared/               # 主题与格式化工具
│   └── dist/                     # 构建产物（不提交）
├── deploy/
│   ├── lianglab-dashboard.service # systemd 用户服务示例
│   ├── backup.sh                 # SQLite 在线备份脚本（VACUUM INTO）
│   └── cloudflare-access.md      # Cloudflare Tunnel + Access 配置与验证说明
└── prototype/                    # 需求阶段设计参考，只读，不参与构建与服务
```

## 快速开始

要求：Node.js ≥ 24、npm（随 Node 提供）。以下命令均在仓库根目录执行。

```bash
npm ci
cp .env.example .env
# 按实际环境编辑 .env（KOMARI_URL / MAGPIE_URL 可选，留空则对应页面保持关闭；不要提交 .env）

# 本地开发（两个终端）
npm run dev:server     # tsx watch，监听 127.0.0.1:8787，自动读取根目录 .env
npm run dev:web        # Vite，监听 127.0.0.1:5173，/api 代理到 8787
```

打开 `http://127.0.0.1:5173/`（落地页）或 `http://127.0.0.1:5173/app#/overview`（控制台）。

生产构建与单进程启动：

```bash
npm run build          # 构建 web/dist 与 server/dist
npm start              # node server/dist/index.js，监听 127.0.0.1:8787
# 或直接 node server/dist/index.js
curl -fsS http://127.0.0.1:8787/api/health
```

类型检查、离线测试与构建：

```bash
npm run typecheck      # server 与 web 的 tsc --noEmit
npm test               # node:test 后端单元测试，离线运行
npm run build
```

> 测试不访问真实 Komari / Magpie 或个人服务，不依赖 `.env` 或密钥；CI 中不注入任何真实配置。

## 环境变量

变量由 `server/src/config.ts` 的 `loadConfig()` 统一读取并校验；本地开发从根目录 `.env` 加载（已存在的环境变量优先），线上由 systemd `EnvironmentFile` 加载。

| 变量 | 默认值 | 说明 |
|---|---|---|
| `PORT` | `8787` | 监听端口（1–65535） |
| `HOST` | `127.0.0.1` | 监听地址；线上保持 `127.0.0.1`，只经 Tunnel 反代 |
| `DASHBOARD_DB` | `<repo>/server/data/dashboard.db` | SQLite 文件路径；相对路径按仓库根解析 |
| `WEB_DIST` | `<repo>/web/dist` | 前端构建产物目录 |
| `HOMEPAGE_URL` | 空 | 落地页「查看个人主页」按钮链接（仅支持 http/https）；留空则隐藏该按钮 |
| `KOMARI_URL` | 空 | Komari 基地址（只做只读 HTTP GET）；留空表示不接入，服务器页面与总览区块保持关闭（`/api/servers` 返回 503）；支持与 Magpie 位于不同主机/端口 |
| `MAGPIE_URL` | 空 | Magpie 网关基地址（只读）；留空表示不接入，AI 用量页面与总览区块保持关闭（`/api/ai/*` 返回 503）；支持与 Komari 位于不同主机/端口 |
| `TZ` | 进程环境时区 | 线上建议 `Asia/Shanghai`（systemd 单元已设置） |
| `ACCESS_TEAM_DOMAIN` | 空 | Cloudflare Zero Trust 团队域名，如 `your-team.cloudflareaccess.com` |
| `ACCESS_AUD` | 空 | Cloudflare Access 应用的 Audience（AUD）标签 |
| `SMTP_HOST` | 空 | SMTP 服务器地址；留空关闭邮件提醒（邮件仅发送资产订阅到期提醒） |
| `SMTP_PORT` | `465` | SMTP 端口（1–65535） |
| `SMTP_SECURE` | 按端口 | `true` 使用 SSL，`false` 使用 STARTTLS；留空时 465 端口默认 SSL，其余默认 STARTTLS |
| `SMTP_USER` | 空 | SMTP 用户名；与 `SMTP_PASS` 必须同时设置或同时留空 |
| `SMTP_PASS` | 空 | SMTP 授权码/应用专用密码；仅写入本机环境文件，不提交、不输出日志 |
| `MAIL_FROM` | `SMTP_USER` | 发件人地址，支持 `Name <addr>` |
| `MAIL_TO` | 空 | 收件人地址，多个用逗号/分号分隔；启用 SMTP 时必填 |
| `EMAIL_SEND_HOUR` | `9` | 每天发送资产邮件提醒的时间点（0–23，Asia/Shanghai；到达后首次检查发送） |

约定：

- `ACCESS_TEAM_DOMAIN` 与 `ACCESS_AUD` **必须同时设置或同时留空**；只设置其中一项时服务启动报错退出。两项同时留空为**本地开放模式**，仅用于本机开发，切勿在公网或非本机监听时使用。
- 邮件提醒可选：`SMTP_HOST` 留空即关闭；设置后必须同时配置 `MAIL_TO` 与发件地址（`MAIL_FROM` 或 `SMTP_USER`），`SMTP_USER` / `SMTP_PASS` 成对出现。邮件仅针对资产订阅，全天每 10 分钟检查，每天在 `EMAIL_SEND_HOUR` 后的首次检查发送当天待发提醒（发送成功后当天不再发送，新提醒顺延到次日；发送失败下一轮重试），同一资产同一提醒阶段只发一次；可在控制台「设置 → 通知提醒」发送测试邮件，或调用 `POST /api/email/test`。
- `.env` 与线上 `~/.config/lianglab-dashboard/env` 都不提交；`.gitignore` 覆盖 `.env*` 且不忽略 `.env.example`。`.env.example` 只包含变量名、占位值与注释。
- 真实域名、主机信息、Access 配置、Token、Cookie、JWT、SSH 私钥、SMTP 授权码与个人邮箱等只允许存在于本机环境文件或 GitHub Secrets / Environment secrets。

## 认证与安全

- 启用 Cloudflare Access 后，除 `GET /api/health` 外的静态页面与 `/api/*` 均要求有效 JWT；Token 优先取 `Cf-Access-Jwt-Assertion` 请求头，其次取 `CF_Authorization` Cookie。
- 校验内容包含签名（远程 JWKS）、签发者 `iss` 与受众 `aud`。无 Token 或校验失败时：`/api/*` 返回 JSON `401`，其他路径返回 `401 Unauthorized`。
- 对 Komari、Magpie 仅执行只读请求，不修改或重启任何既有服务；不读取 Agent 会话、API Key 或 Tunnel 配置。
- 后端默认只监听 `127.0.0.1`；不要将 Magpie 的 `3425` / `3430` 暴露到公网。
- 日志不输出 JWT、Cookie、密钥、SMTP 授权码、邮箱地址或环境变量；API 错误响应统一为 `{ "error": { "message": "..." } }`，不泄露堆栈、内部路径或 SMTP 服务器细节（邮件错误仅返回脱敏后的中文提示）。
- 安全响应头（`X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy` 等）由后端统一添加；静态资源仅从 `WEB_DIST` 读取并防目录穿越。

## 数据与存储

SQLite 数据库默认位于 `server/data/dashboard.db`（WAL 模式，运行时自动建表）：

- `assets`：资产订阅（名称、分类、图标、服务商、金额、币种、周期、下次到期日、自动续费、提醒天数（可多选，JSON 数组）、备注等）。
- `apps`：应用服务快捷入口（名称、地址、描述、图标、色调、分组、排序）。
- `kv`：设置 `settings`、通知已读 `read_notifs`、邮件提醒去重状态 `email_sent`、资产/服务器/应用排序等 JSON。
- `daily_usage`：按日期持久化的用量历史（供热力图与 30 天统计使用）。

备份与恢复见下文「备份与恢复」。数据库、备份、日志和运行时数据均已在 `.gitignore` 中排除。

## 生产部署

### 1. 构建

```bash
npm ci
npm run build
```

确认产物存在：`web/dist/index.html`、`web/dist/app.html`、`server/dist/index.js`。

### 2. 准备环境文件

```bash
install -d -m 700 ~/.config/lianglab-dashboard
install -m 600 .env.example ~/.config/lianglab-dashboard/env
# 编辑 ~/.config/lianglab-dashboard/env，按实际环境填写；保持权限 600
chmod 600 ~/.config/lianglab-dashboard/env
```

线上至少确认：`HOST=127.0.0.1`、`PORT=8787`、`TZ=Asia/Shanghai`；按需填写有效的 `KOMARI_URL` / `MAGPIE_URL`（留空则对应页面关闭）；需要公网访问时填写 `ACCESS_TEAM_DOMAIN` 与 `ACCESS_AUD`（步骤见 [deploy/cloudflare-access.md](deploy/cloudflare-access.md)）。

### 3. systemd 用户服务

```bash
mkdir -p ~/.config/systemd/user
cp deploy/lianglab-dashboard.service ~/.config/systemd/user/lianglab-dashboard.service
systemctl --user daemon-reload
systemctl --user enable --now lianglab-dashboard.service
loginctl enable-linger "$USER"
systemctl --user status lianglab-dashboard.service
journalctl --user -u lianglab-dashboard.service -f
```

单元文件（`deploy/lianglab-dashboard.service`）要点：`WorkingDirectory=/opt/lianglab-dashboard`、`ExecStart=/usr/bin/env node server/dist/index.js`、`EnvironmentFile=%h/.config/lianglab-dashboard/env`、`Restart=on-failure`、`RestartSec=3`。如仓库路径不同或 Node 由版本管理器安装，请相应调整 `WorkingDirectory` 与 `ExecStart` 的 Node 绝对路径。

### 4. 公网入口与 Access

按 [deploy/cloudflare-access.md](deploy/cloudflare-access.md) 在现有 Cloudflare Tunnel 上添加 Public Hostname 指向 `http://127.0.0.1:8787`，并为该域名配置仅允许本人访问的 Cloudflare Access 应用，然后重启服务：

```bash
systemctl --user restart lianglab-dashboard.service
```

本服务不自动修改既有 Komari、Magpie、`cloudflared`、Docker 或 Tunnel 配置。

### 5. 健康检查

```bash
curl -fsS http://127.0.0.1:8787/api/health
# 期望返回 {"ok":true,...}；该路径在启用 Access 时也免鉴权
```

## 备份与恢复

`deploy/backup.sh` 使用 Node 24 内置的 `node:sqlite` 执行 `VACUUM INTO`，生成一致性快照，不依赖外部 `sqlite3` 命令，不输出环境变量或密钥。

```bash
deploy/backup.sh
# 成功时向 stdout 输出备份文件路径，默认形如：
# <repo>/server/data/backups/dashboard-<YYYYMMDD-HHMMSS>.db
```

可选环境变量：

| 变量 | 默认值 | 说明 |
|---|---|---|
| `DASHBOARD_DB` | `<repo>/server/data/dashboard.db` | 源数据库路径；相对路径按仓库根解析 |
| `BACKUP_DIR` | `<数据库所在目录>/backups` | 备份输出目录 |
| `BACKUP_KEEP` | `14` | 保留最近多少份同名前缀备份，超出自动清理 |

可加入定时任务（例如每天 03:15 执行；日志中不含敏感信息）：

```cron
15 3 * * * /opt/lianglab-dashboard/deploy/backup.sh >/dev/null 2>&1
```

恢复步骤（先停服务，避免写入冲突）：

```bash
systemctl --user stop lianglab-dashboard.service
cp server/data/backups/dashboard-<时间戳>.db server/data/dashboard.db
rm -f server/data/dashboard.db-wal server/data/dashboard.db-shm
systemctl --user start lianglab-dashboard.service
curl -fsS http://127.0.0.1:8787/api/health
```

## API 概览

- 健康检查：`GET /api/health`
- 初始化数据：`GET /api/bootstrap`
- 资产：`POST /api/assets`、`PUT /api/assets/:id`、`DELETE /api/assets/:id`、`POST /api/assets/:id/renew`
- 应用：`GET /api/apps`、`POST /api/apps`、`PUT /api/apps/:id`、`DELETE /api/apps/:id`、`POST /api/apps/:id/move`
- 排序：`PUT|DELETE /api/orders/assets`、`PUT|DELETE /api/orders/servers`、`PUT /api/orders/apps`
- 设置与通知：`PUT /api/settings`、`PUT /api/read-notifs`
- 实时数据：`GET /api/servers`、`GET /api/ai/quotas`、`GET /api/ai/usage`、`GET /api/ai/heatmap`（对应数据源未接入或在设置中关闭时返回 503）
- 数据源状态：`GET /api/sources/status`
- 未匹配的 `/api/*` 返回 JSON `404`。

## CI / CD

- **CI（`.github/workflows/ci.yml`，已启用）**：在 `push` 到 `main`、所有 `pull_request` 与手动 `workflow_dispatch` 时运行；Ubuntu + Node 24 + npm 缓存；依次执行 `npm ci`、`npm run typecheck`、`npm test`、`npm run build`，校验 `web/dist/index.html`、`web/dist/app.html`、`server/dist/index.js` 存在，并检查仓库未提交 `.env*`（`.env.example` 除外）、`server/data/`、数据库、备份、日志、构建产物等。CI 不读取、不需要任何 Secret 或 `.env`，测试完全离线。
- **CD（`.github/workflows/deploy.yml`，模板默认关闭）**：触发条件为 `push` 到 `main`（等待同一提交的 CI 通过）或手动 `workflow_dispatch`；仅允许 `refs/heads/main`，同一时间只运行一个部署任务（concurrency `production-deploy`），目标 GitHub Environment 为 `production`。启用前需人工完成 systemd 服务、环境文件与 Tunnel/Access 初始化，并在部署服务器安装仅限本仓库的 self-hosted runner（labels：`self-hosted`、`linux`，以服务运行用户运行并启用 linger）。配置仓库或 Environment Variable `CD_ENABLED=true` 后启用；可选 Variables：`DEPLOY_DIR`、`DASHBOARD_DB`、`BACKUP_DIR`、`BACKUP_KEEP`。流程包含：记录当前提交并调用 `deploy/backup.sh` 备份 SQLite → 拉取并检出目标提交（校验位于 `origin/main`）→ `npm ci && npm run build` → 重启 `lianglab-dashboard.service` → 30 秒内轮询 `/api/health` 直到 `ok: true`；失败时自动检出上一版本、重新构建并重启，若回滚后健康检查仍失败会明确报错提示人工处理，同时保留备份，成功/失败均写入 `server/data/deploy-history.log` 并保留最近 `BACKUP_KEEP` 条发布记录。若后续改用 SSH 部署方案，SSH 私钥/主机/用户等凭据只存放于 GitHub Actions Secrets / Environment secrets，仅在步骤 `env:` 中注入，禁止 `set -x` 或打印。

## 隐私与提交检查

提交前请确认：

```bash
git status --short
git diff --cached
```

仓库中不得出现 `.env` / `.env.local` / `.env.*`（`.env.example` 除外）、数据库文件、备份、日志、构建产物、真实域名/主机/邮箱/Token/JWT/Cookie/私钥，以及落地页或前端源码中的真实账户数据。若发现敏感信息误提交，应立即更换对应凭据并清理历史。
