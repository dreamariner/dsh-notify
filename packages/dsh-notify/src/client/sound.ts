// @dreamariner/dsh-notify :: 通知音效（client 半边）
//
// 为什么合成而不是放音频文件：DSH 的 package-asset 路由只服务图片
// （PACKAGE_ASSET_MEDIA_TYPES 只有 svg/png/webp/jpg/jpeg），音频没法作为
// 包内资源走 plugins/<pkg>/assets/ 那条路。Web Audio 实时合成零资源、零体积、
// 跨平台一致，且能精确控制音色。
//
// 音色目标：水下的鲸鱼泡泡声。四个设计决定：
//   ① 频段选在 380~700Hz（不是更低）：低频更「沉」，但等响曲线下低频的主观
//      响度衰减极快（200Hz 只有 1.5kHz 的八分之一），压到 180Hz 会直接听不见。
//      刺耳感来自 2~4kHz，400~700Hz 既饱满又不刺，是「听得清」和「不尖」的交点；
//   ② 三角波而非正弦：纯正弦没有泛音，低通滤波等于没滤。三角波带奇次泛音，
//      经低通削掉高频泛音后留下圆润的「闷」音色，这才有闷在水里的味道；
//   ③ 低通滤波放在 1800Hz：只削掉刺耳的高次泛音，保留 400~700Hz 的能量。
//      截止频率压太低（900Hz）会把基频泛音一起削掉，音量跟着塌；
//   ④ 鲸鱼尾音：4 声泡泡之后跟一声低沉、缓慢、先升后降的鲸鸣（约 0.36 秒），
//      音调虽然低但增益抬高补偿等响度衰减，只做记忆点，不抢泡泡的主角位。
//
// 音量链：每声的 peak × masterGain(volume) × 系统音量。volume 来自
// 配置项 soundVolume（0..1，默认 0.8），是插件这一层唯一可调的旋钮。
//
// 拆成两层便于单测：
//   · bubbleSchedule() / whaleVoice() 纯函数，给出音符参数（node 环境可测）
//   · playSound() 真正碰 AudioContext（浏览器里跑，注入工厂以便测试）

import type { SoundKind } from '../contract.ts'

export type { SoundKind }

export const SOUND_KINDS: readonly SoundKind[] = ['none', 'system', 'bubble']

/** 默认音量（0..1）。刻意给到 1.0：这是「最终乘数」，用户想小自己调。 */
export const DEFAULT_VOLUME = 1

/** 水声低通的截止频率（Hz）。只削刺耳的高次泛音，保住主体能量。 */
export const WATER_LOWPASS_HZ = 1800

/** 一个气泡的合成参数。 */
export interface BubbleVoice {
  /** 相对通知弹出的起始偏移（秒）。 */
  readonly at: number
  /** 持续时长（秒）。 */
  readonly duration: number
  /** 起始频率（Hz）。刻意压低，避免高频的尖锐感。 */
  readonly fromHz: number
  /** 结束频率（Hz），略高于起始值：气泡上浮的轻微上扬。 */
  readonly toHz: number
  /** 峰值增益（0..1），再乘 masterGain。 */
  readonly peak: number
}

/** 鲸鱼尾音的参数：先升后降的缓慢滑音。 */
export interface WhaleVoice {
  /** 相对通知弹出的起始偏移（秒）。 */
  readonly at: number
  /** 持续时长（秒）。 */
  readonly duration: number
  /** 起始频率（Hz）。 */
  readonly fromHz: number
  /** 中段最高频率（Hz）。 */
  readonly peakHz: number
  /** 收尾频率（Hz），回到低沉。 */
  readonly toHz: number
  /** 峰值增益（0..1）。低频等响度衰减大，抬到接近泡泡才听得见。 */
  readonly peak: number
}

/**
 * 四声泡泡的音符表。
 * 基频逐声微抬（气泡变小、音略高），间隔均匀，峰值略递减，
 * 整体压在低通之下，听感是一串闷在水里的咕嘟。
 * @returns 4 个气泡的合成参数，按时间升序。
 */
export function bubbleSchedule(): readonly BubbleVoice[] {
  return [
    { at: 0, duration: 0.15, fromHz: 380, toHz: 520, peak: 0.9 },
    { at: 0.16, duration: 0.14, fromHz: 430, toHz: 580, peak: 0.82 },
    { at: 0.31, duration: 0.13, fromHz: 480, toHz: 640, peak: 0.75 },
    { at: 0.45, duration: 0.12, fromHz: 530, toHz: 700, peak: 0.68 },
  ]
}

/**
 * 泡泡之后的那声鲸鸣。
 * 低沉（150→195→140Hz）、缓慢（0.36 秒）。低频在等响曲线上主观响度衰减很多，
 * 所以增益抬到和泡泡接近才听得见；它是「鲸鱼」的记忆点，不该只有泡泡的三成。
 * @returns 尾音参数。
 */
export function whaleVoice(): WhaleVoice {
  return { at: 0.6, duration: 0.36, fromHz: 150, peakHz: 195, toHz: 140, peak: 0.75 }
}

/**
 * 整段提示音的总时长（秒）。
 * @returns 鲸鸣结束的时刻。
 */
export function soundDuration(): number {
  const whale = whaleVoice()
  return whale.at + whale.duration
}

/**
 * 整段提示音的总时长（秒）。保留旧名，语义同 soundDuration。
 * @returns 鲸鸣结束的时刻。
 */
