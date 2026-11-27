---
id: 002
type: feat
title: 插件详情页提供配置可视化 UI
status: done
priority: P1
labels: []
created: 2026-11-27
updated: 2026-11-27
assignee: jianan
related: [001]
---

# 002 · 插件详情页提供配置可视化 UI

## 背景

插件现有 9 个配置参数（`enabled` / `notifyKinds` / `includeSubagents` / `minDurationMs` /
`title` / `showSummary` / `summaryMaxChars` / `sound` / `soundVolume`），只能靠编辑
`~/.dsh/profiles/desktop/cordis.patch.yml` 再重启实例来改。三个具体问题：

1. **改一次要重启**：YAML 是装载期读取的，改完不重启不生效。
2. **音效没法试听**：`sound: whale` 到底什么声音，只能改配置、重启、跑一轮真实对话才听得到。
3. **YAML 容易写错**：`notifyKinds` 的合法值有 7 个，写错一个不会报错，只是静默不通知。

## 查证结论：宿主提供什么、不提供什么

对着 DSH `dsh-v0.2.2-rc.5` 源码逐层核实（2026-11-27）：

| 能力 | 位置 | 可用性 |
|---|---|---|
| 插件详情页配置插槽 | `plugins.bundle.config` / `plugins.row.config` | ✅ 宿主提供，keyed slot |
| 读写插件配置的服务 | `ui-settings` 的 `ConfigForms.get(entryId)`（返回 `ConfigForm<T>`：`set` / `unset` / `mutate` / `getSnapshot`） | ✅ 宿主提供 |
| schema 序列化与校验 | `settingsSchema.rehydrate()` / `validate()` / `nodeAtPath()` | ✅ 宿主提供 |
| **schema → 表单自动渲染** | 无 | ❌ **不存在** |

关键证据：DSH 自己的插件全部**手写**设置组件（`client-ui-voice-input` 的
`VoicePreparation.tsx`、`client-ui-cot-translation` 的 `TranslationSettings.tsx`、
`experimental/cua`），仓库里搜不到 `SchemaForm` / `AutoForm` / `fromSchema` 之类的通用渲染器。

所以「自动生成」这条路不通，必须手写组件（方案 A）。

## 方案

### 形态

插件 client 半边新增一个 React 组件，注册进 `plugins.bundle.config` 插槽。
用户打开 Plugin Manager → 找到 `@dreamariner/dsh-notify` → 配置页，看到 9 个参数的表单。

### 组件选型（全部来自 dsh-ui-cell）

按仓库红线「第三方插件禁止 load 官方 client 包」，组件用 `dsh-ui-cell` 复制进本仓：

| 组件 | 用途 | 为什么选它 |
|---|---|---|
| `switch` | `enabled` / `includeSubagents` / `showSummary` | 布尔量，开关比下拉直观 |
| `slider` | `soundVolume` | 0..1 连续量，滑杆 + 实时数值显示 |
| `select` | `sound` | 三选一，原生 select 保留移动端 picker |
| `input` | `title` / `summaryMaxChars` / `minDurationMs` | 文本与数字输入 |
| `field` | 每个参数的 label + 描述 + 错误文案 | 本仓自有，对齐 shadcn field |
| `card` | 参数分组容器（通知规则 / 内容 / 音效） | 三组分开，9 个参数不至于糊成一列 |
| `button` | 「试听音效」按钮 | 音效试听是本 issue 的核心增量 |
| `tag` | `notifyKinds` 七个可选值的多选胶囊 | 比文本输入 YAML 安全得多 |
| `separator` | 组内分隔 | 视觉分层 |
| `toast` | 保存成功/失败反馈 | 保存是异步写，需要反馈 |

### 布局

```
┌─ 通知规则 ────────────────────────┐
│ 启用通知              [switch]     │
│ 通知哪些结束原因                    │
│  [completed] [error] [max-tokens]  │  ← tag 多选，选中的高亮
│  [blocked] [aborted] [interrupted] │
│  [forked]                          │
│ 子代理也通知          [switch]     │
│ 最短耗时（毫秒）      [input]      │
├─ 通知内容 ────────────────────────┤
│ 标题                  [input]      │
│ 正文显示摘要          [switch]     │
│ 摘要字数上限          [input]      │
├─ 提示音 ──────────────────────────┤
│ 音效                  [select]     │
│ 音量                  [slider] 1.0 │
│                        [试听]      │  ← 只在 sound=whale 时可用
└───────────────────────────────────┘
                            [保存]
```

### 试听怎么做

