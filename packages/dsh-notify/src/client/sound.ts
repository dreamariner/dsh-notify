// @dreamariner/dsh-notify :: 通知音效（client 半边）
//
// 为什么合成而不是放音频文件：DSH 的 package-asset 路由只服务图片
// （PACKAGE_ASSET_MEDIA_TYPES 只有 svg/png/webp/jpg/jpeg），音频没法作为
// 包内资源走 plugins/<pkg>/assets/ 那条路。Web Audio 实时合成零资源、零体积。
//
// ── 这个音效是怎么定下来的（留档，避免以后又改回错路）──────────────────
//
// 设计目标：有辨识度、中性、不强提示、不带负面情绪、贴合 DeepSeek 的大鲸鱼形象。
// 对应的声学决定：
//   · 大六度（D4 → B4）上行。大六度开阔明亮但不带「判定感」（八度有结论感，
//     大三度偏「高兴」，小三度偏「忧伤」）；上行 = 积极，且全程不回落。
//   · 低八度 sub（f0/2，比例 0.35）。人耳用低频能量判断「体型大小」，这是「大鲸鱼」
//     的来源；判音高靠基频，判大小靠低频。
//   · 起音 30ms（平滑 S 形）。软起音几乎察觉不到起始瞬间，所以不强打扰。
//   · 24dB/oct 低通（2200Hz）。削掉刺耳的高次谐波，留下温暖厚实的音色。
//   · 全程零滑音。音高恒定，只在两个音之间瞬间跳变。
//
// ⚠ 零滑音是硬约束，不是偏好：做扫频 / 颤音 / 音高包络会直接产生「磁带机变速」
//   的听感（多轮实测确认）。tests/sound.spec.ts 里有机械护栏禁止排频率斜坡。
//
// ⚠ 尾巴长度也要守住：衰减率按「结尾停在 -26dB 左右」定，再留 60ms 淡出。
//   衰减太慢会让后半段等于静音（早期版本 1.18s 里有 0.4s 听不见），太急会截断感。
//
// 音量链：每音包络 × masterGain(volume) × 系统音量。volume 来自配置项
// soundVolume（0..1，默认 1）。

import type { SoundKind } from '../contract.ts'

export type { SoundKind }

/** 可选音效。`bubble` 是早期名字，保留为别名（映射到 whale），避免旧配置校验失败。 */
export const SOUND_KINDS: readonly SoundKind[] = ['none', 'system', 'whale', 'bubble']

/** 默认音量（0..1）。这是最终的乘数，用户想小自己调。 */
export const DEFAULT_VOLUME = 1

/** 起音时长（秒）。30ms 的平滑起音：几乎听不出起始瞬间。 */
export const ATTACK_SECONDS = 0.03

/** 低通截止频率（Hz）。两级二阶串联 = 24dB/oct，削刺耳泛音但不发闷。 */
export const LOWPASS_HZ = 2200

/** 混响湿声比例。0.18 给空间感，再高会糊掉两个音的边界。 */
export const REVERB_MIX = 0.18

/** 低八度 sub 相对幅度。「大鲸鱼」的体型感来自这里。 */
export const SUB_LEVEL = 0.35

/** 二次谐波相对幅度。纯正弦太细，0.22 让音色变暖。 */
export const SECOND_HARMONIC = 0.22

/** 三次谐波相对幅度。只加一点点，避免变亮变电子。 */
export const THIRD_HARMONIC = 0.07

/** 一个音的合成参数。 */
export interface Voice {
  /** 相对通知弹出的起始偏移（秒）。 */
  readonly at: number
  /** 基频（Hz）。全程恒定，不滑动。 */
  readonly f0: number
  /** 时长（秒）。 */
  readonly duration: number
  /** 指数衰减速率（每秒）。按结尾电平反推，见 envelopeTail()。 */
  readonly decay: number
}

/**
 * 两个音的序列：D4 → B4（大六度上行）。
 * @returns 2 个音，第二个音略晚起、更长尾。
 */
export function voiceSchedule(): readonly Voice[] {
  return [
    { at: 0, f0: 293.66, duration: 0.46, decay: 5.8 },
    { at: 0.26, f0: 493.88, duration: 0.6, decay: 5 },
  ]
}

