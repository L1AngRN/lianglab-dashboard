<h1 align="center">LiangLab Dashboard</h1>

<p align="center">
  <strong>把个人资产、服务器与 AI 用量，收进一个自托管控制台。</strong>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT"></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-%E2%89%A524-5FA04E?logo=nodedotjs&logoColor=white" alt="Node.js ≥ 24"></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white" alt="TypeScript 5.9"></a>
</p>

<p align="center">
  <img src="assets/landing-page.png" alt="LiangLab Dashboard 落地页" width="100%" />
</p>

LiangLab Dashboard 是一个轻量的个人基础设施面板，用于管理资产与订阅的续费日期、查看服务器状态与资源趋势、统计 AI 用量，以及集中访问常用服务。

生产环境中，单个 Node.js 进程同时托管落地页、控制台与 API，数据保存在本地 SQLite，无需独立数据库服务。Komari 与 Magpie 为可选数据源，仅用于只读展示。

> 个人自用、非商业项目，不提供公开注册或托管服务。

## 功能

- **落地页**：终端风格的初始化动画与控制台入口，不请求后端 API。
- **总览**：集中展示资产到期提醒、快捷服务，以及已启用的服务器监控与 AI 用量区块，支持拖拽排序。
- **资产订阅**：管理域名、VPS、云服务、AI 订阅、手机号等资产，支持计费周期、多档提醒、续费标记、搜索筛选与排序。
- **服务器监控**（可选，Komari）：查看节点在线状态、CPU / 内存 / 磁盘占用、实时网速与流量，以及 24 小时资源趋势。
- **AI 用量**（可选，Magpie）：查看模型额度与余额、今日 / 7 天 / 30 天 Token 消耗、Agent 与模型统计，以及消耗热力图。
- **应用服务**：统一管理常用服务入口，自动探测在线状态，支持分组与排序。
- **通知提醒**：提供资产到期与服务器离线提醒，支持通过 SMTP 邮件发送资产续费提醒。
- **访问控制**：支持接入 Cloudflare Access，适用于个人自托管场景。
- **界面适配**：支持深色 / 浅色主题及移动端访问。

## 界面预览

<p align="center">
  <img src="assets/dashboard-overview.png" alt="总览" width="100%" />
</p>
<p align="center"><sub>总览</sub></p>

<p align="center">
  <img src="assets/dashboard-subscriptions.png" alt="资产订阅" width="100%" />
</p>
<p align="center"><sub>资产订阅</sub></p>

<p align="center">
  <img src="assets/dashboard-servers.png" alt="服务器监控" width="100%" />
</p>
<p align="center"><sub>服务器监控</sub></p>

<p align="center">
  <img src="assets/dashboard-ai.png" alt="AI 用量" width="100%" />
</p>
<p align="center"><sub>AI 用量</sub></p>

## 快速开始

环境要求：Node.js ≥ 24 和 npm。

### 安装依赖

```bash
npm ci
cp .env.example .env
```

根据实际需求修改 `.env`。

### 本地开发

在两个终端中分别运行：

```bash
npm run dev:server
```

```bash
npm run dev:web
```

- 落地页：`http://127.0.0.1:5173/`
- 控制台：`http://127.0.0.1:5173/app#/overview`
- 后端 API：`http://127.0.0.1:8787`

### 生产构建与启动

```bash
npm run build
npm start
```

默认通过 Node.js 进程统一提供前端页面与 API：

- 落地页：`http://127.0.0.1:8787/`
- 控制台：`http://127.0.0.1:8787/app#/overview`
- 健康检查：`http://127.0.0.1:8787/api/health`

## 配置

所有配置通过 `.env` 提供，完整说明见 [`.env.example`](.env.example)。

| 配置项 | 说明 |
| --- | --- |
| `KOMARI_URL` | Komari 只读数据源地址，留空则关闭服务器监控功能 |
| `MAGPIE_URL` | Magpie 只读数据源地址，留空则关闭 AI 用量功能 |
| `HOMEPAGE_URL` | 落地页「查看个人主页」按钮链接 |
| `ACCESS_TEAM_DOMAIN` / `ACCESS_AUD` | Cloudflare Access 配置，需成对填写 |
| `SMTP_*` | 可选的资产到期邮件提醒配置 |

未配置 Cloudflare Access 时，仅用于本机访问，请勿将控制台或 API 直接暴露至公网。

## 部署与备份

- [deploy/lianglab-dashboard.service](deploy/lianglab-dashboard.service)：systemd 用户服务示例。
- [deploy/backup.sh](deploy/backup.sh)：使用 `VACUUM INTO` 备份 SQLite，默认保留最近 14 份备份。
- 公网访问建议使用 Cloudflare Tunnel + Access，应用仅监听 `127.0.0.1:8787`。
- `.env`、数据库及备份文件均已被 `.gitignore` 忽略，请勿提交到仓库。

## 技术栈

- **后端**：Node.js 24 · TypeScript · Hono
- **前端**：Vite · 原生 TypeScript / CSS
- **数据库**：SQLite（`node:sqlite`）
- **部署**：systemd · Cloudflare Tunnel + Access（可选）

## 许可证

本项目基于 [MIT License](LICENSE) 开源。

界面图标来自 [Lucide](https://lucide.dev/)，相关图标遵循其[第三方许可证](https://lucide.dev/license/)。
