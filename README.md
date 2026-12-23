# dsh-notify

DeepSeek Harness 插件：**回合（turn）跑完时发一条系统通知**。

DSH 的对话跑完时人不在屏幕前就没有任何信号，只能一直盯屏。关掉窗口、切去干别的，
DSH 仍在后台跑，这种「活干完了但没人知道」的场景最需要通知。

通知由 DSH 自己发出：桌面端（Electron）弹出的横幅归属是 **DeepSeek Harness**，
点一下系统会激活应用，DSH Desktop 的窗口随即被拉到前台，并**切回这条通知对应的
那个会话**。

## 文档导航

- 当前状态与手册：[docs/wiki/index.md](docs/wiki/index.md)
- 需求与迭代跟踪：[docs/issues/AGENTS.md](docs/issues/AGENTS.md)

## 前提：系统通知权限

横幅由操作系统决定显不显示。**第一次用之前，先在系统设置里给 DSH 允许通知**：

- **macOS**：「系统设置 → 通知 → DeepSeek Harness」，允许通知（样式建议选「提醒」，
  横幅才会停留而不是一闪而过）；「专注模式 / 勿扰模式」开着时横幅会被静默。
- **Windows**：「设置 → 系统 → 通知」，允许应用通知；「专注助手（Win10）/
  勿扰模式（Win11）」开着时横幅进通知中心或不弹。

没打开时的症状很容易误判：插件日志照样记「已通知」，客户端也照样把通知交给了系统，
但横幅不出现。macOS 的系统日志里能看到该应用的通知被拒（`notificationsAllowed: false`）。
插件无权代开这个权限，也不该代改系统设置。

## 通知规则

一回合结束（`turn/end`）时按四道闸依次判断，任何一道不过就不发：

| 闸 | 默认 | 说明 |
|---|---|---|
| `enabled` | 开 | 总开关 |
| `notifyKinds` | `completed`、`error` | 回合结束原因。`aborted` 是人自己按停的，默认不报 |
| `includeSubagents` | 关 | 子代理会话默认不报，否则一轮里会弹好几次 |
| `minDurationMs` | 0 | 回合最短耗时，秒回的活不叫人 |

通知标题默认 `DSH`，会话有标题时拼成 `DSH · 会话名`；正文取最后一条助手消息的
摘要（默认最多 120 字），没有文本时按结束原因给一句兜底文案（如「回合已完成」）。

### 提示音

三档，配 `sound`：

| 值 | 效果 |
|---|---|
| `none` | 完全静音 |
| `system` | 系统通知自带的提示音，音色由系统通知设置决定 |
| `whale`（默认） | 关掉系统提示音，改由插件合成「鲸鱼」音 |

`whale` 是**实时合成**的，不带音频文件，总长约 0.86 秒（两个音）：

- **大六度上行**：D4 → B4。大六度开阔明亮但不带「判定感」（八度有强结论感，
  大三度偏高兴，小三度偏忧伤）；上行且全程不回落，所以是积极的。
- **低八度 sub**：每个音叠一个基频的一半（相对幅度 0.35）。人耳判音高靠基频、
  判「体型大小」靠低频能量，这是「大鲸鱼」的来源。
- **软起音 30ms**：几乎听不出起始瞬间，所以不强打扰。
- **24dB/oct 低通（2200Hz）**：削掉刺耳的高次泛音，留下温暖厚实的音色。
- **全程零滑音**：音高恒定，只在两个音之间瞬间跳变。做扫频 / 颤音会产生
  「磁带机变速」的听感，这一点有单测机械守护。
- **增益预算**：四个分音的幅度先归一化（除以 1.64）再进 master，峰值恒不超过
  满刻度；之后有一级软限幅器兜住混响湿路的峰值波动。这是为了修掉早期版本
  起音那一下的「爆音」：四分音同相相加曾达到 1.64 倍满刻度，被浏览器硬削波。
  详见 `src/client/sound.ts` 文件头的增益预算说明。

**音量**由 `soundVolume` 控制（0..1，默认 0.5）。这是插件这一层的唯一旋钮，
最终音量 = 本值 × 补偿系数 1.15 × 限幅 × 系统音量 × 通知设置里的音量。
补偿系数是归一化的必要补偿（不补会整体轻 4.3dB，回到「听不见」的老问题），
它不跟 `soundVolume` 联动，用户在配置页看到的百分比仍然是自己的音量。

