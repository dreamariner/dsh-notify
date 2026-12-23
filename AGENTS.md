# AGENTS.md · dsh-notify

> Agent 进仓先读本文：项目定位、目录结构、形态不变量、门禁与红线。人向的安装与使用说明在 [README.md](README.md)。

## 项目定位

@dreamariner/dsh-notify：DSH 回合结束系统通知。回合跑完时弹一条系统通知：桌面端的横幅归属是 DSH 本身（点一下唤起 DSH Desktop 并切回那条通知对应的会话）。只有这一条路，客户端接不到就不发。DeepSeek Harness（DSH）插件，形态：**host + client 双端**。

## 文档机制

- 需求与迭代跟踪：[docs/issues/AGENTS.md](docs/issues/AGENTS.md)（唯一索引 / 状态真相源，新 issue 走其工作流）
- 系统现状：[docs/wiki/index.md](docs/wiki/index.md)（当前状态手册）
- 版本变更：[CHANGELOG.md](CHANGELOG.md)

## 目录结构

```
├── packages/dsh-notify/     # 插件包（src / tests / locale / icon.svg / cordis.patch.yml）
├── packages/protocol/          # typert 协议声明源 submodule（pinned vendor，勿改内容）
├── scripts/                    # 仓内脚本：ensure-protocol（preinstall 装协议依赖）
│                               # / verify-notify（真机验收）/ preview-sound（离线渲染音效 WAV）
│                               # profile:add 与 dev:hmr 由 devDependency @dreamariner/dsh-ctl 提供，
│                               # 不在本仓 scripts/ 下
├── lib/                        # 各包构建产物（packages/*/lib/，不入库）
├── tsconfig.host.json          # host 面聚合 tsconfig（registration + paths 重定向）
└── package.json                # 根壳 manifest（private；pnpm -r 转发构建）
```

## 形态速记

