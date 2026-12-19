# LiangLab Dashboard 需求文档

- 文档版本：v1.0（2026-12-18）
- 产品名称：LiangLab Dashboard
- 部署形态：自托管单服务，个人自用，部署在 `your-server` 服务器
- 设计参考原型：
  - 控制台：`prototype/index.html`（已定稿的交互与视觉基准）
  - 落地页：`prototype/landing-b.html`（方案 B · 原生主题终端风）

> 说明：原型中的「模拟数据」「演示数据」「原型」「后续由 XX 提供」「仅保存配置」「本地模拟」「未连接真实服务」等占位文案，正式开发时**全部移除**，替换为真实数据源、真实状态或中性的空/加载/错误状态文案。

---

## 1. 项目概述

### 1.1 目标

把个人数字资产与自建服务集中到一个控制台：

1. **资产订阅与续费提醒**：记录域名、VPS、云服务、AI 订阅、手机号、代理订阅等的金额、周期、下次续费日与提醒天数，支持站内通知与可选的 SMTP 邮件提醒（邮件仅发送资产订阅提醒）。
2. **服务器监控**：通过 Komari 实时查看服务器在线状态、CPU / 内存 / 磁盘、网络速率、累计流量、负载、运行时间与 24 小时趋势。
3. **AI 用量与额度**：通过 Magpie 查看各 AI 服务额度/余额、Token 消耗（今日 / 7 天 / 30 天）、Agent 与模型分布、年度消耗热力图。
4. **应用服务入口**：管理自建服务快捷入口，展示在线探测状态，支持排序与分组。
5. **落地页**：以终端风格展示品牌、核心能力与「进入控制台」入口；初始化日志使用硬编码示例数据（不请求后端接口），页面不出现「模拟/演示」字样。

### 1.2 非目标

- 不做多用户、团队协作、角色权限系统；身份认证完全交给 Cloudflare Access。
- 不做自动扣款/自动续费执行，`autoRenew` 仅作为标记。
- 不读取现有 Agent 会话文件、API Key 或服务器配置，不修改服务器上现有服务（Magpie、Komari agent、cloudflared、Docker 容器等）。
- 不对 Komari、Magpie 发起任何写操作，仅只读调用。
- 不引入独立账号密码登录体系。

### 1.3 用户与访问控制

- 唯一用户：站长本人。
- 线上通过 **Cloudflare Access** 保护（Cloudflare Tunnel 暴露本机服务），后端使用 `jose` 校验 Access JWT（`Cf-Access-Jwt-Assertion` 请求头或 `CF_Authorization` Cookie，校验签名、issuer、audience）。
- 未配置 `ACCESS_TEAM_DOMAIN` / `ACCESS_AUD` 时运行在本地开放模式（仅用于本机开发，不面向公网）。
- `GET /api/health` 免鉴权，用于健康检查；其余 `/api/*` 和页面在 Access 启用时一律要求有效 JWT，未通过返回 401。
- 默认整站（落地页 + 控制台 + API）都在 Access 保护范围内；如后续希望落地页公开展示，可在 Cloudflare Access 侧改为仅保护 `/app` 与 `/api`（路径策略），应用代码无需改动。

---

## 2. 数据源（已确认）

| 数据 | 来源 | 说明 |
|---|---|---|
| 服务器监控（可选） | Komari 公开 API（基地址由 `KOMARI_URL` 配置） | 无需鉴权；Cloudflare 拦截非浏览器 UA，后端请求需带浏览器风格 UA；`KOMARI_URL` 留空表示不接入，对应页面保持关闭 |
| AI 额度/余额/用量（可选） | Magpie 网关（基地址由 `MAGPIE_URL` 配置） | 只读访问，无需鉴权；`MAGPIE_URL` 留空表示不接入，对应页面保持关闭 |
| 资产、应用入口、设置、通知已读、排序 | 后端 SQLite | 原型中在 `localStorage`，正式版全部服务端持久化 |
| 热力图历史 | 后端 SQLite `daily_usage` | 定时从 Magpie `period=all` 同步并落库，长期累积 |

### 2.1 Komari 接口与字段约定

- `GET /api/version` → 版本信息。
- `GET /api/nodes` → 节点列表：`uuid`、`name`、`cpu_name`、`arch`、`cpu_cores`、`os`、`mem_total`、`disk_total` 等。当前 7 个节点（其中 `Instra-Oregon` 离线）。
- `GET /api/recent/{uuid}` → 最近若干条监控采样（约每 3 秒一条，数组按新→旧）；离线节点返回空数组。
- `GET /api/records/load?uuid={uuid}&hours=24` → 5 分钟粒度历史记录，用于聚合 24 小时趋势。

归一化规则（后端输出给前端）：

- **在线判定**：最新采样 `updated_at` 距今 < 180 秒；否则离线。
- **服务商 / 地区 / 国家码**：Komari 接口无该字段，由节点名推导并在后端集中维护映射（如 Oracle→Oracle Cloud / 美国·圣何塞 / us；Tencent→腾讯云 / 中国·广州 / cn；Aliyun→阿里云；Azure→Microsoft Azure / 印度尼西亚 / id；Baidu→百度云 / 中国·北京 / cn；Instra→Instra / 美国·俄勒冈 / us；US-SV→阿里云 / 美国·硅谷 / us；KR→阿里云 / 韩国 / kr）。
- **系统 / 架构**：`amd64` → `x86_64`，`arm64` → `ARM64`。
- **资源**：内存、磁盘按 GiB 保留 1 位小数（`memUsed/memTotal/diskUsed/diskTotal`）；CPU、内存百分比四舍五入到整数或 1 位小数；实时网速 `bytes/s` → `MB/s`（3 位小数）；累计流量 `bytes` → `GB`（2 位小数），前端展示时 ≥1024 GB 自动转 TB。
- **负载**：`[load1, load5, load15]`；运行时间 `uptimeSeconds`；`lastSeen` 为最后一次采样时间。
- **24 小时趋势**：`records` 按本地小时聚合（基准时区 Asia/Shanghai），输出 24 个点 `{ labels: 'HH:00', cpu: %, mem: % }`，`mem% = ram / node.mem_total`；无数据的时段用相邻有效值补齐；离线节点返回空数组。
- **离线节点**：指标字段为 `null`，`history` 为空，前端展示「离线」与「上次在线时间」。
- 缓存：节点列表 60s、单节点 recent 10s 左右、records 60s、version 300s、整台服务器结果 5s；请求超时 2–3s，失败时保留上次成功数据并给出内联错误与重试。

### 2.2 Magpie 接口与字段约定

- `GET /`：网关信息与可用 API 列表（用于「数据源状态」读取版本号，如 `0.1.6649`）。
- `GET /v1/magpie/quotas` → `{ data: providers[] }`：
  - `kind: 'plan'`：订阅额度，包含 `windows[]`（`name` / `used` / `remaining` / `resetsAt`）。
  - `kind: 'balance'`：余额，包含 `balance`（如 `"$12.34"`）与 `readAt`。
  - 示例：订阅制 provider（三个窗口：5 小时 / 7 天 / 月）与余额制 provider（余额如 `$12.34`）可同时存在。界面必须按通用 provider 渲染，**不写死**品牌、窗口数量或个数。
  - 窗口名称映射为中文：`5 hours` → `5 小时额度`，`7 days` → `每周额度`，`Month` → `每月额度`，未知窗口保留原名称；`resetsAt` 缺失时显示「未开始计时」；`resetsAt` 存在时显示前端倒计时（每秒更新）。
- `GET /v1/magpie/usage?period=today|7d|30d|all` → 直接返回 JSON（无 `data` 包装）：
  - 字段：`period`、`bucket`、`calls`、`errors`、`input`、`output`、`cache_read`、`cache_write`、`reasoning`、`cost`、`series[]`、`agents[]`、`models[]`。
  - `today`：24 个小时桶（label `'00'`–`'23'`）；`7d` / `30d`：按天；`all`：从 Magpie 首次记录起的按天历史。
  - 时间字段为 `+08:00` ISO 字符串；日期按 `time.slice(0, 10)` 归属。
  - **Token 总量** = `input + output + cache_read + cache_write`。
  - 归一化输出：`{ range, period, since, total, input, output, cacheRead, cacheWrite, reasoning, calls, errors, cost, series[{ label, time, value, input, output, cacheRead, cacheWrite, calls, errors, cost }], agents[], models[], compare }`；`agents/models` 按 value 降序并过滤零值。
  - `compare`（仅今日）：用 7 天序列中早于今天的活跃日计算日均与涨跌幅 `{ days, avg, deltaPct }`；没有历史活跃日时为 `null`，前端显示「暂无历史对比」。