为什么不用音频文件：DSH 的包内资源路由（`plugins/<包名>/assets/`）只服务图片
（svg / png / webp / jpg / jpeg），音频没有下发通道。Web Audio 合成零资源、
零体积，跨平台一致。

⚠ Web Audio 受浏览器的自动播放策略约束：页面还没发生过任何用户交互时，
`AudioContext` 可能处于 suspended 状态，此时那一轮可能听不到声音（插件会尝试
`resume()`，但策略由浏览器决定）。桌面端正常使用中通常已经点过界面，不受影响。

## 安装

**想用**（npm 装包）：

- desktop 应用：Plugin Manager → 「添加插件」→ 输入包名 **`@dreamariner/dsh-notify`**。
  装好后列表里显示为「**DSH 通知**」，详情页里的组件 id 是 **`dsh-notify`**
  （profile patch 与配置 namespace 用的就是它，见下面「配置」一节）
- headless 环境：`dsh plugin --profile <name> add @dreamariner/dsh-notify`

**想改**（本地源码态）：

```sh
pnpm install
pnpm profile:add          # link: 本仓 packages/dsh-notify 装进 ~/.dsh/profiles/desktop；缺依赖自动 install、装前自动构建
pnpm profile:add --remove # 反向卸载（含名单清理）
```

装完**重启 DSH 实例一次**生效。

## 配置

两条路，改的是同一份配置：

**① 可视界面（推荐）**：Plugin Manager → DSH 通知 → 详情页。九个参数直接点选、拖动、
输入，点保存**立即生效、不用重启**；音效可以当场试听（不用跑一轮回合）。

**② 手改 profile patch**（`~/.dsh/profiles/desktop/cordis.patch.yml`），
给本插件的 `config` 段。下面是**九个键都写全**的示例（值取默认值，`minDurationMs`
与 `sound` 换成非默认值演示）：

```yaml
- id: dsh-notify
  config:
    enabled: true
    notifyKinds: [completed, error]
    includeSubagents: false
    minDurationMs: 30000    # 非默认（默认 0）
    title: DSH
    showSummary: true
    summaryMaxChars: 120
    sound: system           # 非默认（默认 whale）
    soundVolume: 0.5
```

| 配置项 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `enabled` | boolean | `true` | 总开关。关掉后插件仍装载、通知流照挂，但不发通知；在配置页重新打开立即恢复，不用重启 |
| `notifyKinds` | string[] | `[completed, error]` | 报哪些结束原因。宿主可选值：`completed` / `error` / `max-tokens` / `blocked` / `aborted` / `interrupted` / `forked` |
| `includeSubagents` | boolean | `false` | 子代理会话是否也报 |
| `minDurationMs` | number | `0` | 回合最短耗时（毫秒） |
| `title` | string | `DSH` | 通知标题 |
| `showSummary` | boolean | `true` | 正文是否带助手消息摘要 |
| `summaryMaxChars` | number | `120` | 摘要最大字数（下限 1） |
| `sound` | `none` / `system` / `whale` | `whale` | 提示音。见下节 |
| `soundVolume` | number | `0.5` | 提示音音量（0..1），只对合成音效生效 |

### 只有一条路：客户端弹

通知由客户端半边（桌面端渲染进程 / 浏览器）用系统的 Notification API 弹。桌面端的
横幅归属是 DSH 本身，点一下能唤起 DSH Desktop 并切回对应的会话。

本插件**没有兜底通道**：客户端接不到（没有客户端接入通知流、headless、浏览器没给
通知权限）时，通知直接丢弃，日志里记一行「无人接收通知（没有客户端接入通知流），已
丢弃」。这样做的理由是宿主侧兜底无论怎么做，横幅归属都只能是别的进程（macOS 的
osascript 归属「脚本编辑器」，Windows 的 PowerShell 通知归属 PowerShell），与其弹一条
归属不对的，不如不弹。

## 已知限制

- **系统通知权限与专注模式（各平台都管这一层）**：横幅由系统决定显不显示，插件管不了；
  首次使用若没看到横幅，按上面「前提」一节去系统设置确认允许，并检查专注模式 /
  专注助手 / 勿扰模式有没有把它静默。
