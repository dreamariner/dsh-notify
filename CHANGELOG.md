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
| 系统当前状态的稳定事实（架构、模块、约定） | [`docs/wiki/index.md`](docs/wiki/index.md) |

分组词固定为 **新增 / 变更 / 弃用 / 移除 / 修复 / 安全**，没有内容的分组不写。

## [Unreleased]

## [0.2.0] — 2026-12-13

**破坏性发版**：宿主门槛抬到 DSH 0.3.0-rc.1，旧宿主不再接受本版（见下）。

### Changed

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

### Changed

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

### Fixed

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

### Changed

- 默认提示音由 `system` 改为 `whale`（内置实时合成的鲸鱼音）：没显式配置 `sound` 的
  用户升级后开箱即插件自己的音效；在配置页或 profile patch 显式设过 `sound` 的不受影响。

### Fixed

- 提示音下拉展开后的选项列表在 Windows 深色主题下白底：展开列表是 Chromium 自绘弹层，
  页面 CSS 够不到，配色只认 select 元素的 `color-scheme`，此前无人声明、默认按 light
  处理（macOS 弹层走系统 NSMenu 跟随系统外观，问题被掩盖）。select 样式（源自
  dsh-ui-cell）现按宿主主题属性 `body[data-ds-dark-theme]` 声明 `color-scheme: dark`
  （亮色显式 `light`），弹层配色与面板同源，应用内主题切换立即生效。

## [0.1.0] — 2026-11-27

首个发布版本（npm 上此前没有任何版本）。

### Added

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

### Fixed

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

## 历史变更（自旧 wiki 变更日志迁入）

## 时间线

- 2026-11-17  项目由 create-dsh-plugin 生成（形态：host + client 双端，包 `@dreamariner/dsh-notify`）
- 2026-11-17  回合结束发本机系统通知上线：四道闸决策（开关 / 结束原因 / 子代理 / 耗时）+ 通知通道（issue 001）
- 2026-11-17  通知由客户端半边在渲染进程里弹，归属是 DSH 本身、点击唤起 DSH Desktop；host 保留 osascript 兜底（issue 001）
- 2026-11-17  点横幅切回该会话：载荷带 sessionId，client 半边用客户端的 uiWorkspace.openSession 切换（issue 001）
- 2026-11-17  横幅能否显示取决于 macOS 是否给 DeepSeek Harness 通知授权，插件不代改系统设置（issue 001）
- 2026-11-17  跨平台口径定案：主路跨平台不动代码，兜底通道只保留 macOS 的 osascript，不扩 Windows / Linux（issue 001）
- 2026-11-17  去掉兜底通道，只剩主路：删 wire 兜底端点与 osascript 实现，没有客户端接入时通知直接丢弃（issue 001）
- 2026-11-17  构建拆成 host / client 两段按序跑：client 产物内联的 wire 契约改为当轮新生成（issue 001）
- 2026-11-17  web 模式（浏览器跑 DSH）实测：通知照弹、点横幅照常切回会话；横幅归属是浏览器，多标签页各弹一条（issue 001）
- 2026-11-27  发版前审计修复：回合级状态每回合重置（turn/start 清空上一回合的助手文本，turn/end 用完即清），修掉「下一回合没有助手消息时把上一回合旧回复当正文」的串台（issue 001）；会话事件折叠抽成 `src/session-state.ts` 并补 8 条单测
- 2026-11-27  加 `sound` 配置，三档 `none` / `system`（默认）/ `bubble`：`bubble` 静音系统提示音，改由 client 用 Web Audio 实时合成 4 声上行扫频的水泡声（`src/client/sound.ts`，不依赖音频文件，因为 DSH 包内资源路由只服务图片）；选择映射抽成 `src/client/notification-options.ts`。首发版本号定为 0.1.0（issue 001）
- 2026-11-27  音效重做：低频化（190~385Hz，不再刺耳）+ 900Hz 低通滤波（水下感来源）+ 4 声泡泡后跟一声低沉鲸鸣；新增 `soundVolume` 配置（0..1，默认 0.8，写进 masterGain）
- 2026-11-27  音效二修（按「听不见」反馈）：频段从 180~365Hz 抬到 380~700Hz（等响曲线下 200Hz 只有 1.5kHz 的八分之一响度，低频是听不见的主因），低通从 900Hz 放到 1800Hz（压太低会连基频泛音一起削掉），鲸鸣增益从泡泡三成抬到接近持平，`soundVolume` 默认改 1
- 2026-11-27  `scripts/verify-notify.mjs` 改复用固定验收会话（id 记在 `$DSH_HOME/verify-notify-session`，`--new` 强制重建），不再每次新建
- 2026-11-27  配置可视化（issue 002）：九个配置字段全部 `.volatile()`，插件详情页新增配置面板（`src/client/config-panel.tsx`），保存写回 profile patch 并原地刷新配置引用、不重挂插件，保存即生效；音效可在面板里当场试听（直接调 client 半边的 `playSound`，不发通知、不跑回合）。界面组件来自 `dreamariner/dsh-ui-cell` 复制件（第三方插件禁止 load 官方 client 包），样式运行时注入单个 `<style>`
- 2026-11-27  配置面板细节：结束原因多选改用 checkbox（原为一排 switch，语义上应是「勾若干项」）；面板顶部加分割线与「配置」标题，与上方 README 说明文档分界
- 2026-11-27  音效定版为 `whale`（大六度上行 D4→B4 + 低八度 sub + 30ms 软起音 + 24dB/oct 低通 + 零滑音，0.86s）：中性、不强提示、无负面情绪、贴合大鲸鱼形象。此前的「水下泡泡」系列因滑音导致的卡带感全部废弃。`bubble` 未发布过，别名已删（无历史配置需要兼容）
- 2026-11-27  发版前审查（0.1.0）：三门禁全绿（test 102 / typecheck / build）；tarball 17 文件 156KB
  无 src 与 sourcemap 泄露；装包实测三种 moduleResolution（bundler / node16 / nodenext）类型子路径均可解析，
  host 运行时导出完整、client 产物包装与 exports 正确。改了一处设计缺陷：client 顶层 inject 从
  `['remote','slots','configForms']` 收敛为只留 `remote`，配置界面改走 `ctx.inject()` 可选注入——
  否则宿主缺 ui-settings 时插件整个不激活、连通知都不发。另核实并修正两处文档与实现不符：
  非法 YAML 值的报错由 cordis 给出（`invalid config: ...`）而非本包 `resolveConfig` 的
  `配置校验失败：`；`clsx` 内联后仍留在 dependencies 是有意为之（版本自锚），已在 `tsdown.shared.ts` 注明。