- **热力图同步**：后端启动时、每 5 分钟、以及请求热力图时（节流 ≤ 60s）拉取 `period=all`，按天 upsert 到 `daily_usage`；接口返回最近 365 天 `{ days[{date,value}], activeDays, avgActive, peak, syncedAt }`。
- 缓存：quotas 5s、usage 8s、根信息 60s；失败时保留旧数据并显示重试。

### 2.3 应用服务健康探测

- 应用初始为空，不内置任何应用数据；由用户通过界面或 `POST /api/apps` 配置并写入 `apps` 表，之后可自由增删改与排序。

- 状态由后端探测：`GET`（不跟随重定向，超时 2.5s），HTTP 状态码 < 500 视为在线，否则离线；结果缓存 30s；`POST`/编辑保存后刷新状态。
- 不得将此时序探测写成修改外部服务的操作。

---

## 3. 功能需求

### 3.1 落地页（`/`，参考 `prototype/landing-b.html`）

**视觉与结构（保持原型风格）**

- 原生主题终端风：深色 `#101318` / 浅色 `#F5F6F8` 背景，蓝色强调 `#0065FF`；细网格背景 + 指针聚光（仅桌面精细指针设备）、蓝色光束、等宽字体终端窗口（带红黄绿圆点、状态指示与重播按钮）。
- 顶栏：品牌（LiangLab Dashboard 标志）、`Control Plane / Personal Console` 注记、GitHub 链接、主题切换按钮（深/浅）。
- Hero：overline `[ 01 ] Personal Infrastructure Console`；主标题两行「把个人资产 / 收进一个控制台。」；副文案；主按钮「进入控制台」→ `/app#/overview`；次按钮「查看个人主页」→ 由环境变量 `HOMEPAGE_URL` 配置（留空则隐藏按钮）。
- 终端区：标题栏、状态（初始化中 / 就绪）、重播按钮、初始化日志逐字动画、底部状态栏。
- 页脚：`© 2026 LiangLab`、产品栏、右侧 `Assets / Servers / AI / Services`。
- 响应式：≥1041 双列；≤1040 单列堆叠；≤700 紧凑间距与字号；`prefers-reduced-motion: reduce` 时跳过逐字动画直接展示最终状态，光束/扫描动画关闭。

**文案与终端内容（正式版要求）**

- 落地页是**纯静态入口页**：不调用业务接口，终端日志中的数字直接硬编码在前端（仅作为终端动画展示，不代表实时数据）；所有真实业务数据在点击「进入控制台」后由控制台请求后端展示。这样落地页不耦合后端，可独立缓存，也便于未来选择公开或被 Access 保护。
- 删除全部演示/模拟措辞：`Prototype · 本地模拟数据` → `Self-hosted · Personal Console`；`TTY-01 / Local Demo` → `TTY-01 / Personal Console`；终端 `aria-label` 去掉「内容为本地模拟」，改为「LiangLab 初始化终端动画」；`演示环境已就绪`、`本地模拟 · 未连接真实服务` 等全部移除。
- 终端初始化日志使用硬编码示例数据（沿用原型 `landing-b.html` 的数值即可），但不带「模拟/演示/本地」标注，例如：
  - `$ lianglab init --profile personal`
  - `初始化工作区` → `~/lianglab`
  - `载入资产清单` → `10 项 · 3 项 30 天内到期`
  - `轮询服务器节点` → `3 / 3 在线`
  - `同步 AI 用量` → `今日 18.42M tokens`
  - `挂载快捷服务` → `6 个入口`
  - `校验访问策略` → `Cloudflare Access`
  - `控制台已就绪` → `就绪`
  - `$ open dashboard --route overview`
  - `→ 控制台入口` → `/app#/overview`
- 命令 `lianglab init --profile personal` / `open dashboard --route overview` 保留；结果行指向 `/app#/overview`。
- 主题与仪表盘共享 `localStorage` 键 `lianglab.theme`（取值 `light` / `dark` / `system`）；顶部内联脚本在 CSS 前应用主题避免闪烁；落地页切换按钮在 light/dark 间切换并持久化，刷新后与仪表盘一致。
- 落地页本身不请求 API；如整站在 Access 保护内，未登录访问由 Cloudflare Access 在边缘拦截。

### 3.2 控制台全局框架（参考 `prototype/index.html`）

- **路由**：`/app` 为 SPA 入口，hash 路由：`#/overview`、`#/assets`、`#/servers`、`#/ai`、`#/apps`、`#/settings`；无 hash 时替换为 `#/overview`；未知路由回到 `#/overview`；未接入或已关闭的 `#/servers`、`#/ai` 直接访问时重定向到 `#/overview`；页面标题格式 `页面名 · LiangLab Dashboard`。
- **侧边栏**：品牌、导航项（总览 / 资产订阅 / 服务器 / AI 用量 / 应用服务 / 设置）+ 资产到期数量徽标；「服务器」「AI 用量」仅在已接入对应数据源且在设置中开启时显示；底部数据源连接状态（两者均已接入时显示「Komari · Magpie 正常 / 部分异常」，仅接入一个时显示「Komari 正常 / 连接异常」或「Magpie 正常 / 连接异常」，均未接入时显示「未接入数据源」）；桌面折叠按钮（状态存 `localStorage: lianglab.sidebarCollapsed`）；≤699 移动端抽屉 + 遮罩。
- **顶栏**：移动端菜单按钮、当前页标题、`自托管` 标签、主题菜单（浅色 / 深色 / 跟随系统）、通知按钮（未读红点/数量徽标 + 下拉列表 + 全部标为已读）、用户菜单（偏好设置、数据源配置→定位到设置页数据源区块）。
- **主题**：`html[data-theme]` + CSS 变量；三态偏好存 `lianglab.theme`；跟随系统时监听 `prefers-color-scheme` 变化；主题图标同步。
- **全局交互**：点击外部关闭下拉菜单；Escape 关闭弹窗或菜单；弹窗遮罩点击关闭；Toast 成功/信息/错误提示（约 3.2s）；倒计时每秒刷新；页面切换滚动到顶部；锚点平滑滚动。
- **数据刷新**：前端每 15 秒轮询已启用的实时接口（服务器监控开启时轮询服务器；AI 用量开启时轮询额度、用量与热力图），应用健康状态每 20–30 秒刷新；未接入或已关闭的数据源不发起任何请求；刷新失败保留旧数据，不打断当前操作；当弹窗打开、下拉菜单打开或焦点位于输入框/下拉框/文本域时**跳过由轮询触发的重渲染**；写操作成功后立即更新状态并重渲染；所有异步区块具备加载中、加载失败（带重试）、空数据三种状态。
- **响应式**：按原型断点（桌面 ≥1181 双列 Bento，768–1180 适配，≤699 移动单列/抽屉/隐藏部分装饰）；触屏/窄屏禁止拖拽排序。
- **拖拽排序（桌面鼠标）**：仅通过拖拽手柄 `[data-drag-handle]` 触发，限定在同类型列表内：概览资产列表（`.ov-asset-list`，纵向）、概览快捷服务（`.quick-grid`，网格）、概览服务器面板（`.servers-grid`，网格）、服务器页列表（纵向）、应用服务网格；拖拽中显示幽灵副本与自动滚动，取消恢复；落下后如顺序变化调用顺序接口并 Toast「XX 顺序已更新」；触屏（`pointerType !== 'mouse'` / `(hover: none)` / 宽度 ≤699）不启用。

### 3.3 总览（`#/overview`）

卡片顺序固定（未启用/未接入的区块隐藏）：

1. **KPI 卡片**（数量随功能开关变化）
   - 在线服务器（仅服务器监控开启时显示）：`在线数 / 总数`，全在线显示「全部在线 · 0 告警」，有离线显示「N 台离线」，加载中显示 `—` + 连接中，失败显示「Komari 连接失败」。
   - 15 天内到期（始终显示）：数量 + 项资产，脚注显示已过期数量与最近到期资产（如「最近 XX 3 天后」「今天到期」），无资产显示「暂无资产」。
   - 今日 Token 消耗（仅 AI 用量开启时显示）：`fmtTok(today.total)`，脚注「输入 X · 输出 Y」，加载/失败状态明确。
