// @dreamariner/dsh-notify 配置
// 校验语义：默认值填充 + 带路径的类型报错。schemastery 与宿主共享同一实例
// （peerDependencies 声明 + dev 精确钉版本），不要改成普通 dependency。
//
// ⚠ 九个字段全部标 .volatile()，这是插件详情页配置 UI 能工作的**前提**（issue 002）。
//   宿主的 settings.describe() 会把 schema 过一遍 volatileForm()：只保留标了
//   meta.volatile 的字段，一个都没有就直接把整个 namespace 跳过——面板拿不到 form，
//   表现为「配置页空白」，且宿主不报任何错。官方插件（ui-chat / agent-loop / llm-pi-ai）
//   都是这么标的。
//
//   volatile 的三个语义，改之前必须知道：
//   ① 字段输出变成稳定引用 Volatile<T>：取值得调 .get()，且快照是只读的；
//   ② 宿主热改配置时原地刷新快照、不重挂插件（loader 的 _commitVolatile），
//      所以保存后立刻生效，不用重启；
//   ③ 类型上要显式声明 Volatile<T>（见 NotifyConfig），否则 .get() 不存在。

import z from '@deepseek-ai/schemastery'
import type { SoundKind } from './contract.ts'

export type { SoundKind }

export const SOUND_KINDS: readonly SoundKind[] = ['none', 'system', 'whale']

/**
 * volatile 字段的稳定引用（结构化声明，不引 `@deepseek-ai/cosmokit`）。
 *
 * 本包不把 cosmokit 写进依赖表：它是 schemastery 的传递依赖，宿主进程里只有一份，
 * 加一条 dependency 反而可能装出第二份，导致 `isVolatile` 的 Symbol 协议跨 copy 失效。
 * 这里只要形状：`.get()` 返回只读快照（数组等会被深冻结成 readonly）。
 */
export interface VolatileLike<T> {
  /** @returns 当前快照（只读）。宿主热改配置后同一个引用会返回新快照。 */
  get(): T
}

/** 取 volatile 字段的值；普通值原样返回（兼容未标记 volatile 的形态与测试）。 */
export function unwrap<T>(value: VolatileLike<T> | T): T {
  return typeof (value as VolatileLike<T>)?.get === 'function' ? (value as VolatileLike<T>).get() : value as T
}

/** 把整个配置对象拍平成普通值（每个 volatile 字段调一次 get()）。 */
export function snapshot(value: RawConfig): ResolvedConfig {
  // 逐个字段取，不用泛型循环：字段类型不同，统一循环会把联合类型塞给 unwrap。
  const read = (field: VolatileLike<unknown> | unknown): unknown => unwrap(field as VolatileLike<unknown>)
  return {
    enabled: read(value.enabled) as boolean,
    notifyKinds: read(value.notifyKinds) as readonly string[],
    includeSubagents: read(value.includeSubagents) as boolean,
    minDurationMs: read(value.minDurationMs) as number,
    title: read(value.title) as string,
    showSummary: read(value.showSummary) as boolean,
    summaryMaxChars: read(value.summaryMaxChars) as number,
    sound: read(value.sound) as SoundKind,
    soundVolume: read(value.soundVolume) as number,
  }
}

/**
 * 普通值形态的配置（九个字段都是裸值，可变）。
 *
 * 这是**判定逻辑**消费的形状：`decideNotification()` 是纯函数，不该知道 volatile
 * 引用的存在。宿主解析出来的 {@link RawConfig} 要先经 {@link readConfig} 拍平。
 * 与 {@link ResolvedConfig} 的区别只在 readonly：那个是宿主深冻结的快照，
 * 这个是插件自己的普通副本。
 */
export interface NotifyConfig {
  /** 总开关。关掉后插件仍装载，但一条通知也不发。 */
  enabled: boolean
  /**
   * 哪些 turn/end 的 reason.kind 要通知。
   * 宿主可选值：completed / error / max-tokens / blocked / aborted /
   * interrupted / forked。默认只报 completed 与 error：aborted 是人自己按停的，
   * 报了反而吵。
   */
  notifyKinds: string[]
  /** 子代理会话（session.header.origin === 'subagent'）是否也通知。默认不通知，避免一轮里弹好几次。 */
  includeSubagents: boolean
  /** 回合最短耗时（毫秒）。低于阈值不通知：秒回的活不值得把人叫起来。下限 0。 */
  minDurationMs: number
  /** 通知标题。会话标题存在时拼在后面（标题 · 会话名）。 */
  title: string
  /** 正文是否带最后一条助手消息摘要。 */
  showSummary: boolean
  /** 摘要最大字数，超出截断。下限 1：0 会产出只剩省略号的正文。 */
  summaryMaxChars: number
  /**
   * 提示音。
   * · `none`：静音（系统通知也不响）
   * · `system`：只让系统通知自带提示音响（默认，最省事）
   * · `whale`：静音系统通知，改由客户端用 Web Audio 合成鲸鱼音
   *   （大六度上行 + 低八度 sub，中性、不强提示、不发闷）
   *
   * 合成而不是音频文件：DSH 的 package-asset 路由只服务图片，音频没法作为
   * 包内资源分发。
   */
  sound: SoundKind
  /**
   * 提示音音量（0..1），只对合成音效（`whale`）生效。
   * 是插件这一层的唯一音量旋钮，最终音量 = 本值 × 补偿系数 × 系统音量。
   * 默认 0.5：合成音归一化 + 补偿后峰值贴满刻度，满音量在多数环境偏响。
   */
  soundVolume: number
}