- 2026-11-27  修音效爆音：起音那一下破音，根因是四分音（基频 1 + 二次 0.22 + 三次 0.07 +
  sub 0.35 = 1.64）同相相加越过 0 dBFS 被硬削波（单音峰值已 1.22，与两音重叠无关；
  削波集中在 0.033s 起音满包络与 0.29s 第二音起来）。修法三层：分音归一化（÷1.64）
  + master 补偿 1.15 + DynamicsCompressor 软限幅（-3.5dBFS 真机标定，-1dBFS 时真机渲染仍到 1.0264）。补偿不能补满是因为混响湿路
  峰值随采样率与 IR 种子波动（实测 4 采样率 × 4 种子，湿路峰值 0.745~1.062），只靠
  master 定标挡不住。补峰值护栏单测（读真实节点图，删归一化会红）
- 2026-11-28  发版前审查抓到音效接线路回归：上轮重构输出链时把 `tail` 直连了 bus（unity），
  `dry`(0.82) 成了无输入死节点，干路衰减失效、输出 +1.7dB、进限幅器峰值比预算高约 20%。
  已修（tail → dry / convolver → wet → bus → limiter），并补「输出链接线」机械护栏
  （fakeContext 的 connect 改为记录连接对，断言 bus 恰好两条输入、tail 绝不直连 bus）。
- 2026-11-28  限幅阈值真机重标定 -1dBFS → -3.5dBFS：离线静态曲线仿真预测峰值 0.892，
  真机 OfflineAudioContext 渲染实测 1.0264（3ms attack 让首峰过冲约 0.45dB）。
  扫 4 采样率 × 多组 (master, attack, threshold)，-3.5dBFS 是「全安全 + RMS 最高」组合
  （最坏 0.9696 / RMS 0.2253）。修复后真机复测：峰值 0.9568、零削波。
