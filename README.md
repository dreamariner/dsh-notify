# dsh-notify

DeepSeek Harness 插件：**回合（turn）跑完时发一条系统通知**。

DSH 的对话跑完时人不在屏幕前就没有任何信号，只能一直盯屏。macOS 上关掉窗口 DSH
仍在后台跑，这种「活干完了但没人知道」的场景最需要通知。

通知由 DSH 自己发出：桌面端（Electron）弹出的横幅归属是 **DeepSeek Harness**，
点一下 macOS 会激活应用，DSH Desktop 的窗口随即被拉到前台，并**切回这条通知对应的
那个会话**。

## 前提：macOS 通知权限

横幅由 macOS 决定显不显示。**第一次用之前，先在「系统设置 → 通知 → DeepSeek
Harness」里把通知打开**（允许通知，样式选「提醒」）。

没打开时的症状很容易误判：插件日志照样记「已通知」，客户端也照样把通知交给了系统，
但横幅不出现。系统日志里能看到该应用的通知被拒（`notificationsAllowed: false`）。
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
| `system`（默认） | 系统通知自带的提示音，音色由系统通知设置决定 |
| `bubble` | 关掉系统提示音，改由插件合成「水下鲸鱼泡泡」声 |

`bubble` 是**实时合成**的，不带音频文件，总长约 0.96 秒，四声泡泡加一声鲸鸣：

- **四声泡泡**：基频 380→530Hz（逐声微抬），每声上行扫频到 520→700Hz，
  间隔 0.16 秒。这个区间是「听得清」与「不刺耳」的交点：刺耳感来自 2~4kHz，
  而 400Hz 以下在等响曲线上主观响度衰减极快（200Hz 只有 1.5kHz 的八分之一），
  压太低会直接听不见。
- **一声鲸鸣**：泡泡之后跟一声 150→195→140Hz 的低沉滑音，0.36 秒。低频段
  等响度衰减大，所以增益抬到和泡泡接近才听得见。
- **水下感来自「泛音 + 低通」两步**：气泡用三角波（带奇次泛音），整条音轨再过
  1800Hz 低通（Q=0.9），只削掉刺耳的高次泛音、保住 400~700Hz 的主体能量。
  纯正弦没有泛音，低通滤不到东西，听起来是干的电子音。

**音量**由 `soundVolume` 控制（0..1，默认 1）。这是插件这一层的唯一旋钮，
最终音量 = 本值 × 系统音量 × 通知设置里的音量。默认给满是刻意的：低频段在小
音量下主观响度掉得快，留"安全余量"的结果就是听不见。

为什么不用音频文件：DSH 的包内资源路由（`plugins/<包名>/assets/`）只服务图片
（svg / png / webp / jpg / jpeg），音频没有下发通道。Web Audio 合成零资源、
零体积，跨平台一致。

⚠ Web Audio 受浏览器的自动播放策略约束：页面还没发生过任何用户交互时，
`AudioContext` 可能处于 suspended 状态，此时那一轮可能听不到声音（插件会尝试
`resume()`，但策略由浏览器决定）。桌面端正常使用中通常已经点过界面，不受影响。

## 安装

**想用**（npm 发布后）：

- desktop 应用：Plugin Manager 里直接装
- headless 环境：`dsh plugin --profile <name> add @dreamariner/dsh-notify`

**想改**（本地源码态）：

```sh
pnpm install
pnpm profile:add          # link: 本仓 packages/dsh-notify 装进 ~/.dsh/profiles/desktop；缺依赖自动 install、装前自动构建
pnpm profile:add --remove # 反向卸载（含名单清理）
```

装完**重启 DSH 实例一次**生效。

## 配置

插件配置写在 profile 的 patch 里（`~/.dsh/profiles/desktop/cordis.patch.yml`），
给本插件的 `config` 段：

```yaml
- id: dsh-notify
  config:
    enabled: true
    notifyKinds: [completed, error, max-tokens]
    includeSubagents: false
    minDurationMs: 30000
    title: DSH
    showSummary: true
    summaryMaxChars: 120
    sound: bubble
    soundVolume: 1
```