2. **资产与续费**（span-6）：按当前排序取前 6 项；每行图标、名称、分类/服务商/周期/自动续费、金额、状态标签（已过期/紧急/即将到期/正常 + 天数）、下次续费日期、续费链接、标记已续费、编辑、拖拽手柄；点击「新增」/空态按钮打开新增弹窗；底部「N 项需要关注 · M 项已过期」；自定义排序时显示「恢复按到期排序」。
3. **快捷服务**（span-6）：按 `order` 排序的应用卡片，展示图标、名称、描述、域名、在线/离线状态；点击新标签打开；支持拖拽排序；空态引导去应用服务页。
4. **服务器监控**（span-12，仅服务器监控开启时显示）：标题 + 在线数/总数 + 「Komari 监控 ↗」外链；服务器面板网格（数据来自 Komari），面板内容见 3.5。
5. **AI 使用额度**（span-6，仅 AI 用量开启时显示）：Magpie 返回的全部 provider（订阅窗口进度条/重置倒计时；余额卡片展示可用余额），脚注注明由 Magpie 实时读取与更新时间；无数据/失败/加载状态。
6. **Token 消耗**（span-6，仅 AI 用量开启时显示）：标题 + 范围切换（今日 / 7 天 / 30 天）；内容见 3.6 的用量摘要、柱状图、按 Agent/模型列表。

### 3.4 资产订阅（`#/assets`）

- **顶部统计**：全部资产 / 15 天内到期 / 已过期 / 自动续费。
- **工具栏**：搜索（名称、服务商、备注、分类）、分类筛选（全部 + 7 个分类）、状态筛选（全部 / 即将到期 / 已过期 / 正常）、排序（到期近→远 / 到期远→近 / 金额高→低 / 名称 A→Z，金额按汇率折算 CNY 比较：CNY 1、USD 7.2、EUR 7.8、JPY 0.047、HKD 0.92）、当前显示数量、新增资产按钮。
- **列表**：行内展示图标、名称、服务商+备注、分类、费用（币种符号 + 金额 + 币种 + 周期）、下次续费日期、提醒天数（每个所选天数显示为小标签，如 `7天` `3天`，未选择时显示「当天」）、状态标签、自动/手动标记、续费链接、标记已续费、编辑、删除；空态区分「没有匹配的资产」（带清除筛选）与「还没有资产」（带新增按钮）。
- **字段与校验**：
  - `name` 必填（≤120），`category` 默认「域名」，`icon` 默认按分类，`provider` 可选，`amount` ≥ 0 数字（0–1e9，空按 0，支持两位小数），`currency` ∈ CNY/USD/EUR/JPY/HKD，`cycle` ∈ monthly/quarterly/semiannual/yearly，`nextDate` 必填合法 `YYYY-MM-DD`，`autoRenew` 布尔（仅标记），`url` 可空或 `http(s)://` 开头（≤500），`remindDays` 为 0–365 整数数组（支持多选，服务端去重并按从大到小排序；新增默认取设置里的默认提前提醒天数，新增弹窗可选 1/3/7/15/30 快捷天数，也可用逗号分隔输入多个或留空表示仅在到期当天提醒；接口兼容旧版单个数字），`note` ≤500。
  - 新增弹窗切换分类且未手动改图标时，自动切换为该分类默认图标与色调；图标选择器 17 个内置图标。
- **状态规则**：`dl = 下次续费日 - 今天（本地零点按天）`；`dl < 0` 已过期（红）；`dl ≤ max(remindDays)`（无有效值按 0）且 `dl ≤ 3` 为紧急（橙），否则即将到期（橙）；其余正常（绿）。标签文案：`已过期 · N 天` / `紧急 · 今天` / `即将到期 · N 天` / `正常 · N 天`。
- **标记已续费**：按周期顺延 `nextDate`（月付 +1 月、季付 +3 月、半年 +6 月、年付 +12 月，月末日期夹取），Toast 告知顺延后的日期；API 返回旧日期供提示。
- **删除**：确认弹窗后删除并更新排序，Toast 提示。
- 所有增删改立即调用后端并落库；失败时保留弹窗并展示错误。
- 概览页的资产列表支持桌面拖拽排序，排序存后端；「恢复按到期排序」清空自定义排序。

### 3.5 服务器（`#/servers`）

- **工具栏**：`在线 / 总数 台在线 · N vCPU · X GB 内存 · Y GB 磁盘` 汇总；`Komari` 数据源标签；「打开 Komari 监控」外链。
- **节点详情卡片**（`serverDetailHTML`，全部 Komari 节点）：
  - 头部：节点名、在线/离线状态标签、旗帜 + 服务商 · 地区 · 系统 · 架构 · vCPU 数；右侧「Komari」来源标签、运行时间（离线时为「离线 · 上次在线 MM-DD HH:mm」）、拖拽手柄。
  - 指标：CPU 使用率、内存 `已用 / 总量 GB · 百分比`、磁盘 `已用 / 总量 GB · 百分比`（进度条按 ≥80% 橙、≥90% 红）。
  - 实时网络四宫格：实时上传/下载（MB/s 或 KB/s，离线 `—`）、累计入站/出站流量（GB/TB）。
  - 统计：系统负载（1/5/15 分钟，两位小数）、运行时间。
  - 24 小时资源趋势图（CPU 蓝 + 内存绿平滑折线，面积淡填充）：数据来自 Komari 5 分钟记录按本地小时聚合；悬停显示十字光标、双系列圆点与 `HH:00 · CPU x% · 内存 y%` Tooltip；显示均值/峰值与图例；离线或无历史时显示空态提示。
- **排序**：桌面端拖拽手柄纵向排序，存后端；移动端禁用拖拽。
- **在线状态与离线节点**：在线/离线实时由后端判定；离线节点显示 `—` 指标、上次在线时间与空趋势图，不隐藏（保留监控对象历史记录）。

### 3.6 AI 用量（`#/ai`）

1. **额度/余额卡片**（来自 Magpie `/v1/magpie/quotas`，每个 provider 一张 span-6 卡，按接口顺序，数量不限）：
   - 卡片头：色调图标块、provider 名称、类型标签（订阅 / 余额）、`Magpie` 来源标签。
   - `plan`：副标题「N 个额度窗口」及名称列表；每个窗口：标签、`used% 已用`（≥80% 橙、≥90% 红）、进度条、`剩余 x%`、`重置 倒计时`（无 `resetsAt` 显示「未开始计时」）。
   - `balance`：大号余额数值 +「可用余额」、副说明（按量计费）与读取时间。
   - 底部脚注说明倒计时与数据来源（Magpie 实时读取）。
2. **Token 消耗热力图**（span-12）：
   - 近一年 52 周网格（周一为每列首日，共 7 行），每格 1 天、`border-radius: 2px`（与原型一致）；支持 `l0` 空数据底色（深色约 `#1B212B`、浅色 `#EEF1F5`）与 `l1–l5` 蓝色梯度；今日带描边；空格保持透明；
   - 周列按月显示月份标签（避免首列与近邻重复、最小间距 4 列）；≤700 宽时切换为最近 20 周紧凑视图；
   - 悬停/聚焦 Tooltip：`YYYY-MM-DD · fmtTok(value)`，今日追加「· 今日」；
   - 卡片副标题：`近一年 · 活跃 N 天 · 日均 X · 峰值 Y`（无活跃日显示「近一年 · 暂无消耗记录」）；底部说明 + 5 级图例 + 同步时间；
   - 分级算法：0 值 `l0`；活跃值按分位数 `[0.18, 0.38, 0.58, 0.78]` 映射 1–5 级；所有活跃值相等时统一 3 级；
   - 加载/失败（重试）/空态。
3. **Token 消耗历史**（span-12）：
   - 标题 + 范围分段按钮（今日 / 7 天 / 30 天）；切换时保留当前数据或展示加载态，并调用 `/api/ai/usage?period=`。
   - 摘要：总消耗（今日总消耗 / 近 7 天消耗 / 近 30 天消耗）+ 对比文案（今日：`较前 N 日均值 +x%` 或无历史对比；7/30 天：`日均 X`）+ 四宫格拆分（输入 Token / 输出 Token / 缓存读取 / 缓存写入，均 `fmtTok`）。
   - 柱状图：数值使用真实 Token 数（内部计算但轴标签用 `fmtAxis` 智能 B/M/K）；今日 24 个小时柱、7 天 7 个日柱、30 天 30 个日柱（横轴 30 天每 5 天显示一个标签）；柱高按 nice max（1/1.5/2/2.5/3/4/5/6/8/10 × 10^n）缩放，0 值不显示柱体；柱子 hover/聚焦 Tooltip（今日 `HH:00–HH:00 · 格式值 · N 次调用`；按日 `YYYY-MM-DD · 格式值 · N 次调用`）。
   - 总消耗为 0 时显示「暂无 Token 消耗记录」。
