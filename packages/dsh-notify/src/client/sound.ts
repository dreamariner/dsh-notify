// @dreamariner/dsh-notify :: 通知音效（client 半边）
//
// 为什么合成而不是放音频文件：DSH 的 package-asset 路由只服务图片
// （PACKAGE_ASSET_MEDIA_TYPES 只有 svg/png/webp/jpg/jpeg），音频没法作为
// 包内资源走 plugins/<pkg>/assets/ 那条路。Web Audio 实时合成零资源、零体积、
// 跨平台一致，且能精确控制音色。
//
// 「小鱼吐泡泡」的声学特征：每个气泡是一声短促的**上行扫频**（气泡上升、
// 体积变小、共振频率升高），配指数衰减包络；几声错落叠在一起就是水里
// 咕嘟咕嘟的效果。这里合成 4 声，基频递增、间隔收窄，像一串泡泡往上冒。
//
// 拆成两层便于单测：
//   · bubbleSchedule() 纯函数，给出每个气泡的时刻与参数（node 环境可测）
//   · playSound() 真正碰 AudioContext（浏览器里跑，注入工厂以便测试）

import type { SoundKind } from '../contract.ts'

export type { SoundKind }

export const SOUND_KINDS: readonly SoundKind[] = ['none', 'system', 'bubble']

/** 一个气泡的合成参数。 */
export interface BubbleVoice {
  /** 相对通知弹出的起始偏移（秒）。 */
  readonly at: number
  /** 持续时长（秒）。 */
  readonly duration: number
  /** 起始频率（Hz）。 */
  readonly fromHz: number
  /** 结束频率（Hz），高于起始值 = 上行扫频，这是水泡声的关键。 */
  readonly toHz: number
  /** 峰值增益（0..1）。 */
  readonly peak: number
}

/**
 * 一声「吐泡泡」的音符表。
 * 基频逐声上抬、间隔逐声收窄，模拟一串气泡浮到水面；峰值增益略递减，
 * 避免最后一声盖住前一声。
 * @returns 4 个气泡的合成参数，按时间升序。
 */
export function bubbleSchedule(): readonly BubbleVoice[] {
  return [
    { at: 0, duration: 0.085, fromHz: 420, toHz: 900, peak: 0.26 },
    { at: 0.115, duration: 0.08, fromHz: 520, toHz: 1080, peak: 0.22 },
    { at: 0.215, duration: 0.075, fromHz: 640, toHz: 1280, peak: 0.19 },
    { at: 0.3, duration: 0.07, fromHz: 780, toHz: 1500, peak: 0.16 },
  ]
}

/** 播放一次的总时长（秒），给调用方判断是否还在响。 */
export function bubbleDuration(): number {
  const notes = bubbleSchedule()
  const last = notes[notes.length - 1]
  return last.at + last.duration
}

/** 播放所需的最小 AudioContext 形状（只取本模块用到的成员）。 */
export interface AudioContextLike {
  readonly currentTime: number
  readonly state: string
  resume: () => Promise<void>
  createOscillator: () => OscillatorLike
  createGain: () => GainLike
  destination: unknown
  close: () => Promise<void>
}

interface AudioParamLike {
  value: number
  setValueAtTime: (value: number, time: number) => void
  exponentialRampToValueAtTime: (value: number, time: number) => void
}

interface OscillatorLike {
  type: string
  frequency: AudioParamLike
  connect: (target: unknown) => void
  start: (time: number) => void
  stop: (time: number) => void
}

interface GainLike {
  gain: AudioParamLike
  connect: (target: unknown) => void
}

/** AudioContext 构造器（浏览器全局；Electron 渲染进程里也有）。 */
type AudioContextCtor = new () => AudioContextLike

/**
 * 在给定上下文上排布气泡声。
 * @param ctx - 已创建的 AudioContext。
 * @param baseTime - 排程起点（通常是 ctx.currentTime）。
 */
export function scheduleBubbles(ctx: AudioContextLike, baseTime: number): void {
  for (const voice of bubbleSchedule()) {
    const start = baseTime + voice.at
    const end = start + voice.duration
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(voice.fromHz, start)
    // 指数扫频 = 音高平滑上扬，听感像气泡浮起
    osc.frequency.exponentialRampToValueAtTime(voice.toHz, end)
    // 4ms 起音冲到峰值，其余时间指数衰减（不能到 0：exponentialRamp 不接受 0）
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(voice.peak, start + 0.004)
    gain.gain.exponentialRampToValueAtTime(0.0001, end)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(start)
    osc.stop(end + 0.01)
  }
}

/**
 * 按配置播放提示音。
 * @param kind - 要播放的音效；`none` / `system` 都不在本模块发声
 *   （`system` 交给系统通知自带的提示音）。
 * @param factory - AudioContext 构造器，缺省取全局 `AudioContext`；
 *   注入是为了单测。
 * @returns 是否真的排上了播放（false = 环境不支持或被浏览器策略挡住）。
 */
export function playSound(kind: SoundKind, factory?: AudioContextCtor): boolean {
  if (kind !== 'bubble') return false
  const Ctor = factory ?? (globalThis as { AudioContext?: AudioContextCtor }).AudioContext
  if (Ctor === undefined) return false
  let ctx: AudioContextLike
  try {
    ctx = new Ctor()
  } catch {
    return false
  }
  try {
    // 被自动播放策略挂起时尽量唤醒；唤醒失败也照样排程，恢复后仍会响
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
    scheduleBubbles(ctx, ctx.currentTime + 0.01)
    // 播完就关，避免每次通知都攒一个常驻 AudioContext
    const lifetime = (bubbleDuration() + 0.2) * 1000
    setTimeout(() => { void ctx.close().catch(() => {}) }, lifetime)
    return true
  } catch {
    void ctx.close().catch(() => {})
    return false
  }
}