- **窗口关闭不影响通知**：DSH 的关闭动作是「隐藏窗口」，页面与 Host 继续运行
  （`apps/desktop/src/main.ts:1329` 的 `close` 事件被 `preventDefault` 后走
  `hideMainWindow`）。实测窗口隐藏期间通知照发、归属照旧、点它也能切回会话。只有整个
  DSH 退出（⌘Q 或 Windows 托盘退出）之后才没有通知。
- **浏览器端**：普通浏览器里通知权限默认是不给的（插件不主动弹权限框，避免打断正事），
  这种情况下没有通知。想在 web 模式用通知，先在浏览器里给该站点授权通知。
- **提示音三档**：`none` 静音、`system` 用系统提示音、`whale` 用插件合成的鲸鱼音。
  合成走 Web Audio，不是音频文件（包内资源路由只服务图片）。音量由 `soundVolume`（0..1）控制，最终音量还要乘系统音量。合成音效在
  页面尚无任何用户交互时可能被自动播放策略挡住，桌面端正常使用中不受影响。
- **web 模式（浏览器跑 DSH）**：能用，但与桌面端有三处差别：
  - 横幅归属是**浏览器**（Chrome / Edge / Safari 等按浏览器自身的通知实现），不是 DSH；点它唤起的是浏览器窗口，
    唤起 DSH Desktop 这件事在 web 模式下不存在（本来就没有 Desktop）。
  - 要先在浏览器里授权该站点的通知，否则不弹（授权后实测照弹，归属是浏览器）。
  - **多个标签页会各弹一条**：每个连着宿主的页面都收到同一条通知（实测两个标签页
    各弹一条）。
  - 点横幅切回会话在 web 模式下**照常成立**（实测：点完页面切到那个会话，对话区
    出现该会话内容）。
- **一个任务可能收两条**：派子代理那一轮结束弹一条，子代理跑完、父回合转述结果
  那轮又弹一条。嫌第二条吵就把 `minDurationMs` 调大（例如 30000，转述那种秒回会被
  滤掉）。
- **没有兜底通道**：客户端发不出去时就没有提醒（插件只有一条路，见上面「只有一条路」）。
- **跨平台现状**：主路（客户端弹通知）本身跨平台，macOS 与 Windows 的 DSH Desktop 都能用，
  代码不用改；差别只在系统侧要不要给应用发通知的授权（macOS 在「系统设置 → 通知」
  里放行，Windows 在「设置 → 系统 → 通知」里放行）。Linux 没有 DSH Desktop 发行版，
  通知还依赖 libnotify/dbus 通知守护进程。
- **启动时有一条无害告警**：web boot 控制台会出现 `web boot: warning: 1 entry did not
  activate @dreamariner/dsh-notify: import failed`，几十毫秒后插件照常激活
  （控制台随后有「客户端就绪」，宿主日志有「客户端已接入通知流」）。这是宿主启动检查
  与动态 client 插件异步装载的时序差，与本插件无关。

## 开发

```sh
pnpm install
pnpm test          # vitest run
pnpm typecheck     # tsc --noEmit
pnpm build         # 构建 host 半边 + client 半边 + wire 契约产物
pnpm dev           # watch 构建
pnpm dev:hmr       # host 半边热重载接线（client 半边重建即热替换）
```

DSH 实例管理（固定经这些命令启动，打包版才有 inspector）：

```sh
pnpm dsh:status    # 实例在跑与否 + 访问地址
pnpm dsh:start     # 启动（构建门失败会阻断启动）
pnpm dsh:restart   # 优雅停止后重启
pnpm dsh:stop
pnpm dsh:probe     # 连实例验证本插件装载且 active
```

真机验收（会真的发一条提示词到实例，跑一轮真实对话）：

```sh
pnpm verify:notify                 # 发默认提示词
pnpm verify:notify "你的提示词"     # 自定义
```

脚本跑完会打印插件日志里的通知记录，例如
`已通知：kind=completed 用时=5717ms 正文="收到"`。横幅只有人眼能确认，看一眼屏幕
才算验收通过。

## 日志

插件日志双写：console（进实例日志）与文件 `$DSH_HOME/logs/dsh-notify.log`（桌面端
宿主 logger 不可见，文件这份才看得到）。每次不通知也会记原因码：