4. **Agent 使用量 / 模型使用量**（各 span-6）：
   - 展示当前范围的 Agent / 模型列表（名称、值 `fmtTok`、占比百分比、细进度条），按值降序；空数据显示「暂无数据」；标题右侧显示范围文案（今日 / 近 7 天 / 近 30 天）。
5. 所有区块独立加载/错误/重试；轮询自动刷新。

### 3.7 应用服务（`#/apps`）

- **工具栏**：搜索（名称、描述、分组、域名）、分组筛选（全部分组 + 现有分组去重）、显示数量 `显示 x / y 个服务`、新增应用按钮。
- **网格**：每张卡片上部为可点击打开应用的区域（图标色调块、名称、分组、外链箭头、描述、域名、在线/离线状态点），下部管理条展示排序数字、拖拽手柄、上移/下移按钮（首/尾禁用）、编辑、删除；支持桌面拖拽排序。
- **新增/编辑弹窗**：名称必填（≤80）、服务地址必填且 `http(s)://` 开头（≤500）、描述可选（≤200）、分组（datalist 推荐 AI/存储/网络/监控/工具/其他）、排序数字（≥1）、图标选择器（复用 17 个图标）、色调选择 7 色（blue/violet/teal/orange/green/pink/gray）；删除按钮在编辑态显示，二次确认；保存/删除/移动/排序均调用后端并刷新在线状态。
- **数据来源**：应用列表初始为空，全部由用户通过新增/编辑接口维护。
- **状态**：后端探测结果，30 秒缓存；显示「在线 / 离线」。

### 3.8 设置（`#/settings`）

1. **外观主题**（span-12）：三张主题选项卡（深色 / 浅色 / 跟随系统），带缩略图、当前选中勾选；选择立即生效并存本地，Toast 提示可省略或保留。
2. **通知提醒**（span-6）：
   - 到期提醒（`notifyEnabled`）：控制资产到期站内提醒与邮件提醒；不包含 AI 额度预警与浏览器通知（相关设置项与通知生成已移除）；
   - 邮件提醒状态：只读展示 SMTP 是否已配置（来自环境变量）与每天发送时间 `HH:00`；已配置时显示「已配置」标签与「发送测试」按钮（调用 `POST /api/email/test`，仅发送测试邮件），说明文案写明「仅发送资产订阅到期提醒」；未配置时提示在环境变量中配置 `SMTP_HOST`、`MAIL_TO` 等；
   - 新增资产默认提前提醒天数：1 / 3 / 7 / 15 / 30 天 chips，支持多选（数组，默认 `[7]`）；
   - 所有开关调用 `PUT /api/settings` 服务端持久化，失败回滚并 Toast 错误；到期提醒关闭时不生成站内资产提醒，也不发送资产邮件提醒。
3. **数据源与访问**（span-6，`id="settingsSources"`）：
   - 只读展示（不再是有「保存配置」的表单）：Komari 与 Magpie 状态（来自后端配置/环境变量）；已接入时展示地址、连接状态（已连接/异常 + 版本 + 详情如「7 个节点」「7 个模型」+ 检查时间）；未配置对应环境变量时显示「未接入」标签与说明，不发起数据源请求；身份认证模式（Cloudflare Access 已启用 / 本地开放模式）；说明文字为真实架构，不出现「后续对接」「模拟数据」「仅保存配置」。
   - 若连接异常展示错误信息，可提供「重新检查」按钮（调用 `/api/sources/status`）。
4. **页面功能**（span-12）：
   - 服务器监控（`serverMonitorEnabled`）与 AI 用量（`aiUsageEnabled`）两个开关，调用 `PUT /api/settings` 服务端持久化，失败回滚并 Toast 错误；
   - 未配置 `KOMARI_URL` / `MAGPIE_URL` 时对应开关强制显示关闭且禁用不可操作，并展示「未接入」标签与说明；
   - 关闭服务器监控：隐藏侧边栏「服务器」入口、总览服务器 KPI 与服务器监控区块，页面路由重定向到总览，前端不请求 `/api/servers`，后端 `/api/servers` 返回 503「服务器监控已关闭」，不生成服务器离线提醒；开启后恢复请求与告警；
   - 关闭 AI 用量：隐藏侧边栏「AI 用量」入口、总览今日 Token KPI、AI 额度与 Token 消耗区块，页面路由重定向到总览，前端不请求 `/api/ai/*`，后端 `/api/ai/*` 返回 503「AI 用量已关闭」，后端跳过每日用量同步（不请求 Magpie 用量）；开启后恢复请求与同步。

### 3.9 通知中心

- 生成规则（仅当对应开关开启）：
  - 资产：`dl < 0` → 红色「{name} 已过期 {n} 天」，ID `asset:{id}:{nextDate}:expired`；`dl ≤ max(remindDays)`（且未过期）→ 橙色「{name} 将在 {n} 天后到期」，ID `asset:{id}:{nextDate}:{threshold}`，其中 `threshold` 为当前已进入的最紧提醒天数（所选提醒天数中不小于 `dl` 的最小值；未选择时按 0），进入更紧一档提醒或续费日期变化后自然重新变为未读。
  - 服务器（仅服务器监控已接入且开关开启时）：离线节点 → 红色「{name} 离线」，ID `server:{id}:offline`；监控关闭时不生成也不显示服务器离线告警。
  - 不生成 AI 额度/余额预警，不提供浏览器通知；通知中心仅包含资产到期与服务器离线提醒。
- 顶栏铃铛显示未读数（>99 显示 99+）；下拉列表展示全部当前告警，已读项弱化样式；点击某条：标为已读、持久化、关闭菜单并跳转对应页面（资产→`#/assets`、服务器→`#/servers`）；「全部标为已读」批量持久化。到期提醒关闭时显示「到期提醒已在设置中关闭」，无告警时显示「暂无通知」。
- 已读状态服务端持久化；保存时仅保留当前仍存在的告警 ID，避免无限增长。
- 通知列表在数据刷新/操作后同步更新。
- **邮件提醒（可选，仅资产订阅）**：
  - 通过环境变量配置 SMTP（`SMTP_HOST` 留空则不启用）；支持 SSL（465）与 STARTTLS（如 587）、可选账号密码认证、多个收件人（`MAIL_TO`）。
  - 后端全天每 10 分钟检查一次；每天在 `EMAIL_SEND_HOUR`（默认 9，Asia/Shanghai）后的首次检查作为当天发送点：有待发提醒则合并发送一封，无待发则记录当天已检查；当天发送点完成后不再发送，之后再出现的新提醒顺延到次日发送点；发送失败不记录完成，下一轮（10 分钟后）重试；开启「到期提醒」且 SMTP 已配置时生效。
  - 生成规则与站内资产告警一致：仅资产进入提醒阶段（按当前最紧提醒天数）或已过期；多个新阶段聚合为一封邮件，同一资产同一阶段只发送一次（阶段 ID 持久化在 `kv` 的 `email_sent`，发送失败不标记以便下次重试；阶段失效后清理）。
  - 邮件正文仅包含资产名称、分类、服务商、下次续费日、金额/周期与到期状态；**不包含**备注、账号、续费链接或服务器/额度信息。
  - 日志与接口错误仅输出脱敏后的中文提示与错误码，不输出 SMTP 密码、邮箱地址或服务器细节。

---

## 4. 接口设计