- 2026-11-28  发版文档跨平台化：README 的「前提」从 macOS 单平台改为 macOS / Windows 双平台
  授权路径（含专注模式 / 专注助手 / 勿扰模式的静默提示），兜底论证、已知限制、
  AGENTS.md 红线同步泛化。插件主路本来就是跨平台的（2026-11-17 定案），文档不该只写 macOS。
- 2026-11-28  0.1.0 发布 npm：`@dreamariner/dsh-notify@0.1.0` 上线（latest 标签，engines.dsh
  随包发出），registry tarball 17 文件与发版前审查清单一致；安装从此可走 npm
  （Plugin Manager 输包名 / `dsh plugin add`），本地 link 源码态仍可用。
- 2026-11-28  修 select 弹层深色主题白底（Windows 实测）：展开后的选项列表是 Chromium
  自绘弹层，页面 CSS 够不到，配色只认 select 元素的 color-scheme，此前无人声明默认按
  light 处理（macOS 弹层走系统 NSMenu 跟随系统外观，问题被掩盖）。上游 dsh-ui-cell 在
  select.css 显式声明（亮色 light，深色挂宿主 body[data-ds-dark-theme]，其 issue 039），
  插件经 add --force select 重复制吃到。
- 2026-11-28  默认提示音改为 whale：0.1.0 的默认 system 音色由各系统通知设置决定、
  平台间不一致，改默认后开箱即插件自己的鲸鱼音；显式配置过 sound 的不受影响。
- 2026-11-28  0.1.1 发布 npm（latest 标签，GitHub Release 同步）：默认音效改 whale 与
  select 弹层深色修复随包带出，registry tarball 17 文件核验一致。
- 2026-11-29  select 弹层白底复查：0.1.1 里的 color-scheme 修法在 Windows 上无效。
  真因是展开列表为页面外系统控件，底色取自 select 自身 background，而 select 是
  transparent（底色画在包裹层上），弹层回落到白。上游 dsh-ui-cell issue 040 改为
  不透明背景 + option 配色 + 圆角裁剪；插件重新 add --force select 吃到，并把复制件
  样式注入改成「已有 style 就更新内容」，热替换后样式不再需要刷新窗口。
- 2026-12-02  select 最终换成自绘下拉（上游 issue 041）：原生 select 在 Windows / Linux
  的弹层是页面外系统控件，只有 background / option color / color-scheme 三个口子，
  039 / 040 两轮都改不彻底。现弹层 portal 到 body，样式全可控；键盘走查、typeahead、
  Escape 焦点归还按 WAI-ARIA listbox 补齐。复制件同步升至 dsh-ui-cell 0.7.0（16 组件 +
  manifest），样式注入改分块去重 + 引用计数（issue 044）。
- 2026-12-02  默认 `soundVolume` 由 1 改为 0.5：合成音经归一化 + 1.15 补偿后峰值贴满
  刻度，满音量在多数环境偏响。`sound.ts` 的 `DEFAULT_VOLUME` 同步为 0.5，与配置 schema
  保持一致（载荷缺字段时不回落到满音量）。显式配置过的用户不受影响。
- 2026-12-02  0.1.2 发布 npm（latest 标签）：自绘下拉、配置保存恒被拒修复、默认音量 50%、
  复制件升 dsh-ui-cell 0.7.0 随包带出；tarball 17 文件、零 src 泄漏、三解析模式通过。

- 2026-12-13  DSH 版本锚升 0.3.0-rc.1（peer / devDeps / engines 上界 <0.4.0-0；schemastery 3.20.0、cordis 4.2.0；client devDeps 升 React 19；协议声明源 0.3.0-rc.1-vendor.0）。0.3.0 宿主按 `engines.dsh` 整包拒载，锚停在 rc.5 的包不装载
- 2026-12-20  DSH 版本锚升 0.3.0-rc.4（精确钉随动；schemastery 3.20.1、cordis 4.2.1；协议声明源 0.3.0-rc.4-vendor.0，协议源零变化）。rc.1 到 rc.4 我方依赖的上游包源码零变化，插件代码不动；peer 范围与 `engines.dsh` 下界保持 `0.3.0-rc.1`，非破坏