```
2026-11-17T08:02:52 [info] 客户端已接入通知流（通知由客户端弹，归属是 DSH 本身）
2026-11-17T09:04:24 [info] 已通知：kind=completed 用时=2750ms 会话=session-9b7a4c37… 正文="收到"
2026-11-17T09:41:02 [info] 无人接收通知（没有客户端接入通知流），已丢弃：kind=completed 会话=session-… 正文="…"
```

客户端半边另在浏览器控制台自报（排查「点了没反应」时看它）：

```
[dsh-notify] 客户端就绪：已接入通知流
[dsh-notify] 已弹系统通知：DSH · 收到 · 会话=session-9b7a4c37…
[dsh-notify] 点横幅 → 已切回会话：session-9b7a4c37…
```

## 结构

```
packages/dsh-notify/
├── src/                            # 插件源码（host 半边 + client 半边）
│   ├── index.ts                    # 宿主半边：订阅会话事件 → 决策 → 推通知载荷
│   ├── config.ts                   # 配置 schema（九字段全 volatile）+ 校验 + readConfig 拍平
│   ├── turn-watcher.ts             # 通知决策纯逻辑（四道闸，可单测）
│   ├── session-state.ts            # 会话事件折叠纯逻辑（回合级状态每回合重置，可单测）
│   ├── notify-bus.ts               # 宿主侧通知总线（推给客户端；没人订阅就丢弃）
│   ├── runtime.ts                  # 宿主运行时共享状态（Remote 与 apply 之间交接配置和日志器）
│   ├── remote.ts                   # Typert wire 契约：通知流
│   ├── contract.ts                 # wire 契约类型（公开类型子路径 ./types）
│   ├── types.ts                    # ./types 子路径的类型转发壳
│   ├── logger.ts                   # 双写日志器（console + $DSH_HOME/logs/dsh-notify.log）
│   └── client/                     # 浏览器半边
│       ├── index.tsx               # 入口：接通知流 → 弹系统通知 → 点横幅切回会话；注册配置插槽
│       ├── config-panel.tsx        # 配置面板（9 个参数的表单 + 音效试听）
│       ├── ui-styles.ts            # 复制件样式注入（分块去重 + 引用计数，foundation 排第一）
│       ├── ui/                     # dsh-ui-cell 0.9.0 复制件（.dsh-ui-cell.json 记录版本）
│       │                           #   组件：button / card / checkbox / field / input / icon /
│       │                           #         select（自绘下拉）/ separator / slider / switch / tag
│       │                           #   行为件：focus / keyboard-composition / overlay-top-margin /
│       │                           #         anchored-position / dismiss-on-outside-pointer /
│       │                           #         pointer-grace / inject-cell-styles
│       ├── session-jump.ts         # 点横幅切会话的纯逻辑（可单测）
│       ├── notification-options.ts # 通知选项映射纯逻辑（sound → silent，可单测）
│       └── sound.ts                # 鲸鱼音效：Web Audio 合成（大六度上行 + 低八度 sub）
├── tests/                          # 单测与机械护栏（峰值 / 接线 / volatile / 依赖纪律 / 包形态…）
├── locale/                         # 插件元信息（en / zh）
├── cordis.patch.yml                # 自挂载声明（- insert: 把自己挂进插件树）
├── icon.svg                        # 插件图标（Plugin Manager 与 Settings 展示）
├── tsdown.host.config.ts           # host 段构建（先生成 wire 契约）
├── tsdown.client.config.ts         # client 段构建（内联当轮生成的契约；两段顺序不能反，见 AGENTS.md 红线）
├── tsdown.shared.ts                # 两段共享常量（EXTERNALS：宿主模块表供给清单）
└── tsdown.config.ts                # pnpm dev 的 watch 配置

packages/protocol/                  # wire 协议声明源（git 子模块，勿改内容）
scripts/                            # 仓根脚本：ensure-protocol（装协议依赖）/
                                    #   verify-notify（真机验收）/ preview-sound（离线渲染音效 WAV）
```

## 发布

```sh
pnpm --filter @dreamariner/dsh-notify publish
```

发新版流程：版本号按语义化版本推进，把 CHANGELOG.md 的「未发布」段落改成新版本号
并补齐条目，再跑上面的发布命令。`locale/*.json` 与 `icon.svg` 已是真实文案 / 原创图形
（0.1.0 前完成），后续如有改动保持真实即可（Plugin Manager 与 Settings 会展示它们）。