所有接口返回 JSON，错误统一 `{ "error": { "message": "中文可读错误" } }`；`GET` 成功返回 200，创建返回 201；写接口校验失败 400，不存在 404，外部数据源失败 502/降级为空或缓存；数据源未接入或页面功能已关闭时，对应 `/api/servers`、`/api/ai/*` 返回 503 与中文原因（`服务器监控未接入/已关闭`、`AI 用量未接入/已关闭`）。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查（免鉴权）：`{ ok, name, version, time }` |
| GET | `/api/bootstrap` | 控制台初始化：资产、排序、应用、设置、已读通知、数据源地址/状态、认证模式、邮件配置状态 `email: { configured, sendHour }` |
| POST | `/api/email/test` | 发送资产订阅邮件测试（仅当配置 SMTP 时可用）→ `{ ok: true }`；未配置 400，发送失败 502（脱敏提示） |
| POST | `/api/assets` | 新增资产（校验后返回 `{ asset }`，201） |
| PUT | `/api/assets/:id` | 更新资产（`{ asset }`） |
| DELETE | `/api/assets/:id` | 删除资产（`{ ok, assetOrder }`） |
| POST | `/api/assets/:id/renew` | 标记续费并顺延日期（`{ asset, previousDate }`） |
| GET | `/api/apps` | 应用列表（含实时状态）`{ apps }` |
| POST | `/api/apps` | 新增应用（201 `{ apps }`） |
| PUT | `/api/apps/:id` | 更新应用（`{ apps }`） |
| DELETE | `/api/apps/:id` | 删除应用（`{ apps }`） |
| POST | `/api/apps/:id/move` | 上移/下移 `{ dir: -1 \| 1 }`（`{ apps }`） |
| PUT | `/api/orders/assets` | 保存资产排序 `{ ids }` → `{ type, order }` |
| PUT | `/api/orders/servers` | 保存服务器排序 `{ ids }` → `{ type, order }` |
| PUT | `/api/orders/apps` | 保存应用排序（按可见槽位合并）`{ ids }` → `{ type, apps }` |
| DELETE | `/api/orders/assets` | 重置资产排序 → `{ type, order: [] }` |
| DELETE | `/api/orders/servers` | 重置服务器排序 → `{ type, order: [] }` |
| PUT | `/api/settings` | 更新设置（部分字段：`defaultRemindDays` / `notifyEnabled` / `serverMonitorEnabled` / `aiUsageEnabled`；旧字段 `quotaAlert` / `browserNotify` 已移除并拒绝）→ `{ settings }` |
| PUT | `/api/read-notifs` | 保存已读通知 ID 列表 `{ ids }` → `{ readNotifs }` |
| GET | `/api/servers` | Komari 归一化结果：`{ servers[], fetchedAt, order }`；未配置 `KOMARI_URL` 返回 503「服务器监控未接入」，开关关闭返回 503「服务器监控已关闭」 |
| GET | `/api/ai/quotas` | Magpie 归一化额度：`{ providers[], fetchedAt }`；未配置 `MAGPIE_URL` 返回 503「AI 用量未接入」，开关关闭返回 503「AI 用量已关闭」 |
| GET | `/api/ai/usage?period=today\|7d\|30d` | Magpie 归一化用量：`{ usage }`；未接入/已关闭同 `/api/ai/quotas` 返回 503 |
| GET | `/api/ai/heatmap` | 热力图数据：`{ heatmap: { days[], activeDays, avgActive, peak, syncedAt } }`；未接入/已关闭同 `/api/ai/quotas` 返回 503 |
| GET | `/api/sources/status` | 数据源状态：`{ komari: SourceStatus, magpie: SourceStatus }`；`SourceStatus.configured` 表示是否配置了对应数据源地址 |

约束：

- 请求体大小限制与严格字段校验（zod）；未知字段拒绝或无副作用；ID 由服务端生成（`a-` / `app-` + 随机串），客户端不可伪造。
- 静态资源托管：`web/dist`；`/assets/*` 长缓存 + immutable，HTML 不缓存；`/` → 落地页 `index.html`，`/app`（及 `/app/`）→ 控制台 `app.html`；无扩展名未知路径 SPA 回退到 `app.html`（或按约定），带非法路径/目录穿越返回 400/404；构建产物缺失时返回 503 提示。
- 安全响应头：`X-Content-Type-Options: nosniff`、`Referrer-Policy`、`X-Frame-Options` 等。

---

## 5. 技术栈

| 层 | 选型 | 说明 |
|---|---|---|
| 运行时 | Node.js 24（当前 v24.24.0） | 原生 ESM，内置 `node:sqlite`，无需原生编译依赖 |
| 语言 | TypeScript 5.9（严格模式） | 前端与后端统一 TS |
| 后端框架 | Hono 4 + `@hono/node-server` | 轻量路由与中间件，TS 友好，后续可迁 Workers |
| 数据库 | SQLite（`node:sqlite` 的 `DatabaseSync`） | 单文件 `server/data/dashboard.db`；WAL 模式；无外部数据库服务 |
| 校验 | zod 3 | 请求体校验与错误信息 |
| 鉴权 | jose 6 | Cloudflare Access JWT 校验（远程 JWKS + issuer + audience） |
| 开发/运行 | tsx（dev）、tsc（build） | `tsx watch` 本地热重载；构建到 `server/dist` |
| 前端 | Vite 7 + 原生 TypeScript SPA | 沿用原型渲染架构（状态 + 模板函数 + 事件委托），不引入 React/Vue；静态产物 `web/dist` |
| 样式 | 原生 CSS + CSS 变量设计令牌 | 无 CSS 框架；控制台与落地页分文件，共用颜色/字体令牌 |
| 测试 | `node:test`（经 tsx 运行）+ 手动/浏览器验收 | 核心归一化与数据层单测，接口冒烟；邮件发送测试使用注入的假发送器，不访问真实 SMTP |
| 部署 | systemd 用户服务 + Cloudflare Tunnel + Cloudflare Access | 监听 `127.0.0.1:8787`；单服务同时托管静态页面与 API |
| 包管理 | npm workspaces（`server`、`web`） | 根目录统一脚本：`dev`、`build`、`start`、`typecheck`、`test` |

### 5.1 数据库表结构

- `assets(id TEXT PK, name, category, icon, provider, amount REAL, currency, cycle, next_date, auto_renew INTEGER, url, remind_days TEXT, note, created_at, updated_at)`：`remind_days` 存 JSON 数组（如 `[7,3]`，默认 `[7]`），旧版数字值读取时自动兼容为单元素数组。
- `apps(id TEXT PK, name, url, description, icon, tone, group_name, sort_order INTEGER, created_at, updated_at)`
- `kv(key TEXT PK, value TEXT)`：存 `settings`、`read_notifs`、`email_sent`、`asset_order`、`server_order` 等 JSON。
- `daily_usage(date TEXT PK, input INTEGER, output INTEGER, cache_read INTEGER, cache_write INTEGER, reasoning INTEGER, calls INTEGER, errors INTEGER, cost REAL, updated_at TEXT)`。

数据库文件默认 `<repo>/server/data/dashboard.db`，可用 `DASHBOARD_DB` 覆盖；已在 `.gitignore` 中排除；启动时仅自动建表，不写入内置应用数据。

### 5.2 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `PORT` | `8787` | 监听端口 |
| `HOST` | `127.0.0.1` | 监听地址（线上仅本机，由 tunnel 反代） |
| `DASHBOARD_DB` | `<repo>/server/data/dashboard.db` | SQLite 文件路径 |
| `WEB_DIST` | `<repo>/web/dist` | 前端构建产物目录 |
| `HOMEPAGE_URL` | 空 | 落地页「查看个人主页」按钮链接（仅支持 http/https）；留空则隐藏该按钮 |
| `KOMARI_URL` | 空 | Komari 基地址（只读 GET）；留空表示不接入，服务器监控页面、总览区块与开关保持关闭，`/api/servers` 返回 503「服务器监控未接入」 |
| `MAGPIE_URL` | 空 | Magpie 网关基地址（只读 GET）；留空表示不接入，AI 用量页面、总览区块与开关保持关闭，`/api/ai/*` 返回 503「AI 用量未接入」，后端不启动用量定时同步 |
| `ACCESS_TEAM_DOMAIN` | 空 | Cloudflare Zero Trust 团队域名（如 `xxx.cloudflareaccess.com`）；与下一项同时设置才启用 JWT 校验 |
| `ACCESS_AUD` | 空 | Cloudflare Access 应用的 Audience (AUD) 标签 |
| `SMTP_HOST` | 空 | SMTP 服务器地址；留空关闭邮件提醒 |
| `SMTP_PORT` | `465` | SMTP 端口（1–65535） |
| `SMTP_SECURE` | 按端口 | `true` 使用 SSL，`false` 使用 STARTTLS；留空时 465 端口默认 `true`，其余默认 `false` |
| `SMTP_USER` | 空 | SMTP 用户名；与 `SMTP_PASS` 必须同时设置或同时留空 |
| `SMTP_PASS` | 空 | SMTP 授权码/密码，仅保存在本机环境文件，不提交、不输出日志 |
| `MAIL_FROM` | `SMTP_USER` | 发件人地址（支持 `Name <addr>` 形式） |
| `MAIL_TO` | 空 | 收件人地址，多个用逗号/分号分隔；启用 SMTP 时必填 |
| `EMAIL_SEND_HOUR` | `9` | 每天发送资产邮件提醒的时间点（0–23，Asia/Shanghai；到达后首次检查发送） |