`playSound()` 在 client 半边的 `src/client/sound.ts`，是个纯函数（可注入 AudioContext）。
试听按钮直接调 `playSound('whale', { volume })`，不需要走宿主、不需要发通知、不需要跑回合。

这是 YAML 完全做不到的能力，也是这个 issue 最大的价值。

### 保存链路

```
表单本地草稿 state
   ↓ 点保存
ConfigForm.set(key, value)  ← 宿主提供的服务
   ↓ 宿主写 profile 的 cordis.patch.yml
   ↓（不需要重启，宿主热更新插件配置）
```

关键待验证点：`ConfigForm` 写入后，插件 `apply()` 里的 `config` 会不会热更新。
如果不会，需要额外的 `ctx.on('config/update')` 之类的重载机制，或者退化成「保存后提示需重启」。

这个必须在实现阶段实测确认，不能假设。

### 影响面

- **新增**：`src/client/config-panel.tsx`（表单组件）、`src/client/ui/`（dsh-ui-cell 复制进来的组件）
- **改动**：`src/client/index.tsx`（注册插槽）、`package.json`（可能需要 `clsx` 等 dsh-ui-cell 的依赖）
- **不改**：host 半边、wire 契约、config schema、音效实现
- 配置项数量不变（9 个），只是从 YAML 搬到 UI

## 风险

1. **`plugins.bundle.config` 插槽的 owner props 形状**：`PluginConfigViewProps` 里有 `form?: ConfigPageForm`，
   需要确认这个 form 的 API 与 `ConfigForms.get()` 返回的 `ConfigForm<T>` 是否一致。
2. **热更新**：保存后配置是否立即生效（见上）。
3. **dsh-ui-cell 复制体积**：10 个组件 + CSS 会给 client bundle 增加体积（估计 30~50KB）。
   当前 `lib/client.js` 已 671KB，可接受，但要留意。
4. **class 前缀冲突**：dsh-ui-cell 的 `add` 会给类名加前缀（如 `duc-`），必须确认插件里注册的
   CSS 注入方式与宿主不冲突。

## 验收标准

- [x] Plugin Manager 里打开本插件配置页，9 个参数全部可见可编辑
- [x] 表单初始值来自宿主当前配置（不是硬编码默认值）
- [x] 每个参数有 label 与一句说明，`notifyKinds` 是**复选框**多选（不用开关：开关表示
  「一个东西开或关」，一排开关读起来像七个独立开关，复选框才是「勾若干项」的语义）
- [x] `soundVolume` 是滑杆且显示当前数值
- [x] 「试听」按钮能直接听到当前选择的音效（不重启、不发通知）
- [x] 保存后配置写入 profile，且插件行为随之改变（实测立即生效）
- [~] 校验失败时字段标红并显示原因：**实现方式不同**。面板在输入层就夹住非法值
  （`summaryMaxChars` 最少 1、`minDurationMs` 最少 0、`soundVolume` 由滑杆限制在 0..1），
  正常操作下产生不了非法配置，所以没有做「红字报错」这一层。宿主的 schema 仍是最后一道闸：
  手改 YAML 写错值时插件装载直接 failed，诊断信息由 cordis 给出，形如
  `invalid config: - $.summaryMaxChars expected number >= 1 but got 0 (at summaryMaxChars)`
  （2026-11-27 实测 `summaryMaxChars: 0`，另验过 `minDurationMs: -1` / `soundVolume: 1.5` /
  `sound: yes` 都被拦下）。注意这个前缀是 cordis 的，不是本包 `resolveConfig` 的
  `配置校验失败：`：`apply()` 已经不再二次校验（见上文坑 2），那条路径只在单测里走。
- [x] 只在 `sound: whale` 时「试听」可用，其余档位置灰并说明原因
- [x] 三门禁全绿：`pnpm test`（102 通过）/ `pnpm typecheck` / `pnpm build`
- [x] 真机：装进 desktop profile 后，配置页能开、能改、能试听

## 依赖

- 组件来源：`dreamariner/dsh-ui-cell`（registry `dshVersion` = `0.2.2-rc.5`，与本仓 DSH 锚一致）
- 前置 issue：无（001 已完成）

## 进度日志

- 2026-11-27  jianan  查证 DSH 无 schema 自动渲染表单能力，定方案 A（手写组件）；
  组件选型确定用 dsh-ui-cell；issue 建档