| 配置项 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `enabled` | boolean | `true` | 总开关，关掉后插件仍装载但不发通知 |
| `notifyKinds` | string[] | `[completed, error]` | 报哪些结束原因。宿主可选值：`completed` / `error` / `max-tokens` / `blocked` / `aborted` / `interrupted` / `forked` |
| `includeSubagents` | boolean | `false` | 子代理会话是否也报 |
| `minDurationMs` | number | `0` | 回合最短耗时（毫秒） |
| `title` | string | `DSH` | 通知标题 |
| `showSummary` | boolean | `true` | 正文是否带助手消息摘要 |
| `summaryMaxChars` | number | `120` | 摘要最大字数（下限 1） |
| `sound` | `none` / `system` / `bubble` | `system` | 提示音。见下节 |
| `soundVolume` | number | `1` | 提示音音量（0..1），只对 `bubble` 生效 |

### 只有一条路：客户端弹

通知由客户端半边（桌面端渲染进程 / 浏览器）用系统的 Notification API 弹。桌面端的
横幅归属是 DSH 本身，点一下能唤起 DSH Desktop 并切回对应的会话。

本插件**没有兜底通道**：客户端接不到（没有客户端接入通知流、headless、浏览器没给
通知权限）时，通知直接丢弃，日志里记一行「无人接收通知（没有客户端接入通知流），已
丢弃」。这样做的理由是兜底那条的归属只能是别的应用（macOS 的 osascript 归属「脚本
编辑器」，点它唤起的是脚本编辑器），与其弹一条归属不对的，不如不弹。

## 已知限制

- **macOS 通知权限与专注模式**：横幅由系统决定显不显示，插件管不了这一层；首次使用
  若没看到横幅，去「系统设置 → 通知」确认允许（见上面的「前提」）。
- **窗口关闭不影响通知**：DSH 的关闭动作是「隐藏窗口」，页面与 Host 继续运行
  （`apps/desktop/src/main.ts:1329` 的 `close` 事件被 `preventDefault` 后走
  `hideMainWindow`）。实测窗口隐藏期间通知照发、归属照旧、点它也能切回会话。只有整个
  DSH 退出（⌘Q 或 Windows 托盘退出）之后才没有通知。
- **浏览器端**：普通浏览器里通知权限默认是不给的（插件不主动弹权限框，避免打断正事），
  这种情况下没有通知。想在 web 模式用通知，先在浏览器里给该站点授权通知。
- **提示音三档**：`sound: none` 静音、`system` 用系统提示音、`bubble` 用插件合成的
  水下鲸鱼泡泡声（走 Web Audio，不是音频文件；包内资源路由只服务图片）。音量由
  `soundVolume`（0..1）控制，最终音量还要乘系统音量。`bubble` 在页面尚无任何用户
  交互时可能被自动播放策略挡住，桌面端正常使用中不受影响。
- **web 模式（浏览器跑 DSH）**：能用，但与桌面端有三处差别：
  - 横幅归属是**浏览器**（Chrome / Safari），不是 DSH；点它唤起的是浏览器窗口，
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
  代码不用改；差别只在系统侧要不要给应用发通知的授权（macOS 要在「系统设置 → 通知」
  里放行）。Linux 没有 DSH Desktop 发行版，通知还依赖 libnotify/dbus 通知守护进程。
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
  src/index.ts         宿主半边：订阅会话事件 → 决策 → 推通知载荷
  src/turn-watcher.ts  通知决策纯逻辑（四道闸，可单测）
  src/session-state.ts 会话事件折叠纯逻辑（回合级状态每回合重置，可单测）
  src/notify-bus.ts    宿主侧通知总线（推给客户端；没人订阅就丢弃）
  src/remote.ts        Typert wire 契约：通知流
  src/contract.ts      wire 契约类型（公开类型子路径 ./types）
  src/client/index.tsx 客户端半边：接通知流 → 弹系统通知 → 点横幅切回会话
  src/client/session-jump.ts  点横幅切会话的纯逻辑（可单测）
  src/client/notification-options.ts  通知选项映射纯逻辑（sound → silent，可单测）
  src/client/sound.ts  水泡音效：Web Audio 合成（音符表纯函数 + 可注入播放器）
  tsdown.host.config.ts / tsdown.client.config.ts  两段构建（host 段先生成 wire 契约，
                        client 段再内联它，顺序不能反，见 AGENTS.md 红线）
packages/protocol/     wire 协议声明源（git 子模块）
```

## 发布

```sh
pnpm --filter @dreamariner/dsh-notify publish
```

发布前检查：`locale/*.json` 的 `meta.title` / `meta.description` 换成真实文案、
`icon.svg` 换成原创图形（Plugin Manager 与 Settings 会展示它们）。