**环境文件约定**

- 仓库根目录提供并**提交** `.env.example`：列出全部变量、默认值与注释（含 Access 变量的占位说明），不含任何真实密钥或域名外的敏感值。
- `.env` 为本地/部署实际配置，**不提交**（`.gitignore` 已包含 `.env`、`.env.local`、`.env.*.local`）；`.env.example` 本身不被忽略。
- 加载方式：
  - 本地开发：服务端启动时读取仓库根 `.env`（Node 24 原生 `process.loadEnvFile` 或 `--env-file`，缺失文件时忽略，环境变量优先级高于 `.env`）；
  - 线上部署：systemd 服务通过 `EnvironmentFile=%h/.config/lianglab-dashboard/env` 加载（权限 `600`），或等价的环境配置；建议该文件同样从 `.env.example` 复制后填写。
- `.env` / `EnvironmentFile` 中线上至少确认：`HOST=127.0.0.1`、`PORT=8787`、`TZ=Asia/Shanghai`；启用 Access 时填写 `ACCESS_TEAM_DOMAIN` 与 `ACCESS_AUD`。
- 代码中不硬编码密钥、团队域名或 AUD；配置集中在 `config.ts` 的 `loadConfig(env)` 读取并校验（缺少 Access 成对配置时视为本地开放模式，只设置其中一项时启动报错提示）。

---

## 6. 项目目录结构

```text
lianglab-dashboard/
├── README.md                     # 项目说明、开发与部署指南
├── docs/
│   └── requirements.md           # 本文档
├── package.json                  # npm workspaces 根配置与统一脚本
├── package-lock.json
├── .env.example                  # 环境变量模板（提交；仅占位值，不含真实信息）
├── .gitignore                    # node_modules/ dist/ server/data/ .env 等
├── .github/
│   └── workflows/
│       ├── ci.yml                # CI：类型检查、测试、构建（不依赖任何密钥）
│       └── deploy.yml            # CD：预留，后续部署时启用（见第 10 节）
├── prototype/                    # 设计原型（只读参考，不参与构建）
│   ├── index.html                # 控制台原型
│   └── landing-b.html            # 落地页原型（方案 B）
├── server/                       # 后端（Node + Hono + SQLite）
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── index.ts              # 启动入口：读取配置、启动 HTTP、定时同步、优雅退出
│   │   ├── app.ts                # Hono 应用：中间件、路由、静态托管、错误处理
│   │   ├── config.ts             # 环境变量与默认配置
│   │   ├── auth.ts               # Cloudflare Access JWT 校验与 token 提取
│   │   ├── db.ts                 # SQLite 建表、Store 方法与默认数据
│   │   ├── dates.ts              # 本地日期与周期顺延工具
│   │   ├── cache.ts              # 异步 TTL 缓存（合并并发请求）
│   │   ├── schemas.ts            # zod 请求体校验
│   │   ├── komari.ts             # Komari 客户端、节点归一化、24h 聚合、服务与缓存
│   │   ├── magpie.ts             # Magpie 客户端、额度/用量归一化、每日用量同步、热力图
│   │   ├── email.ts              # 资产订阅邮件提醒：阶段收集、邮件模板、SMTP 发送、去重状态
│   │   └── probes.ts             # 应用入口健康探测
│   ├── test/                     # 单元测试（文件名与 src 模块一一对应，email.test.ts 覆盖阶段与去重）
│   └── data/                     # 运行时 SQLite（忽略提交）
├── web/                          # 前端（Vite + TypeScript，多页入口）
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts            # 多入口（index/app）、/api 代理、构建到 dist
│   ├── index.html                # 落地页入口（/）
│   ├── app.html                  # 控制台入口（/app）
│   ├── public/                   # favicon 等静态资源
│   └── src/
│       ├── shared/
│       │   ├── theme.ts          # 主题读写/应用（light/dark/system）
│       │   └── format.ts         # fmtTok、fmtMoney、日期、转义等通用工具
│       ├── landing/
│       │   ├── main.ts           # 落地页交互：主题切换、终端动画（静态文案，不请求 API）
│       │   └── landing.css       # 落地页样式（来自 landing-b）
│       └── dashboard/
│           ├── main.ts           # 入口：初始化、路由、轮询、全局事件
│           ├── types.ts          # 与后端对应的数据结构
│           ├── api.ts            # fetch 封装与错误处理
│           ├── state.ts          # 前端状态与本地偏好（主题/侧边栏）
│           ├── data.ts           # 数据加载、轮询刷新、页面数据编排
│           ├── ui.ts             # Toast、弹窗、确认框、菜单、主题、导航
│           ├── orders.ts         # 排序提交与恢复
│           ├── alerts.ts         # 告警计算、通知徽标/列表、已读持久化
│           ├── charts.ts         # 折线、柱状、迷你趋势、热力图
│           ├── lib.ts            # 图标、日期、状态、格式化、旗帜等
│           ├── drag.ts           # 桌面端拖拽排序
│           ├── styles.css        # 控制台样式（来自 index.html）
│           └── views/
│               ├── overview.ts   # 总览
│               ├── assets.ts     # 资产订阅与资产弹窗
│               ├── servers.ts    # 服务器
│               ├── ai.ts         # AI 用量
│               ├── apps.ts       # 应用服务与应用弹窗
│               ├── settings.ts   # 设置
│               ├── quota.ts      # 额度/余额卡片
│               └── partials.ts   # 加载/错误/空态小组件
├── deploy/
│   ├── lianglab-dashboard.service  # systemd 用户服务示例
│   ├── backup.sh                   # SQLite 备份脚本（可选）
│   └── cloudflare-access.md        # Tunnel + Access 配置说明（或并入 README）
└── scripts/                        # 可选辅助脚本（检查、冒烟）
```

> 目录划分允许在实现时按需微调，但应保持「后端按职责拆分模块、前端按页面拆分视图、样式与共享工具分离」的原则；不得将运行时数据库、密钥或构建产物提交入库。

---

## 7. 界面与文案规范

### 7.1 设计令牌（控制台）

- 深色：`--bg #101318`、`--sidebar-bg #0D1015`、`--card #151820`、`--card-2 #191D26`、`--border #292D35`、`--border-strong #3A404B`、`--text #F0F2F5`、`--text-2 #9098A5`、`--text-3 #737C8A`、`--accent #0065FF`、`--accent-hover #1A75FF`、`--accent-text #5C9BFF`、`--green #34C46A`、`--orange #F0A030`、`--red #F05656`、`--track #242933`、`--chart-1 #5C9BFF`、`--chart-2 #34C46A`、热力 `--heat-1..5`（`#16325E / #13428F / #1052C6 / #1668F5 / #5C9BFF`）、空数据格 `--heat-0 #1B212B`。
- 浅色：`--bg #F5F6F8`、`--sidebar-bg #FFFFFF`、`--card #FFFFFF`、`--card-2 #F8F9FB`、`--border #E0E3E8`、`--text #171A21`、`--text-2 #667085`、`--accent #0065FF`、`--accent-text #0058E0`、`--green #16A34A`、`--orange #D97706`、`--red #DC2626`、`--track #E8EBF0`、`--chart-1 #0065FF`、`--chart-2 #16A34A`、热力 `--heat-1..5`（`#E1ECFF / #BED7FF / #84B3FF / #3D85FF / #0065FF`）、`--heat-0 #ECEEF2`。
- 字体：`Inter` + 中文系统字体回退（PingFang SC / Microsoft YaHei / Noto Sans SC），等宽用于数字/终端/代码（`ui-monospace, SFMono-Regular, Menlo, Consolas...`）；数字使用 `tabular-nums`。
- 形状与层次：控制台整体扁平（圆角以原型为准，热力图单元格 2px 圆角），**不使用**大面积渐变、毛玻璃、发光和夸张阴影；图标统一 Lucide 风格线性图标，描边 1.75、圆角端点，通过 SVG `<symbol>` + `<use>` 引用，保持全套统一。
- 状态语义：绿色正常/在线，橙色预警/即将到期，红色过期/离线/危险，蓝色强调与进度。
- 落地页：延续 landing-b 的原生终端视觉语言（网格 + 聚光、光束、等宽终端、方形描边图标风格），但颜色与主题变量和控制台保持一致；动画在 `prefers-reduced-motion` 下关闭。

