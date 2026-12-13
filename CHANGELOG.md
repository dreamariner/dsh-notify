# 变更记录

本文件只记**发出去的版本相对上一版变了什么**，格式遵循
[Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循
[语义化版本](https://semver.org/lang/zh-CN/)。

三处文档分工，别写串：

| 想知道 | 看哪里 |
|---|---|
| 这个版本变了什么 | 本文件 |
| 这个插件现在怎么用、有什么限制 | [README.md](README.md) |
| 某个决定当时为什么这么定 | `docs/issues/`（每条一个 issue） |
| 系统当前状态的稳定事实（架构、模块、约定） | `docs/wiki/00-变更日志.md` |

分组词固定为 **新增 / 变更 / 弃用 / 移除 / 修复 / 安全**，没有内容的分组不写。

## [未发布]

## [0.2.0] — 2026-12-13

**破坏性发版**：宿主门槛抬到 DSH 0.3.0-rc.1，旧宿主不再接受本版（见下）。

### 变更

- **宿主门槛抬到 DSH 0.3.0-rc.1（不向下兼容）**：`engines.dsh` 由
  `>=0.2.2-rc.5 <0.3.0-0` 改为 `>=0.3.0-rc.1 <0.4.0-0`。⚠ 0.3.0-rc.1 之前的宿主会按
  `engines.dsh` **整包拒载**本版；要继续用旧宿主，请留用 0.1.2。
- 宿主共享依赖随动：schemastery `3.19.0` → `3.20.0`（peer `>=3.20.0 <4.0.0-0`）、
  `@deepseek-ai/cordis` `4.1.0` → `4.2.0`、协议包与 typert 生成器钉到 `0.3.0-rc.1`；
  client 侧 React 18 → 19（devDeps 与类型）。这些依赖面同样只在新宿主供给。
- 复制件 UI 组件整体升到 dsh-ui-cell 0.9.0（rc.1 基线）：`select` 按上游 rc.1 重写
  （492 行变更，级联与搜索面随上游）、`switch` / `input` / `checkbox` / `field` /
  `button` / `icons` 等 11 个组件跟随，新增 `pointer-grace` 依赖件。
  消费端无需改代码。

## [0.1.2] — 2026-12-02

### 变更

- 默认提示音音量 `soundVolume` 由 `1` 改为 `0.5`：满音量在多数环境下偏响（合成音
  经归一化 + 1.15 补偿后峰值贴满刻度），半音量是更合适的默认；显式配置过的不受影响。
- **提示音下拉改为自绘下拉**（上游 dsh-ui-cell issue 041，原先渲染原生 `<select>`）：
  Windows / Linux 上原生 select 展开的列表是页面外的系统控件，页面 CSS 只有 select
  自身 `background`、`option` 的 `color`、`color-scheme` 三个口子（039 / 040 两轮实测
  都改不彻底），弹层圆角、条目 hover、开合动画永远做不了。现在弹层搬到页面 DOM
  （portal 到 body，combobox 同款锚定），样式全可控，平台差异问题从根上消失。
  外观不变：收拢态规格仍对齐 Input（32px 高、layer-1 底、radius-md），展开态对齐
  combobox（layer-2 面板、lv2 阴影、hover / 选中态）。
- 原生 select 白送的行为按 WAI-ARIA listbox 模式手工补齐：键盘走查（Arrow / Home / End
  环绕、跳过 disabled）、typeahead（挂 IME composition 守卫）、Escape 关闭且焦点归还
  触发器。消费端 drop-in：`onChange` 保持原生事件形状（`event.target.value`），
  `options` 新增 `disabled` 字段。
- 复制件 UI 组件整体升到 dsh-ui-cell 0.7.0（16 个组件，新增 `.dsh-ui-cell.json`
  manifest 记录版本 / 前缀 / 组件清单），样式注入改为分块去重 + 引用计数
  （`injectCellStyles`，上游 issue 044）：多插件同页时 `foundation` 这类统一规范面
  只落地一份，卸载时计数归零才移除，互不影响；client 热替换后样式立即跟着新模块走，
  不必刷新窗口。

### 修复

- **配置保存恒被拒（假报「宿主拒绝了这次修改」）**：插件客户端在 teardown 时
  dispose 了 `ctx.configForms.get()` 返回的**共享缓存实例**，而 DSH 的 `get()` 不会重建
  已 dispose 的实例，`mutate()` 第一步就本地返回 false，宿主根本没收到请求。典型触发是
  client 半边热替换（重建 `lib/client.js` 即触发）：之后配置页照常渲染，但保存永远失败，
  且 profile patch 不变、日志无错。改为只取用不释放，并加静态护栏
  （`tests/client-boundary.spec.ts`）。详见 [docs/issues/003](docs/issues/003-fix-配置保存恒被拒.md)
- **提示音下拉弹层在 Windows 深色主题下白底（0.1.1 的修法无效，本版换实现）**：
  0.1.1 按上游 issue 039 只声明了 `color-scheme`，实测无效；issue 040 改用不透明背景 +
  `option` 显式配色也只解决了底色，弹层几何与交互仍不可控。本版随 issue 041 换自绘
  下拉，弹层在页面内、配色走 `--dsw-alias-*` token，深色 / 亮色都跟面板同源。
- `verify-notify` 脚本退出改 `exitCode` 哨兵：Windows 上带着未排空的 fetch 套接字
  直接 `process.exit` 会撞 libuv 断言（0xC0000409）。

## [0.1.1] — 2026-11-28

### 变更

- 默认提示音由 `system` 改为 `whale`（内置实时合成的鲸鱼音）：没显式配置 `sound` 的
  用户升级后开箱即插件自己的音效；在配置页或 profile patch 显式设过 `sound` 的不受影响。

### 修复

- 提示音下拉展开后的选项列表在 Windows 深色主题下白底：展开列表是 Chromium 自绘弹层，
  页面 CSS 够不到，配色只认 select 元素的 `color-scheme`，此前无人声明、默认按 light
  处理（macOS 弹层走系统 NSMenu 跟随系统外观，问题被掩盖）。select 样式（源自
  dsh-ui-cell）现按宿主主题属性 `body[data-ds-dark-theme]` 声明 `color-scheme: dark`
  （亮色显式 `light`），弹层配色与面板同源，应用内主题切换立即生效。

## [0.1.0] — 2026-11-27

首个发布版本（npm 上此前没有任何版本）。

### 新增

- 回合（turn）跑完时发一条系统通知，通知由客户端半边的系统 Notification API 发出，
  横幅归属是 DSH 本身，点一下唤起 DSH Desktop。
- 点横幅切回触发这条通知的会话（载荷带会话 id，需要宿主的 `uiWorkspace` 服务；
  取不到时只唤起窗口，不切会话）。
- 四道闸决定发不发：总开关 `enabled`、结束原因 `notifyKinds`、子代理
  `includeSubagents`、最短耗时 `minDurationMs`。默认只报 `completed` 与 `error`。
- 通知内容可配：标题 `title`（会话有标题时拼成 `标题 · 会话名`）、正文摘要开关
  `showSummary` 与字数上限 `summaryMaxChars`。
- 提示音三档 `sound`：`none` 静音、`system` 用系统通知自带提示音、`whale` 由插件
  实时合成（Web Audio，不带音频文件）。合成音效的音量由 `soundVolume` 控制。
- 插件详情页的可视配置界面：九个参数点选、拖动、输入，保存后立即生效（配置字段是
  volatile 的，宿主原地刷新引用，不重挂插件）；合成音效可当场试听。
- 插件日志双写（console 与 `$DSH_HOME/logs/dsh-notify.log`），每次不通知也记原因码。
- 真机验收脚本 `pnpm verify:notify`。

### 修复

发布前修掉的问题。0.1.0 之前没有对外版本，所以用户不会遇到；列出来是为了让后来者
知道这些坑存在。

- 跨回合正文串台：回合级状态没在 `turn/start` 重置，下一回合没有助手消息时会把上一
  回合的旧回复当正文发出去。改为回合开始即清、`turn/end` 用完即清，并补 8 条单测。
- 音效起音爆音：四个分音（基频 1 + 二次 0.22 + 三次 0.07 + 低八度 sub 0.35 = 1.64）
  初相同为 0、峰值是算术和，越过 0 dBFS 被浏览器硬削波。修法三层：分音归一化（÷1.64）、
  master 补偿 1.15、`DynamicsCompressor` 软限幅（-3.5 dBFS，真机实测标定：3ms attack 会让
  首峰过冲约 0.45dB，-1 dBFS 下真机渲染仍会到 1.0264）。补偿不能补满是因为混响湿路峰值
  随采样率与 IR 种子波动（实测 4 采样率 × 4 种子，湿路峰值 0.745~1.062）。修复后真机
  OfflineAudioContext 渲染：峰值 0.9568、零削波。另修一处输出链接线回归（tail 直连总线
  导致干路衰减失效、dry 成死节点），详见 `src/client/sound.ts` 文件头的增益预算说明。
- 发布面带源码：client 段关了 sourcemap，map 里的 `sourcesContent` 会把 `src/**/*.tsx`
  连同内联依赖全文打进 tarball。
- 点横幅切会话误报「不可用」：改成在点击那一刻查 `uiWorkspace` 服务（web 模式下插件
  装载得比 ui-workspace 早，装载时查不到不等于点击时没有）。

[未发布]: https://github.com/dreamariner/dsh-notify/compare/v0.1.2...HEAD
[0.1.2]: https://github.com/dreamariner/dsh-notify/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/dreamariner/dsh-notify/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/dreamariner/dsh-notify/releases/tag/v0.1.0