- workspace 布局：根壳承载测试与类型检查，插件包在 `packages/dsh-notify/`；`add` 子命令可继续追加插件，无需迁移结构。
- 双端：host 半边 `src/index.ts`（订阅会话事件 → 决策 → 推通知载荷）；client 半边 `src/client/index.tsx`（接通知流 → 用系统的 Notification API 弹横幅）。
- **通知归属与唤起**：归属显示「DeepSeek Harness」、点一下唤起 DSH Desktop，都靠 client 半边在 Electron 渲染进程里发。宿主自己发的话归属是别的进程（macOS 的 osascript 归属「脚本编辑器」，Windows 上宿主侧实现同理归属别的进程），点它唤起的也是那个进程。
- **只有一条路（2026-11-17 定）**：**不做兜底通道**（林老师定：主路行就行，不行就不行）。没有客户端接入通知流时通知直接丢弃，宿主日志记「无人接收通知（没有客户端接入通知流），已丢弃」。因此 wire 契约里没有兜底端点，`src/notify.ts`（osascript）已删除。
- **点横幅切回会话**：载荷带 `sessionId`（`src/contract.ts`），client 半边点横幅时用 `ctx.get('uiWorkspace').openSession(sessionId)` 把会话切过去。`uiWorkspace` 是可选服务（动态插件 ctx 的 `ctx.get` 是免声明的可选查找），取不到就只唤起窗口、不切会话。**服务要在点击那一刻查**：web 模式下插件 client 装载得比 ui-workspace 早，装载时查不到不等于点击时也没有（早期版本在装载时查并自报「不可用」，是误报，已改成点击时查 + 点击后自报结果）。
- **web 模式（浏览器跑 DSH）实测结论（2026-11-17）**：client 半边照常装载、通知照弹（前提是浏览器已授权该站点通知）、点横幅照常切回会话；差别是横幅归属是浏览器（不是 DSH）、多标签页各弹一条、没有「唤起 DSH Desktop」这件事。
- **系统通知权限是前提（跨平台）**：横幅由操作系统决定显不显示。系统没给 DeepSeek Harness 通知授权时，通知请求会被系统吞掉（横幅不出现，但插件日志照样记「已通知」；macOS 系统日志能看到 `notificationsAllowed: false`）。macOS 在「系统设置 → 通知」、Windows 在「设置 → 系统 → 通知」里放行；两平台的专注模式 / 专注助手 / 勿扰模式也会静默横幅。插件无权代开。
- **跨平台口径（2026-11-17 定）**：主路（client 半边用 Web Notification API）天然跨平台，不为平台写分支。DSH Desktop 的发行目标只有 macOS 与 Windows（`apps/desktop/scripts/package-target.ts` 的 `builderPlatform`），Linux 无宿主，Linux 的 Chromium 通知还依赖 libnotify/dbus，所以不值得为它写通道。
- typert face：client → host 的类型化 RPC，方法只声明在 `src/remote.ts`，构建期生成 `lib/typert.host.*`（宿主装配 wire codec）与 `lib/typert.remote-client.*`（client 侧类型化契约）。
- **配置面（2026-11-27，issue 002）**：九个配置字段全部 `.volatile()`，插件详情页有一块可视配置 UI（`src/client/config-panel.tsx`，注册进 `plugins.bundle.config` 插槽）。改配置走宿主 `settings` 服务，保存写回 profile 的 `cordis.patch.yml`，**原地刷新 volatile 引用、不重挂插件**，所以保存即生效。四个静默失败的坑见下方红线；`config-panel.tsx` 顶部注释里也有同一份说明。
- **协议包两半边处理有意不同（2026-11-17 审计定案，逐层核实过 DSH 源码）**：host 半边 peer → 外置（`hostDeps` 的 `neverBundle`），「协议不重复进运行环境」的设计在这里落地：`TypertRemoteService` 基类与宿主 face 装配走宿主同一实例（产物 lib/index.js / typert.host.js 均裸 import，已验证）；client 半边**内联**：渲染进程模块表种子（DSH `packages/client/web/src/platform.ts` 的 `PLATFORM_MODULES`）没有协议包，协议包无 `dsh.client` 声明、不构成 client 模块行，`dsh.client.external` 请求也只能落到种子或别的 client 模块行（`client-modules` 的 `arriveGraphRow`），没有供给方，外置必 miss the module table（client 静默失效）。client 侧挂载按端点字符串与包名（`contribution.package`）校验、无跨副本同一性检查，DSH 自己的构建门（`packages/client/tsdown.client.ts` 的 `INLINE_SAFE` / `GENERATED_REMOTE`）明示这两层「no runtime identity to share」可内联，官方 client 装配（`api/remotes/src/client`）本身就值导入全部 `/remote` 产物内联。脚手架 README「协议包运行期由模块表供给」对 0.2.2-rc.5 不成立，勿照做；完整依据见 `tsdown.shared.ts` 注释。
- wire 边界类型必须放在**公开非根类型子路径**（本仓是 `src/contract.ts` 经 `src/types.ts` 发布为 `./types`），否则 typert 生成器直接报「must be exported from a public non-root type subpath」。
- 协议声明源：`packages/protocol` submodule（pinned vendor，勿在本仓改它的内容）。

## 常用命令

```sh
pnpm install        # 首次
pnpm build          # 构建（产物进 lib/，不入库）
pnpm test           # 自守护栏测试
pnpm typecheck
pnpm dev            # watch 重建
pnpm dev:hmr        # host 半边热重载接线（client 半边重建即热替换）
pnpm profile:add    # link: 安装进 ~/.dsh/profiles/desktop（缺依赖自动 install、装前自动构建、登记名单、自检）

# ── DSH 实例管理 ──
# 门：构建（恒开）+ 版本（根 manifest 有 dshVersion 时对账官方版，DSH_ALLOW_VERSION_MISMATCH=1 越过）
#    + 在飞回合守卫（DSH_INFLIGHT_GUARD=1 开启，DSH_FORCE_STOP=1 越过）。
# 仓根 .env（gitignored）自动加载：真实环境变量优先，.env 只补缺（路径/端口/形态/开关）。
pnpm dsh:status     # 实例在跑与否 + 访问地址（--json 供 automation）
pnpm dsh:start [前台|后台]   # 启动实例（打包版带 --inspect；启动前过构建门与版本门）
pnpm dsh:restart    # 优雅停止后重启（默认后台；stop/restart 前过在飞守卫）
pnpm dsh:stop       # 优雅停止（inspector 自动应答退出；兜底属主圈定）
pnpm dsh:probe      # 连实例验证本插件装载且 active（pluginInventory/list）

pnpm verify:notify  # 真机验收：发一条提示词跑一轮真实对话，读插件日志判定是否发出通知
```