### 7.2 文案规范

- 界面语言中文，产品名/技术名保留英文（LiangLab Dashboard、Komari、Magpie、Token、Agent、CPU、vCPU、GitHub 等）。
- 日期格式 `YYYY-MM-DD`；时间显示本地时区（部署环境 `TZ=Asia/Shanghai`）；倒计时为中文「X 天 Y 小时 / X 小时 MM 分 / M 分 SS 秒 / S 秒 / 即将重置」。
- Token 数值统一 `fmtTok`：≥1e12 → T、≥1e9 → B、≥1e6 → M（两位小数）、≥1e3 → K（一位小数），否则整数；坐标轴用 `fmtAxis` 去尾零；内存/磁盘 GiB、网速 MB/s（<0.01 MB/s 显示 KB/s）、流量 GB/TB。
- **禁止出现在正式界面中的文案**（来自原型的占位内容）：
  - 「模拟数据」「演示数据」「模拟状态」「原型」「关于原型」「后续对接」「后续通过 Magpie API 提供」「后续由…提供」「仅保存配置」「本地模拟」「未连接真实服务」「本地演示」「演示环境」「Local Demo」「Prototype」「（模拟）」等。
  - 相应替换为真实来源标签（Komari / Magpie / 本地存储 / 在线探测）、真实版本与连接状态、或中性的加载/空/错误文案。
- 原型中「其他服务」模块（Claude / DeepSeek / OpenRouter 占位）**不实现**；Magpie 返回什么 provider 就展示什么。

---

## 8. 开发规范

### 8.1 通用

- 全部源码为 TypeScript，ESM；`strict: true`、`noUncheckedIndexedAccess: true`；避免 `any`（确需时局部使用并注释）。
- 2 空格缩进、单引号、分号；文件命名：模块/视图文件用小写单词或短横线（`overview.ts`、`quota.ts`），类型 PascalCase，函数/变量 camelCase，常量 UPPER_SNAKE_CASE。
- DOM id、class、`data-*` 使用小写短横线；交互元素统一通过 `data-action` + 事件委托处理，弹窗内选择器加前缀避免冲突。
- 注释写「为什么」，不写无信息量的复述；公共函数写明输入输出与边界。
- 不提交 `node_modules/`、`dist/`、`server/data/`、`.env*`、日志或测试数据库。
- 提交信息使用 Conventional Commits：`feat:`、`fix:`、`docs:`、`refactor:`、`chore:` 等，一次提交聚焦一件事。

### 8.2 后端

- 路由层只做参数解析/校验（zod）与响应组装，业务聚合放在 `komari.ts` / `magpie.ts` / `probes.ts` 等服务模块，持久化封装在 `Store`（`db.ts`）。
- 所有 SQL 使用参数绑定，不拼接用户输入；写操作使用事务或单语句原子更新；JSON 字段解析需容错。
- 外部请求必须设置超时（2–3s）、浏览器风格 UA（Komari）并仅使用 `GET`；缓存使用 `AsyncCache` 合并并发并删除失败项；失败时保留旧值、返回可读中文错误。
- 统一错误响应 `{ error: { message } }`，不泄露堆栈或内部路径；对 `/api/*` 未知路由返回 JSON 404。
- 时间：外部 ISO 时间按 `+08:00` 归属日期；数据库存 ISO 字符串/本地日期；进程 `TZ=Asia/Shanghai`。
- 后端不得依赖原型或通过原型文件提供服务；静态资源只从 `WEB_DIST` 读取，并防目录穿越。

### 8.3 前端

- **唯一数据源是后端 API**：业务数据不写 `localStorage`；`localStorage` 只保存主题偏好和侧边栏折叠状态。
- 状态集中在 `state.ts`；数据加载/轮询集中在 `data.ts`，视图函数只读取状态并返回 HTML 字符串，不直接 `fetch`。
- 所有插入 HTML 的动态字符串必须经 `esc()`；属性值（含 `data-tip`、tooltip payload）同样转义。
- 视图渲染统一通过 `renderView()`：设置标题、导航高亮、页面内容、事件绑定、徽标、通知列表、倒计时、关闭菜单。轮询完成后的渲染在弹窗打开、菜单打开或输入控件聚焦时跳过（软刷新）；用户主动操作后立即硬刷新。
- 每个异步区块都要实现加载中、失败（带重试按钮）、空数据状态；写操作期间禁用提交按钮防重复提交，失败时保留弹窗并显示错误。
- 排序逻辑：拖拽结束先本地乐观更新再调用后端；失败时回滚并提示。
- 可访问性：可交互控件使用 `<button>`/`<a>` 并提供 `aria-label`/`title`；弹窗 `role="dialog" aria-modal="true"`；开关 `role="switch" aria-checked`；图表提供 `aria-label`；保留键盘焦点样式与 Escape 行为；尊重 `prefers-reduced-motion`。
- 页面不得出现硬编码的真实业务数值（如服务器数量、节点名、额度百分比、用量数字）；全部来自接口；节点服务商/地区映射除外（服务器配置性质，放后端）。

### 8.4 测试与验收

- 提交前至少通过：`npm run typecheck`、`npm run build`、`npm test`（后端核心单测）。
- 后端单元测试覆盖：日期解析/周期顺延（月末夹取）、资产状态判定与提醒阶段、Komari 归一化（在线判定、离线节点、24h 聚合与补齐、单位换算）、Magpie 窗口名映射、用量归一化（total 计算、compare、排序过滤）、Access 与邮件配置开关、邮件阶段聚合/去重/重试/脱敏、zod 校验边界。
- 手动/浏览器验收清单：
  1. 落地页 `/`：样式与 `landing-b.html` 一致（含深/浅色、移动端、reduced-motion），终端日志使用硬编码示例数据且无任何「模拟/演示/原型/本地」文案；「进入控制台」跳转 `/app#/overview`；不请求后端接口。
  2. 控制台各可用页面在 1440 / 1024 / 768 / 390 宽度、深色与浅色主题下无布局溢出或错位；无浏览器控制台报错；未接入或关闭的页面不出现在导航中，直接访问该 hash 会回到总览。
  3. 已接入数据源的真实数据正确：Komari 节点在线状态/指标/24h 曲线（含离线节点），Magpie 额度/余额/倒计时、今日/7天/30天用量、Agent/模型、热力图。
  4. 资产新增/编辑/续费/删除/筛选/排序/恢复默认（含提醒天数多选与持久化）；应用初始为空，新增/编辑/删除/移动/拖拽/排序正常；设置页仅保留到期提醒开关、邮件状态、默认提醒天数多选与「页面功能」中的服务器监控 / AI 用量开关；关闭任一开关后导航、总览区块与请求同步隐藏/停止并持久化，重新开启后恢复。
  5. 刷新页面与重启服务后数据保留（SQLite）；用量定时同步正常。
  6. 通知徽标、列表、单条已读、全部已读在刷新后保持；告警随数据变化更新。
  7. 配置 SMTP 后设置页显示「已配置」与「发送测试」，测试邮件可送达；进入资产提醒阶段后每天 `EMAIL_SEND_HOUR` 发送点的首次检查收到邮件，同一阶段不重复发送，更紧阶段与过期再次提醒；发送失败下一轮重试；邮件不含备注/账号/链接。
  8. 桌面鼠标拖拽可用且跨类型不可拖；触屏/窄屏不启用拖拽。
  9. 设置 Access 环境变量后，无 JWT 请求 `/api/bootstrap` 等返回 401，`/api/health` 200，带有效 JWT 访问正常。
  10. 生产构建后仅启动一个 Node 进程（8787）即可访问落地页、控制台与全部 API。
  11. GitHub Actions CI 在无任何 Secret 的干净环境通过（typecheck / test / build），仓库内无 `.env`、数据库或隐私数据。
  12. 清空 `KOMARI_URL` / `MAGPIE_URL` 后启动：设置页对应数据源显示「未接入」、页面功能开关禁用且关闭，导航与总览不显示对应页面/区块，`/api/servers` 与 `/api/ai/*` 返回 503「未接入」；设置页无 AI 额度预警与浏览器通知选项，通知中心不产生这两类通知。