- 2026-11-27  jianan  实现完成。真机上连踩四个坑，全部记在这里（都是「静默失败」型，
  不记下来下次还会踩）：

  1. **namespace 根本不出现**：宿主的 `settings.describe()` 会把插件 schema 过一遍
     `volatileForm()`，只保留标了 `meta.volatile` 的字段；九个字段一个都没标，整个
     namespace 被静默跳过（25 → 26 个 namespace 的差别）。修：九个字段全部
     `.volatile()`（官方 ui-chat / agent-loop / llm-pi-ai 都这么写）。
  2. **字段变成引用后插件装载失败**：`.volatile()` 让字段输出变成 `{ get() }`，
     而 `apply()` 里又调了一次 `resolveConfig()`，把引用当原始值校验 →
     「enabled: expected boolean but got [object Object]」→ fiber failed。
     修：cordis 在 apply 前已经用模块导出的 `Config` 校验并填过默认值，apply 不再二次校验；
     判定时用 `readConfig()` 每次拍平。
  3. **保存后要重启才生效**：配置在装载时读一次存起来。修：volatile 语义本来就是
     宿主原地刷新引用（loader 的 `_commitVolatile`），所以每次判定重读一遍即可，
     `enabled` 也不做装载期短路（关掉后再打开走同一条路径）。
  4. **配置面板完全不渲染**：`plugins.bundle.config` 插槽渲染时**不给 form prop**
     （只有 `plugins.row.config` 给）；更隐蔽的是 cordis 的 `inject` 是**白名单**，
     `slots` / `configForms` 没写进 inject 时 `ctx` 上就是 undefined，而
     `ctx.slots?.inject?.()` 的可选链把注册**静默吞掉**（插件照常工作、日志干净）。
     修：面板用 `configForms.get('dsh-notify')` 自己取表单。

     发版审查时又改了一次形态（2026-11-27 晚）：先写成顶层
     `inject = ['remote', 'slots', 'configForms']`，但那意味着宿主缺任一项时
     插件**整个不激活**、连通知都不发，用户还看不出原因。改为顶层只留 `remote`，
     配置界面走 `ctx.inject(['slots', 'configForms'], ...)`：回调里两者一定有值，
     最坏只是没有配置页。实测 `enabled=false` 时配置页照常可用（能重新打开通知）。

  另有两个「名字不是同一个」的坑，用常量固化：插槽 key 是**包名**
  `@dreamariner/dsh-notify`（`PluginManagerPage` 传 `pkg.name`），settings namespace
  是**条目 id** `dsh-notify`（patch 里 `- id:` 那一行）。

  实测证据（2026-11-27，desktop profile）：
  - `settings/describe` namespace 数 25 → 26，`dsh-notify` 出现，value/user/base 三层齐全
  - 界面把「最短耗时」改成 30000 并保存 → profile patch 落盘 `minDurationMs: 30000`，
    revision 0 → 1，**日志无新的「已装载」**（= 没重挂）
  - 随即跑一轮 10.3 秒的对话 → 日志记 `不通知（too-fast）`，**界面上的改动立即生效**
  - 「试听音效」点击后实测新建 1 个 AudioContext、8 个振荡器、13 个 gain
    （2 音 × 4 分音，与 sound.ts 设计一致）
  - 音效切到「静音」后试听按钮变灰，并显示「只有鲸鱼音能试听」

  **多选控件返工（同日）**：`notifyKinds` 起初用一排 switch 渲染，读起来像七个独立开关，
  改回 `checkbox`（dsh-ui-cell 的复制件，源出官方 `ui-primitives/Checkbox.tsx`）。顺带修了
  一处布局歧义：`Field` 的 description 渲染在 children 之后，说明文字夹在复选框组与
  下一项之间会被读成下一项的说明，改成并进标题行。
  另做了一次「只改一个字段」的干净验证：只勾「被中止」并保存 → 前后快照比对，
  **变化字段只有 `notifyKinds`**，其余八个字段一个都没动（`toOps` 只发有差异的字段）。

  **配置区边界（同日）**：插件详情页把「详细介绍」（README 全文）和配置区排在同一个
  32px 间距的列里（宿主 `PluginManagerPage.module.css` 的 `.detailSections`），中间没有
  任何分隔，README 最后一段下面直接接卡片，看不出「从这里开始才是能改的配置」。
  加了一条分割线 + 20px 的「配置」标题 + 一句定位说明（「上面是插件的说明文档，仅供阅读」）。
  分割线在调用处加重到 `border-l2` / 1px（复制件默认 `border-l3` / 0.5px 在这个底色上几乎
  看不见）；不改复制件本身，改了下次 `dsh-ui-cell add` 会被覆盖。

  回归护栏（`tests/client-boundary.spec.ts` + `tests/turn-watcher.spec.ts`）：
  九个字段都标了 volatile、`apply` 里不出现 `resolveConfig`、顶层 inject 含
  `slots`/`configForms`、插槽注册不走可选链、两个名字常量各自正确。