/**
 * 音效本体总时长（秒）：最后一个音结束的时刻，不含混响尾巴。
 * @returns 0.86 秒。
 */
export function soundDuration(): number {
  const voices = voiceSchedule()
  const last = voices[voices.length - 1]
  return last.at + last.duration
}

/** 旧名保留，语义同 soundDuration。 */
export function bubbleDuration(): number {
  return soundDuration()
}

/**
 * 一个音在淡出起点处的电平（指数衰减到该点，之后线性降到 0）。
 * @param voice - 音的合成参数。
 * @param fadeSeconds - 末尾淡出时长（秒）。
 * @returns 0..1 的电平。
 */
export function envelopeTail(voice: Voice, fadeSeconds = 0.06): number {
  const fadeStart = Math.max(0, voice.duration - fadeSeconds)
  return Math.exp(-voice.decay * fadeStart)
}

/** 把音量夹到合法区间；非数字回落默认值。 */
export function clampVolume(volume: number | undefined): number {
  if (typeof volume !== 'number' || Number.isNaN(volume)) return DEFAULT_VOLUME
  return Math.min(1, Math.max(0, volume))
}

/**
 * 生成混响脉冲响应：指数衰减噪声，低通后作为 convolver 的 IR。
 * 固定种子，保证每次构建的 IR 一致（听感不漂移，便于排查）。
 * @param sampleRate - 采样率。
 * @param seconds - 混响长度（秒）。0.32 够给空间感，再长会把两个音糊在一起。
 * @returns 单声道 IR 采样。
 */
export function reverbImpulse(sampleRate: number, seconds = 0.32): Float32Array {
  const n = Math.max(1, Math.floor(sampleRate * seconds))
  const out = new Float32Array(n)
  let seed = 0x7a3c1
  let lp = 0
  const a = Math.exp((-2 * Math.PI * 1800) / sampleRate)
  for (let i = 0; i < n; i += 1) {
    seed = (seed * 1664525 + 1013904223) >>> 0
    const white = (seed / 0xffffffff) * 2 - 1
    lp = a * lp + (1 - a) * white
    out[i] = lp * Math.exp(-(i / sampleRate) * 11)
  }
  return out
}

// ── Web Audio 最小形状（只取本模块用到的成员，便于单测注入）─────────────

