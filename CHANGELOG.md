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

### 修复

- **配置保存恒被拒（假报「宿主拒绝了这次修改」）**：插件客户端在 teardown 时
  dispose 了 `ctx.configForms.get()` 返回的**共享缓存实例**，而 DSH 的 `get()` 不会重建
  已 dispose 的实例，`mutate()` 第一步就本地返回 false，宿主根本没收到请求。典型触发是
  client 半边热替换（重建 `lib/client.js` 即触发）：之后配置页照常渲染，但保存永远失败，
  且 profile patch 不变、日志无错。改为只取用不释放，并加静态护栏
  （`tests/client-boundary.spec.ts`）。详见 [docs/issues/003](docs/issues/003-fix-配置保存恒被拒.md)
- **提示音下拉弹层在 Windows 深色主题下仍白底（修正 0.1.1 的修法）**：0.1.1 按上游
  issue 039 只声明了 `color-scheme`，实测无效。Windows / Linux 展开后的列表是页面外的
  系统控件，底色取自 select 元素自身的 `background`，条目文字取自 `option` 的 `color`；
  本插件的 select 是 `transparent`（视觉底色在包裹层上），弹层就回落到白。上游 issue 040
  改为不透明 `--dsw-alias-bg-layer-1` + `option` 显式配色 + 包裹层圆角裁剪，插件重新
  `add --force select` 吃到。另把复制件样式注入改为「已有 `<style>` 就更新内容」，
  client 热替换后样式立即跟着新模块走，不必刷新窗口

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

[未发布]: https://github.com/dreamariner/dsh-notify/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/dreamariner/dsh-notify/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/dreamariner/dsh-notify/releases/tag/v0.1.0