## 红线

- **lib 不入库**：构建产物不进 git。gitignore 已按布局锚定（single = `/lib/`，workspace = `packages/*/lib/`）；勿改回裸 `lib/`，那会任意深度匹配误伤 `scripts/lib/` 共享模块，clone 出来的仓 build 直接挂。
- **发布面不含 src**：`files` 白名单与 `exports` 都不带源码；`./src/*` 是官方 client 包的 monorepo 内约定，独立发行插件无人消费。
- **DSH 版本锚 `0.3.0-rc.4`**：devDeps 精确钉与根 `package.json` 的 `dshVersion` 锚在此；peerDependencies 范围与 `engines.dsh` 的下界保持 `0.3.0-rc.1`（rc.1 到 rc.4 我方依赖的上游包源码零变化，属非破坏升级，范围不收窄）。升级时同步 `package.json` 与注释；宿主按 `engines.dsh` 整包拒载，锚不跟上插件就不装载。
- **依赖决策表**：peer = 外置（宿主供给同一实例，运行期共享）；dependencies = 内联自带；devDependencies = 只许 `import type`。唯一事实源是 `package.json`（`@dreamariner/dsh-ctl/manifest-deps` 派生 tsdown 三件套），源码导入纪律由 `tests/import-guard.spec.ts` 机械执行。
- **schemastery 双声明**：peer（与宿主共享实例）+ dev（精确钉本仓 typecheck），缺一会装出两份实例。
- **cordis 只许 `import type { Context }`**：dev 钉版仅服务 typecheck。值导入前必须先把 cordis 升进 peerDependencies，否则 alwaysBundle 会把它内联进产物，运行期出现第二份 cordis 实例（作用域与注册表不跨副本共享，插件静默失灵；教训源自早期插件仓的实测事故（2026-10-22）），导入护栏会拦。
- **typert 纪律**：face 方法只声明在 `src/remote.ts`；协议包 devDep 必须裸精确版本（放宽会让 vendor 副本成为合法候选）；zod 必须留在 dependencies（生成产物 import 它）。
- **构建顺序：host 段先、client 段后**：client 产物要内联 host 段生成的 `lib/typert.remote-client.js`（自有子路径不在浏览器模块表里，不能外置）。合成一个 tsdown 配置时两段并行跑，client 会内联**上一轮**的旧契约（方法增删后客户端与宿主对不上），fresh clone 时甚至解析不到该文件。故 build 脚本按序跑两条：`tsdown --config tsdown.host.config.ts && tsdown --config tsdown.client.config.ts`。`tsdown.config.ts` 只给 `pnpm dev`（watch 两段）用。
- **实例固定经 `pnpm dsh:start` 启动**：打包版要带 `--inspect` 才有 inspector，Dock 直启的实例 stop / restart 管不了；启动前构建门失败会阻断（lib 不入库，没有旧产物可跑）。
- **配置字段必须标 `.volatile()`**（2026-11-27 实测）：宿主的 `settings.describe()` 会把插件 schema 过一遍 `volatileForm()`，**只保留 `meta.volatile` 的字段**；九个字段一个都没标时整个 namespace 被静默跳过（25 → 26 个 namespace 的差别），配置页空白、宿主不报错。`tests/turn-watcher.spec.ts` 有机械守卫。
- **`apply()` 不许再校验一次配置**：cordis 在调用 `apply()` 之前已经用模块导出的 `Config` 校验并填过默认值（`vendor/cordis/src/fiber.ts` 的 `resolveConfig`），传进来的是带 volatile 引用的结果。再调一次 `resolveConfig()` 会把 `{ get() }` 当原始值 → `enabled: expected boolean but got [object Object]` → fiber failed。缺省配置用 `parseConfig({})` 兜底。
- **配置值要在用时读，不许装载期存快照**：volatile 的语义就是宿主热改时原地刷新引用（loader 的 `_commitVolatile`）。装载时读一次存起来 = 保存后必须重启才生效。每次判定调 `readConfig(config)`（九个 `get()`，极廉价）。`enabled` 也不做装载期短路，否则关掉后再打开不恢复。
- **client 顶层 `inject` 只放 `remote`；`slots` / `configForms` 走 `ctx.inject()` 可选注入**（2026-11-27 发版审查定）：cordis 的 inject 是白名单，没声明的服务在 `ctx` 上就是 `undefined`，而 `ctx.slots?.inject?.()` 的可选链会把插槽注册**静默吞掉**（插件照常工作、日志干净、配置页空白）。写进顶层 inject 又走向另一个极端：宿主缺任一项时 fiber INACTIVE，**连通知都不发**且用户看不出原因。所以主功能（`remote`）写顶层，配置界面走 `ctx.inject(['slots','configForms'], ...)`（回调里两者一定有值，不需要可选链），最坏只是没有配置页。
- **插槽 key 与 settings namespace 是两个名字**：`plugins.bundle.config` 的 key 是**包名** `@dreamariner/dsh-notify`（`PluginManagerPage` 传 `pkg.name`），`configForms.get()` 的 namespace 是**条目 id** `dsh-notify`（patch 里 `- id:` 那一行）。写混了面板拿不到配置，且不报错。代码里用 `PACKAGE_NAME` / `SETTINGS_NAMESPACE` 两个常量隔离，`tests/client-boundary.spec.ts` 有守卫。
- **`plugins.bundle.config` 不给 form prop**：只有 `plugins.row.config` 才传 `form`（`PluginManagerPage.tsx` 的 `renderSlot('plugins.bundle.config', { view: 'page' }, ...)`）。bundle 级配置面板必须自己用 `ctx.configForms.get(ns)` 取表单，**只取用、绝不 dispose**：那是 ConfigForms 按 namespace 缓存的共享实例，`get()` 不会重建，插件自己 dispose 一次就让缓存里那份永久失效，客户端热替换（重建 `lib/client.js` 即触发）后保存恒返回 false 并报「宿主拒绝了这次修改」，而宿主根本没收到请求（profile patch 不变、日志无错）。释放由 ConfigForms 在 provider 释放时统一负责（2026-11-29 实测，`tests/client-boundary.spec.ts` 有 `form.dispose(` 守卫）。
- **音效增益预算是三层，动任何一层都要重新真机标定**（2026-11-27/28 破音事故）：①分音归一化（各幅度 ÷ `PARTIAL_SUM`，四正弦初相相同，峰值 = 算术和，1.64 倍满刻度就是爆音）；②master 补偿 `MASTER_COMPENSATION` 1.15（补不全会回到「听不见」，补满了限幅器要追的量太大）；③`DynamicsCompressor` 软限幅 `LIMIT_THRESHOLD` -3.5dBFS。⚠ 阈值不能只靠离线仿真定：3ms attack 会让首峰过冲约 0.45dB，仿真预测 0.892、真机实测 1.0264，必须用 `OfflineAudioContext` 渲染实测，扫采样率（44.1k/48k/88.2k/96k，混响湿路峰值随采样率与 IR 波动 0.745~1.062）。接线纪律：`tail` 只许接 `dry` 与 convolver，**绝不能直连 bus**（直连 = 干路衰减失效 +1.7dB，dry 成死节点，2026-11-28 审查抓到的回归）；`sound.spec.ts` 有峰值与接线两条机械护栏，别删。
- **行文不用破折号「——」**（zero 知识库行文规范，2026-11-01 起）。
