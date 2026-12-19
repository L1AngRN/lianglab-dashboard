# Cloudflare Tunnel + Cloudflare Access 配置说明

本文说明如何把 LiangLab Dashboard 通过现有 Cloudflare Tunnel 暴露到公网，并在边缘启用 Cloudflare Access 校验。**所有真实域名、团队域名、AUD、邮箱、Token 与私钥只写在 Cloudflare 控制台或本机环境文件中，禁止写入仓库、提交信息或日志。**

> 约束提醒：
> - 仅通过 Cloudflare Zero Trust 控制台由本人操作现有 Tunnel；不要用脚本读取、修改或重启既有 `cloudflared`、Komari、Magpie、Docker 等服务的配置。
> - 后端只监听 `127.0.0.1:8787`；**不要**把 Magpie 网关 `3425` 或 Magpie Web `3430` 配置到任何 Public Hostname，也不要开放入站端口。
> - 公网入口必须启用 Access；两项 Access 变量同时留空仅适用于本机开发（本地开放模式），切勿在公网暴露开放模式。

## 1. 前置条件

- 已完成生产构建（`npm ci && npm run build`），且 systemd 用户服务 `lianglab-dashboard.service` 能在服务器本机启动。
- 服务器上已有可用的 `cloudflared` Tunnel（本说明不修改其服务或配置文件）。
- 你拥有 Cloudflare Zero Trust 控制台权限，可编辑 Tunnel 的 Public Hostname 与 Access 应用。

## 2. 为现有 Tunnel 添加 Public Hostname

1. 登录 Cloudflare Zero Trust 控制台，进入 **Networks → Tunnels**。
2. 找到现有的 Tunnel，打开其配置（Public Hostname / Routes）。
3. 添加一个 Public Hostname（仅作占位示例：`dashboard.example.com`）：
   - **Service Type**：`HTTP`
   - **URL**：`127.0.0.1:8787`
4. 保存即可；不需要更改现有 Tunnel 的其他 hostname 或服务，也不需要开放服务器入站防火墙端口。

> 如果现有 Tunnel 通过 token 远程管理，请在 Cloudflare 控制台的 Tunnel 配置页面修改，不要在本机替换 token 或重启既有服务。

## 3. 创建 Cloudflare Access 应用

1. 进入 **Access → Applications → Add an application → Self-hosted**。
2. Application name 任意（例如 `LiangLab Dashboard`）；Session Duration 按个人偏好设置。
3. **Application domain** 填写上一步的 Public Hostname（示例 `dashboard.example.com`）。
4. 添加策略：
   - Action：`Allow`
   - Include：`Emails`，只填写你本人的邮箱（占位示例 `you@example.com`）。
   - 不添加任何其他 Allow 规则；按需配置身份提供商（如一次性验证码 One-time PIN）。
5. 保存应用。

## 4. 获取 Team Domain 与 AUD

1. **Team domain**：Zero Trust 控制台 **Settings → General**（或 Access 应用页面顶部）中的团队域名，形如 `your-team.cloudflareaccess.com`（占位示例，替换为你的真实团队域名）。
2. **Application Audience (AUD) Tag**：进入刚才创建的 Access 应用，在 **Overview / Settings** 中复制 AUD 标签（形如长串十六进制字符串）。
3. 这两个值只写入服务器本机环境文件，不要提交或贴到聊天/Issue 中。

## 5. 写入服务器环境文件并重启服务

以下命令在部署服务器上执行（示例路径为 systemd 单元约定的 `~/.config/lianglab-dashboard/env`）：

```bash
install -d -m 700 ~/.config/lianglab-dashboard
install -m 600 .env.example ~/.config/lianglab-dashboard/env
${EDITOR:-nano} ~/.config/lianglab-dashboard/env
chmod 600 ~/.config/lianglab-dashboard/env
```

在文件中确认以下项（尖括号内容为占位符，请替换为实际值；`KOMARI_URL` / `MAGPIE_URL` 按需填写，不需要对应页面时留空并保持关闭）：

```dotenv
HOST=127.0.0.1
PORT=8787
TZ=Asia/Shanghai
KOMARI_URL=https://<your-komari-host>
MAGPIE_URL=https://<your-magpie-host>
ACCESS_TEAM_DOMAIN=<your-team>.cloudflareaccess.com
ACCESS_AUD=<your-access-application-aud>
```

重启服务使配置生效：

```bash
systemctl --user restart lianglab-dashboard.service
systemctl --user status lianglab-dashboard.service
journalctl --user -u lianglab-dashboard.service -n 50 --no-pager
```

启动日志应显示 `认证：Cloudflare Access`（不包含任何 Token、域名之外的密钥或环境变量值）。

### 校验行为

- `ACCESS_TEAM_DOMAIN` 与 `ACCESS_AUD` **必须同时设置或同时留空**；只设置其中一项时服务会启动失败并给出提示。
- 启用后，Token 提取顺序：请求头 `Cf-Access-Jwt-Assertion` 优先，其次 Cookie `CF_Authorization`。
- 后端使用 `jose` 校验 JWT 签名（JWKS 来自 `https://<team-domain>/cdn-cgi/access/certs`）、`iss`（团队域名）与 `aud`（AUD）。
- `GET /api/health` 免鉴权；其余静态页面与 `/api/*` 必须携带有效 JWT，否则返回 `401`（`/api/*` 为 JSON，其他路径为文本）。

## 6. 验证

在本机检查：

```bash
# 健康检查免鉴权，应返回 {"ok":true,...}
curl -fsS http://127.0.0.1:8787/api/health

# 启用 Access 后，本机无 JWT 访问业务接口应返回 401 JSON
curl -i http://127.0.0.1:8787/api/bootstrap
```

在公网检查（将占位域名替换为你的实际 hostname）：

```bash
# 未登录 Access 时，访问业务接口应被拦截（返回 401 或 Access 登录跳转）
curl -i https://<your-dashboard-host>/api/bootstrap
```

在浏览器中打开 `https://<your-dashboard-host>/app#/overview`，完成 Access 登录（会写入 `CF_Authorization` Cookie）后即可正常使用控制台与落地页；落地页 `/` 本身不请求后端接口。

## 7. 常见问题

- **启动报错“ACCESS_TEAM_DOMAIN 与 ACCESS_AUD 必须同时设置或同时留空”**：检查环境文件中两项是否成对填写；不需要 Access 时两项都清空（仅限本机开发）。
- **公网访问一直 401 / 重定向登录**：确认 Cloudflare Access 应用的 Application domain 与 Tunnel 的 Public Hostname 完全一致，策略允许你的邮箱，且系统时间正常。
- **更改 Access 配置后不生效**：确认修改的是 `~/.config/lianglab-dashboard/env`，执行了 `systemctl --user restart lianglab-dashboard.service`，并查看 `journalctl --user -u lianglab-dashboard.service`。
- **不要把 Access 登录 Cookie、JWT 或 Tunnel Token 复制到仓库、Issue、聊天记录或日志中**；如怀疑泄露，立即在 Cloudflare 控制台轮换相关凭据。