export function bubbleDuration(): number {
  return soundDuration()
}

/** 播放所需的最小 AudioContext 形状（只取本模块用到的成员）。 */
export interface AudioContextLike {
  readonly currentTime: number
  readonly state: string
  resume: () => Promise<void>
  createOscillator: () => OscillatorLike
  createGain: () => GainLike
  createBiquadFilter: () => BiquadFilterLike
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

interface BiquadFilterLike {
  type: string
  frequency: AudioParamLike
  Q: AudioParamLike
  connect: (target: unknown) => void
}

/** AudioContext 构造器（浏览器全局；Electron 渲染进程里也有）。 */
type AudioContextCtor = new () => AudioContextLike

/** 把音量夹到合法区间；非数字回落默认值。 */
export function clampVolume(volume: number | undefined): number {
  if (typeof volume !== 'number' || Number.isNaN(volume)) return DEFAULT_VOLUME
  return Math.min(1, Math.max(0, volume))
}

/** 一串音符共用的输出链：masterGain(音量) → 低通(水下感) → destination。 */
function buildOutputChain(ctx: AudioContextLike, volume: number, baseTime: number): GainLike {
  const master = ctx.createGain()
  master.gain.setValueAtTime(clampVolume(volume), baseTime)
  const water = ctx.createBiquadFilter()
  water.type = 'lowpass'
  water.frequency.setValueAtTime(WATER_LOWPASS_HZ, baseTime)
  // Q 略高于 0.707：截止点附近一点点谐振，听感更「水」，但不至于发闷
  water.Q.setValueAtTime(0.9, baseTime)
  master.connect(water)
  water.connect(ctx.destination)
  return master
}

/**
 * 在给定上下文上排布整段提示音（4 声泡泡 + 1 声鲸鸣）。
 * @param ctx - 已创建的 AudioContext。
 * @param baseTime - 排程起点（通常是 ctx.currentTime）。
 * @param volume - 音量（0..1），缺省用 DEFAULT_VOLUME。
 */
export function scheduleBubbles(ctx: AudioContextLike, baseTime: number, volume?: number): void {
  const master = buildOutputChain(ctx, clampVolume(volume), baseTime)

  for (const voice of bubbleSchedule()) {
    const start = baseTime + voice.at
    const end = start + voice.duration
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    // 三角波带奇次泛音：经低通削掉高频泛音后才有「闷在水里」的圆润感。
    // 纯正弦没有泛音，低通等于没滤，听起来是干的电子音。
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(voice.fromHz, start)
    // 轻微上行：气泡上浮的感觉，幅度刻意收窄（刺耳感来自大幅高频扫频）
    osc.frequency.exponentialRampToValueAtTime(voice.toHz, end)
    // 8ms 起音（比之前的 4ms 柔和），其余时间指数衰减（不能到 0）
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(voice.peak, start + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.0001, end)
    osc.connect(gain)
    gain.connect(master)
    osc.start(start)
    osc.stop(end + 0.01)
  }

  // 鲸鸣：缓慢起音、先升后降、音调极低
  const whale = whaleVoice()
  const whaleStart = baseTime + whale.at
  const whalePeak = whaleStart + whale.duration * 0.4
  const whaleEnd = whaleStart + whale.duration
  const whaleOsc = ctx.createOscillator()
  const whaleGain = ctx.createGain()
  // 鲸鸣用正弦：只要低沉纯净的「呜」，不要泛音
  whaleOsc.type = 'sine'
  whaleOsc.frequency.setValueAtTime(whale.fromHz, whaleStart)
  whaleOsc.frequency.exponentialRampToValueAtTime(whale.peakHz, whalePeak)
  whaleOsc.frequency.exponentialRampToValueAtTime(whale.toHz, whaleEnd)
  // 60ms 慢起音：鲸鸣要「浮出来」，不是「砸下来」
  whaleGain.gain.setValueAtTime(0.0001, whaleStart)
  whaleGain.gain.exponentialRampToValueAtTime(whale.peak, whaleStart + 0.06)
  whaleGain.gain.exponentialRampToValueAtTime(0.0001, whaleEnd)
  whaleOsc.connect(whaleGain)
  whaleGain.connect(master)
  whaleOsc.start(whaleStart)
  whaleOsc.stop(whaleEnd + 0.01)
}

/**
 * 按配置播放提示音。
 * @param kind - 要播放的音效；`none` / `system` 都不在本模块发声
 *   （`system` 交给系统通知自带的提示音）。
 * @param options - `volume`（0..1，缺省 0.8）；`factory` 用于单测注入。
 * @returns 是否真的排上了播放（false = 环境不支持或被浏览器策略挡住）。
 */
export function playSound(
  kind: SoundKind,
  options: { volume?: number; factory?: AudioContextCtor } = {},
): boolean {
  if (kind !== 'bubble') return false
  const Ctor = options.factory ?? (globalThis as { AudioContext?: AudioContextCtor }).AudioContext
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
    scheduleBubbles(ctx, ctx.currentTime + 0.01, options.volume)
    // 播完就关，避免每次通知都攒一个常驻 AudioContext
    const lifetime = (soundDuration() + 0.25) * 1000
    setTimeout(() => { void ctx.close().catch(() => {}) }, lifetime)
    return true
  } catch {
    void ctx.close().catch(() => {})
    return false
  }
}