interface AudioParamLike {
  value: number
  setValueAtTime: (value: number, time: number) => void
  linearRampToValueAtTime: (value: number, time: number) => void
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

interface AudioBufferLike {
  getChannelData: (channel: number) => Float32Array
}

interface ConvolverLike {
  buffer: AudioBufferLike | null
  normalize: boolean
  connect: (target: unknown) => void
}

/** 播放所需的最小 AudioContext 形状。convolver / buffer / biquad 可缺省。 */
export interface AudioContextLike {
  readonly currentTime: number
  readonly state: string
  readonly sampleRate: number
  readonly destination: unknown
  resume: () => Promise<void>
  close: () => Promise<void>
  createOscillator: () => OscillatorLike
  createGain: () => GainLike
  createBiquadFilter?: () => BiquadFilterLike
  createConvolver?: () => ConvolverLike
  createBuffer?: (channels: number, length: number, sampleRate: number) => AudioBufferLike
}

/** AudioContext 构造器（浏览器全局；Electron 渲染进程里也有）。 */
type AudioContextCtor = new () => AudioContextLike

/**
 * 建输出链：masterGain → 低通 → 干路 / 混响湿路 → destination。
 * @param ctx - AudioContext。
 * @param volume - 音量（0..1）。
 * @param baseTime - 排程起点。
 * @returns 所有音接入的 masterGain。
 */
function buildOutputChain(ctx: AudioContextLike, volume: number, baseTime: number): GainLike {
  const master = ctx.createGain()
  master.gain.setValueAtTime(clampVolume(volume), baseTime)

  // 24dB/oct 低通：两级二阶串联。环境没有 biquad 时安静跳过，主音照发。
  let tail: unknown = master
  if (ctx.createBiquadFilter !== undefined) {
    for (let stage = 0; stage < 2; stage += 1) {
      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.setValueAtTime(LOWPASS_HZ, baseTime)
      // Q 取 0.707：两级都按 Butterworth 串联，通带平坦、无谐振峰
      filter.Q.setValueAtTime(0.707, baseTime)
      ;(tail as { connect: (target: unknown) => void }).connect(filter)
      tail = filter
    }
  }

  const dry = ctx.createGain()
  dry.gain.setValueAtTime(1 - REVERB_MIX, baseTime)
  ;(tail as { connect: (target: unknown) => void }).connect(dry)
  dry.connect(ctx.destination)

  if (ctx.createConvolver !== undefined && ctx.createBuffer !== undefined) {
    try {
      const impulse = reverbImpulse(ctx.sampleRate)
      const buffer = ctx.createBuffer(1, impulse.length, ctx.sampleRate)
      buffer.getChannelData(0).set(impulse)
      const convolver = ctx.createConvolver()
      convolver.buffer = buffer
      convolver.normalize = true
      const wet = ctx.createGain()
      wet.gain.setValueAtTime(REVERB_MIX, baseTime)
      ;(tail as { connect: (target: unknown) => void }).connect(convolver)
      convolver.connect(wet)
      wet.connect(ctx.destination)
    } catch { /* 混响失败不影响主音 */ }
  }

  return master
}

/**
 * 在给定上下文上排布整段提示音。
 * @param ctx - 已创建的 AudioContext。
 * @param baseTime - 排程起点（通常是 ctx.currentTime）。
 * @param volume - 音量（0..1），缺省用 DEFAULT_VOLUME。
 */
export function scheduleBubbles(ctx: AudioContextLike, baseTime: number, volume?: number): void {
  const master = buildOutputChain(ctx, clampVolume(volume), baseTime)

  for (const voice of voiceSchedule()) {
    const start = baseTime + voice.at
    const attackEnd = start + ATTACK_SECONDS
    const fadeStart = start + Math.max(ATTACK_SECONDS, voice.duration - 0.06)
    const end = start + voice.duration

    const envelope = ctx.createGain()
    envelope.gain.setValueAtTime(0.0001, start)
    envelope.gain.linearRampToValueAtTime(1, attackEnd)
    envelope.gain.exponentialRampToValueAtTime(Math.max(0.0001, envelopeTail(voice)), fadeStart)
    // 末尾线性降到 0，避免突然截断产生「咔」声
    envelope.gain.linearRampToValueAtTime(0, end)
    envelope.connect(master)

    // 四个分音：基频 + 二次 + 三次谐波 + 低八度 sub。
    // 频率全部只设一次（零滑音），靠各自的固定增益混合出音色。
    const partials: Array<{ freq: number; level: number }> = [
      { freq: voice.f0, level: 1 },
      { freq: voice.f0 * 2, level: SECOND_HARMONIC },
      { freq: voice.f0 * 3, level: THIRD_HARMONIC },
      { freq: voice.f0 / 2, level: SUB_LEVEL },
    ]
    for (const partial of partials) {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(partial.freq, start)
      const gain = ctx.createGain()
      gain.gain.setValueAtTime(partial.level, start)
      osc.connect(gain)
      gain.connect(envelope)
      osc.start(start)
      osc.stop(end + 0.02)
    }
  }
}

/**
 * 按配置播放提示音。
 * @param kind - 要播放的音效；`none` / `system` 都不在本模块发声
 *   （`system` 交给系统通知自带提示音）；`bubble` 是 `whale` 的旧别名。
 * @param options - `volume`（0..1，缺省 1）；`factory` 用于单测注入。
 * @returns 是否真的排上了播放（false = 环境不支持或被浏览器策略挡住）。
 */
export function playSound(
  kind: SoundKind,
  options: { volume?: number; factory?: AudioContextCtor } = {},
): boolean {
  if (kind !== 'whale' && kind !== 'bubble') return false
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
    // 播完就关，避免每次通知都攒一个常驻 AudioContext（混响尾巴算进去）
    const lifetime = (soundDuration() + 0.6) * 1000
    setTimeout(() => { void ctx.close().catch(() => {}) }, lifetime)
    return true
  } catch {
    void ctx.close().catch(() => {})
    return false
  }
}