### 8.5 安全与运行约束

- 仅只读访问 Komari、Magpie；不修改、不重启服务器上现有服务或配置；不读取现有 Agent 会话、API Key、Tunnel 配置。
- 不将 Magpie 网关（3425）或 Magpie Web（3430）暴露到公网；后端只监听 `127.0.0.1`。
- Access 校验必须校验签名（JWKS）、`iss`、`aud`；JWT 提取优先 `Cf-Access-Jwt-Assertion` 请求头，其次 `CF_Authorization` Cookie；本地开放模式仅用于开发并应在文档中警示。
- 日志不输出 JWT、Cookie、密钥；错误信息不泄露内部实现细节。

### 8.6 隐私与敏感信息规范

- **凡是隐私或环境相关的配置一律只写在本机 `.env` / 服务 `EnvironmentFile` 中，禁止提交到 Git**。包括但不限于：
  - `ACCESS_TEAM_DOMAIN`、`ACCESS_AUD` 等 Access 配置；
  - Cloudflare Tunnel Token、Cloudflare API Token、GitHub Token、SSH 私钥/密码等任何凭据；
  - 自定义域名/内网地址、服务器 IP/主机名、个人邮箱等敏感配置；
  - 任何真实 API Key、Cookie、JWT；
  - 运行时数据库 `server/data/*.db`、备份文件、日志、导出的真实数据；
  - 本地 `.env`、`.env.local`、`.env.*.local`（`.gitignore` 必须覆盖）。
- `.env.example` 只放变量名、占位值（如 `ACCESS_TEAM_DOMAIN=your-team.cloudflareaccess.com`）与说明，**不含任何真实值**。
- 落地页硬编码数据只使用与真实账户无关的示例数值；不得把真实用量、真实资产、真实节点信息写进前端源码、测试夹具、截图或提交信息。
- 测试默认离线运行（不访问真实 Komari / Magpie / 个人服务），用临时 SQLite 与固定样例数据；CI 中不注入真实密钥。
- 提交前检查 `git status` / `git diff`，确认没有误带 `.env`、数据库、日志或隐私信息；如怀疑泄露，立即更换对应凭据并清理历史。
- GitHub 仓库为公开仓库时尤其注意：Actions 日志不得 `echo` 环境变量或密钥；使用 GitHub Secrets / Environments 保存 CD 所需凭据，日志中对敏感值做掩码。

---

## 9. 部署与运维

1. **构建**：根目录 `npm ci && npm run build`，产出 `web/dist`（`index.html` + `app.html` + 静态资源）与 `server/dist`。
2. **本地开发**：`npm run dev:server`（tsx watch，8787）+ `npm run dev:web`（Vite，5173，`/api` 代理到 8787）。
3. **systemd 用户服务**（`deploy/lianglab-dashboard.service` 示例）：
   - `WorkingDirectory=/opt/lianglab-dashboard`
   - `ExecStart=/usr/bin/env node server/dist/index.js`（或 Node 24 绝对路径）
   - `Environment=NODE_ENV=production TZ=Asia/Shanghai PORT=8787 HOST=127.0.0.1`
   - `Restart=on-failure`、`RestartSec=3`；通过 `~/.config/systemd/user/` 启用并 `loginctl enable-linger "$USER"`。
4. **公网入口**：在 Cloudflare Zero Trust 中为现有 Tunnel 添加 Public Hostname（如 `dashboard.example.com` → `http://127.0.0.1:8787`；现有 tunnel 若为 token 远程管理，则在 Cloudflare 控制台配置）；为应用配置 Cloudflare Access 策略（仅允许本人邮箱），并将 `ACCESS_TEAM_DOMAIN` 与 `ACCESS_AUD` 写入服务环境变量后重启。
5. **备份**：定期复制/导出 `server/data/dashboard.db`（如 `sqlite3 ... ".backup ..."` 或 `VACUUM INTO`），保留多份轮转；用量历史与资产/应用/设置都在该文件中。
6. **健康检查**：`curl http://127.0.0.1:8787/api/health`。

---

## 10. CI / CD

### 10.1 CI（持续集成，开发阶段即启用）

- 使用 **GitHub Actions**，配置文件 `.github/workflows/ci.yml`。
- 触发：`push` 到 `main`、所有 `pull_request`（可加 `workflow_dispatch` 手动触发）。
- 运行环境：`ubuntu-latest`，`actions/setup-node` 指定 Node 24，启用 npm 缓存。
- 步骤（按顺序，任一步失败即失败）：
  1. `actions/checkout`
  2. `npm ci`
  3. `npm run typecheck`（前后端 TypeScript 严格检查）
  4. `npm test`（后端单元测试，离线、无需真实数据源）
  5. `npm run build`（Vite 前端构建 + 后端 `tsc` 构建）
  6. 校验构建产物存在（`web/dist/index.html`、`web/dist/app.html`、`server/dist/index.js`）
- 约束：
  - CI **不读取、不需要任何真实密钥或 `.env`**；测试不访问真实 Komari / Magpie / 个人服务器；
  - 不打印环境变量或敏感配置；公开仓库日志可见；
  - 可增加静态检查步骤（如检测误提交的 `.env`、`server/data/`、`*.db` 文件）；
  - `main` 分支保护要求 CI 通过后才能合并（PR 必须通过检查）。

### 10.2 CD（持续部署，后续做）

- 预留 `.github/workflows/deploy.yml`，在部署方案确定后启用；触发方式：`push` 到 `main` 且 CI 成功，或手动 `workflow_dispatch`。
- 目标环境：`production`（GitHub Environments，可配置必要审批人）；部署机器为现有服务器 `your-server`。
- 凭据管理：
  - 部署所需 SSH 私钥/部署 Token、主机信息等存 **GitHub Actions Secrets / Environment secrets**，绝不写进仓库；
  - 服务器上的运行时配置放在 `~/.config/lianglab-dashboard/env`（权限 `600`，来自 `.env.example` 复制填写），不在仓库中；
  - 所有 secret 仅在步骤 `env:` 中按需注入，禁止 `set -x`/打印。
- 推荐部署方式（二选一，实现时确定）：
  1. 在 `your-server` 上安装 GitHub self-hosted runner（仅对当前仓库），工作流直接在服务器本机构建并重启服务，无需暴露 SSH；
  2. GitHub-hosted runner 通过 SSH 以部署用户连接服务器执行发布脚本。
- 部署流程要求：
  1. 记录当前运行版本/提交，备份 SQLite（`deploy/backup.sh`，`VACUUM INTO` 或 `.backup`，带时间戳）；
  2. 拉取目标提交，`npm ci && npm run build`；
  3. 重启 `lianglab-dashboard` systemd 服务（`systemctl --user restart lianglab-dashboard` 或等价的系统服务方式）；
  4. 轮询 `http://127.0.0.1:8787/api/health`（如 30 秒内未返回 `ok: true` 则失败）；
  5. 失败时自动回滚到上一版本并重启，保留备份文件；成功时保留最近 N 份备份与发布记录；
  6. 并发控制：同一时间只允许一个部署任务（`concurrency` 组）；只允许部署 `main`。
- 约束：CD 只负责应用自身的构建、重启与健康检查，**不修改**既有 Komari、Magpie、cloudflared、Docker 等服务和 Tunnel 配置；服务器首次初始化（systemd 服务、`loginctl enable-linger`、Tunnel Public Hostname、Access 策略、env 文件）仍按第 9 节人工完成。

---

## 11. 里程碑建议

1. **M1 后端**：配置、SQLite、Komari/Magpie 客户端与归一化、全部 API、Access 校验、单测与冒烟。
2. **M2 控制台前端**：全局框架/主题/通知 → 总览 → 资产 → 服务器 → AI 用量 → 应用服务 → 设置；联调实时接口与拖拽。
3. **M3 落地页**：按 `landing-b.html` 移植样式与动画，终端日志使用硬编码示例数据（不请求后端），清理全部「模拟/演示/原型/本地」文案。
4. **M4 测试与 CI**：补齐单元测试与验收检查，启用 GitHub Actions `ci.yml` 并验证通过；补充 `.env.example` 与 `.gitignore` 检查。
5. **M5 部署与验收**：生产构建、systemd、Tunnel/Access、备份脚本、完成第 8.4 节验收清单。
6. **M6 CD（后续）**：按 10.2 启用 `deploy.yml`，实现自动备份、部署、健康检查与回滚。