export const Config: z<RawConfig> = z.object({
  enabled: z.boolean().default(true).volatile(),
  notifyKinds: z.array(z.string()).default(['completed', 'error']).volatile(),
  includeSubagents: z.boolean().default(false).volatile(),
  minDurationMs: z.number().min(0).default(0).volatile(),
  title: z.string().default('DSH').volatile(),
  showSummary: z.boolean().default(true).volatile(),
  summaryMaxChars: z.number().min(1).default(120).volatile(),
  sound: z.union(SOUND_KINDS).default('whale').volatile(),
  soundVolume: z.number().min(0).max(1).default(0.5).volatile(),
}) as unknown as z<RawConfig>

/** 宿主深冻结后的快照形态：数组与对象都是 readonly。 */
export interface ResolvedConfig {
  readonly enabled: boolean
  readonly notifyKinds: readonly string[]
  readonly includeSubagents: boolean
  readonly minDurationMs: number
  readonly title: string
  readonly showSummary: boolean
  readonly summaryMaxChars: number
  readonly sound: SoundKind
  readonly soundVolume: number
}

/**
 * 宿主解析出来的配置：每个字段都是 volatile 稳定引用。
 *
 * 为什么类型要单独写：schemastery 的 `.volatile()` 在运行时把字段包成 `{ get() }`，
 * 但 `z<T>` 的泛型参数不会自动跟着变（官方插件也是用 `as` 桥接，见 agent-loop 的
 * `static Config: z<..., Config>`）。显式声明能让消费点忘记 `.get()` 时编译报错。
 */
export interface RawConfig {
  enabled: VolatileLike<boolean>
  notifyKinds: VolatileLike<readonly string[]>
  includeSubagents: VolatileLike<boolean>
  minDurationMs: VolatileLike<number>
  title: VolatileLike<string>
  showSummary: VolatileLike<boolean>
  summaryMaxChars: VolatileLike<number>
  sound: VolatileLike<SoundKind>
  soundVolume: VolatileLike<number>
}

/**
 * 读一次当前配置：把 volatile 引用拍平成判定逻辑要的普通值。
 *
 * ⚠ 每次判定都要重新调（很便宜）：这才是「保存即生效」的实现方式。
 * 不要在装载时读一次存起来，那样热改配置不会反映到行为上。
 * @param raw - 宿主传给 `apply()` 的已解析配置。
 * @returns 本次判定用的普通值副本（数组已解冻，可安全传出去）。
 */
export function readConfig(raw: RawConfig): NotifyConfig {
  const frozen = snapshot(raw)
  return { ...frozen, notifyKinds: [...frozen.notifyKinds] }
}

/** 已知键（schemastery 的 Schema 类型不暴露 properties，故显式列出）。 */
export const KNOWN_KEYS = [
  'enabled',
  'notifyKinds',
  'includeSubagents',
  'minDurationMs',
  'title',
  'showSummary',
  'summaryMaxChars',
  'sound',
  'soundVolume',
] as const

/** schemastery 标准校验的同步封装：默认值填充 + 带路径报错；不支持异步校验。 */
export function resolveConfig<T>(schema: z<T>, raw: unknown, plugin: string): T {
  const result = (schema as unknown as { '~standard': { validate: (v: unknown) => unknown } })['~standard'].validate(raw) as
    | { issues?: Array<{ path?: string[]; message: string }>; value?: T }
    | undefined
  if (result === undefined || result === null) throw new Error(`[${plugin}] 配置校验无返回`)
  if (typeof (result as { then?: unknown }).then === 'function') {
    throw new TypeError(`[${plugin}] 不支持异步配置校验`)
  }
  if (result.issues !== undefined && result.issues.length > 0) {
    const detail = result.issues.map((i) => `${(i.path ?? []).join('.') || '(root)'}: ${i.message}`).join('；')
    throw new Error(`[${plugin}] 配置校验失败：${detail}`)
  }
  return result.value as T
}

/** 解析原始输入，返回带 volatile 引用的配置（输入类型的 `as` 桥接见 {@link resolveConfig}）。 */
export function parseConfig(raw: unknown, plugin = 'dsh-notify'): RawConfig {
  return resolveConfig(Config as unknown as z<RawConfig>, raw, plugin)
}

/**
 * 校验 + 拍平：测试与内部一次性读取的便捷入口。
 *
 * 宿主的真实路径是「schema 校验一次得到 volatile 引用 → 每次判定调 readConfig」，
 * 这个函数把两步合在一起，给不需要验证热更新语义的场景用（主要是单测）。
 * @param raw - 待校验的原始配置。
 * @param plugin - 报错前缀里的插件名。
 * @returns 普通值形态的配置。
 */
export function resolveNotifyConfig(raw: unknown, plugin = 'dsh-notify'): NotifyConfig {
  return readConfig(resolveConfig(Config, raw, plugin))
}
