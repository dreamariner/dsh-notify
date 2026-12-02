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
// ── 增益预算（2026-11-27 破音事故的结论，改之前必读）────────────────────
//
// 症状：起音那一下有「爆/破」声。根因不是音色，是**削波**。
// 四个分音（基频 + 二次 + 三次 + 低八度 sub）的幅度是 1 + 0.22 + 0.07 + 0.35 = 1.64，
// 四个正弦初相都是 0（同一次 start 启动），峰值必然是算术和。原始比例下：
//   · 单音（无重叠）峰值 1.22，已经超 0 dBFS
//   · 完整链路（含混响）最坏 1.22，扫 4 采样率 × 4 种子有 4/16 组合削波
//   · 削波集中在 0.033s（起音到达满包络）与 0.29s（第二音起来），正是听感的破音点
// 两级 2200Hz 低通救不了：峰值由基频与 sub 决定，都在通带内（1.463 → 1.4415）。
//
// 修法（三层，缺一不可）：
//   ① 分音归一化：每个幅度除以 PARTIAL_SUM，峰值恒 ≤ 1；
//   ② master 补偿 1.15：归一化后电平降到 -4.3dB，补回一部分（不能补满，原因见
//      MASTER_COMPENSATION 注释：混响湿路峰值随采样率波动，不可预测）；
//   ③ 软限幅器：干湿相加之后、destination 之前压住峰值（LIMIT_THRESHOLD）。
//
// 音量链：每音包络 × 分音归一化 × masterGain(soundVolume × 1.15) × 限幅 × 系统音量。
//
// ⚠ 测试只守「结尾别太轻」是不够的（当年 -23dB 那次），必须同时守「峰值别超 0 dBFS」。
//   sound.spec.ts 里有一条按采样率栅格化的峰值护栏，别删。

import type { SoundKind } from '../contract.ts'

export type { SoundKind }

/** 可选音效。 */
export const SOUND_KINDS: readonly SoundKind[] = ['none', 'system', 'whale']

/** 默认音量（0..1）。与配置 schema 的 `soundVolume` 默认值保持一致（0.5）。 */
export const DEFAULT_VOLUME = 0.5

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

/**
 * 四个分音的幅度之和。
 *
 * ⚠ 这个数字是**增益预算的起点**，不是随便一个常数（2026-11-27 破音事故）：
 * 四个正弦初相都是 0（同一次 start 启动），峰值必然是算术和 = 1.64。
 * 直接用原始比例时干路峰值 1.20 / 完整链路最坏 1.22，超过 0 dBFS 就是硬削波，
 * 听起来是「起音那一下爆一下」。所以每个分音都要除以它，保证峰值恒 ≤ 1。
 * 别把这里改回「不归一化、靠 master 压」，master 定标挡不住混响湿路的采样率波动
 * （详见 MASTER_COMPENSATION 的注释）。
 */
export const PARTIAL_SUM = 1 + SUB_LEVEL + SECOND_HARMONIC + THIRD_HARMONIC

/**
 * 归一化之后的 master 补偿。
 *
 * 归一化把峰值压到 1 以内，但整体电平也降到原来的 1/1.64（-4.3dB），会回到
 * 「听不见」的老问题。这个系数补回一部分响度。
 *
 * ⚠ 为什么不是 1.64（完全补偿）：混响湿路的峰值**不可预测**。IR 用固定种子的 LCG
 * 噪声生成，但 IR 长度随采样率变（44.1k→14112 样本 / 48k→15360），而 normalize
 * 按能量归一、不保证峰值有界。实测扫 4 个采样率 × 4 个种子，湿路峰值在 0.745~1.062
 * 之间波动，最坏 1.062。也就是说光调 master 永远无法保证安全，必须配软限幅器
 * （见 buildOutputChain 的 limiter）。1.15 是「补回大部分响度、让限幅器只在高潮
 * 瞬间轻推一下」的折中。
 */
export const MASTER_COMPENSATION = 1.15

/**
 * 软限幅阈值。到达 destination 之前把峰值压在这里以下，避免被浏览器硬削波。
 *
 * ⚠ -3.5 dBFS 是**真机实测标定**出来的，不是随手值（2026-11-28 发版审查）：
 * 限幅器有 3ms attack，第一个波峰到达时增益压缩还没完全跟上，会过冲阈值。
 * 离线静态曲线仿真预测 -1dBFS 阈值下峰值 0.892，但真机 OfflineAudioContext 渲染
 * 实测 1.0264——仿真与现实差了 0.14，只差 0.03 就又削波。扫 4 采样率 × 多组
 * (master, attack, threshold) 后，-3.5dBFS 是「四采样率全部安全 + RMS 最高」的
 * 组合（最坏 0.9696，RMS 0.2253）。改 master / attack / threshold 任何一个，
 * 都要重新走一遍这个实测流程，不能只信仿真。
 */
export const LIMIT_THRESHOLD = 10 ** (-3.5 / 20)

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

/** DynamicsCompressor 的形状（限幅器用）。 */
interface CompressorLike {
  threshold: AudioParamLike
  knee: AudioParamLike
  ratio: AudioParamLike
  attack: AudioParamLike
  release: AudioParamLike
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
  createDynamicsCompressor?: () => CompressorLike
  createBuffer?: (channels: number, length: number, sampleRate: number) => AudioBufferLike
}

/** AudioContext 构造器（浏览器全局；Electron 渲染进程里也有）。 */
type AudioContextCtor = new () => AudioContextLike

/**
 * 建输出链：masterGain → 低通 → 干路 / 混响湿路 → 限幅器 → destination。
 * @param ctx - AudioContext。
 * @param volume - 音量（0..1）。
 * @param baseTime - 排程起点。
 * @returns 所有音接入的 masterGain。
 */
function buildOutputChain(ctx: AudioContextLike, volume: number, baseTime: number): GainLike {
  const master = ctx.createGain()
  // master 乘上归一化补偿：分音已归一化，这里补回响度（见 MASTER_COMPENSATION）
  master.gain.setValueAtTime(clampVolume(volume) * MASTER_COMPENSATION, baseTime)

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

  // 干湿两路先汇到一个总线增益，再进限幅器。
  // 为什么需要总线：限幅必须作用在**两路相加之后**，分开限幅挡不住叠加产生的峰。
  //
  // ⚠ 接线纪律（2026-11-28 发版审查抓到的回归）：tail 必须先接 dry（0.82）与
  //   convolver→wet（0.18），由 dry/wet 汇入 bus；**绝不能把 tail 直接连到 bus**。
  //   直连等于干路衰减失效（输出 +1.7dB），dry 变成无输入的死节点，进限幅器的
  //   峰值比预算高约 20%，限幅器要在 3ms attack 内追 4.5dB，首峰可能仍过冲削波。
  //   fakeContext 的 connect 是无记录的空操作，单测抓不到这种错——所以下面有
  //   一条专门断言接线的测试（见 sound.spec.ts「输出链接线」一节）。
  const bus = ctx.createGain()
  bus.gain.setValueAtTime(1, baseTime)

  const dry = ctx.createGain()
  dry.gain.setValueAtTime(1 - REVERB_MIX, baseTime)
  ;(tail as { connect: (target: unknown) => void }).connect(dry)
  dry.connect(bus)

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
      wet.connect(bus)
    } catch { /* 混响失败不影响主音 */ }
  }

  // 限幅器：把峰值压在 LIMIT_THRESHOLD 以下，避免到达 destination 后被硬削波。
  //
  // 用 DynamicsCompressor 而不是 WaveShaper：前者是浏览器原生优化实现、无混叠；
  // 后者要自己给静态曲线，还得靠 oversample 防混叠，参数不当时自身就产生谐波。
  //
  // 参数取「近似砖墙」：ratio 20 接近硬限、knee 0 不做软拐点、attack 3ms 足够快
  // 但不会把起音削成方波、release 100ms 放掉。
  // threshold 为什么是 -3.5dBFS：attack 3ms 意味着首峰会过冲阈值（真机实测过冲
  // 约 0.45dB），阈值必须低到「过冲之后仍 < 1.0」，见 LIMIT_THRESHOLD 的注释。
  if (ctx.createDynamicsCompressor !== undefined) {
    try {
      const limiter = ctx.createDynamicsCompressor()
      limiter.threshold.setValueAtTime(20 * Math.log10(LIMIT_THRESHOLD), baseTime)
      limiter.knee.setValueAtTime(0, baseTime)
      limiter.ratio.setValueAtTime(20, baseTime)
      limiter.attack.setValueAtTime(0.003, baseTime)
      limiter.release.setValueAtTime(0.1, baseTime)
      bus.connect(limiter)
      limiter.connect(ctx.destination)
      return master
    } catch { /* 落到下面的直连 */ }
  }

  // 限幅器不可用的退路：直连 destination。
  // ⚠ 诚实记录：这条路上最坏情况（特定采样率 × IR 相位的湿路峰）仍可能轻微削波
  //   （实测无限幅时最坏 1.22）。归一化把「必然削波」修成了「罕见轻微削波」，但不归零。
  //   接受它而不是再压 master：现代浏览器（Electron / Chrome / Firefox / Safari）全都
  //   提供 DynamicsCompressor，这条路径实际只在单测注入时走到，为它牺牲响度不值得。
  bus.connect(ctx.destination)
  return master
}

/**
 * 在给定上下文上排布整段提示音。
 * @param ctx - 已创建的 AudioContext。
 * @param baseTime - 排程起点（通常是 ctx.currentTime）。
 * @param volume - 音量（0..1），缺省用 DEFAULT_VOLUME。
 */
export function scheduleWhale(ctx: AudioContextLike, baseTime: number, volume?: number): void {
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
    //
    // ⚠ 幅度全部除以 PARTIAL_SUM（=1.64）：四个正弦同相相加的峰值就是算术和，
    //   不归一化必然越过 0 dBFS 被硬削波（破音）。比例保持不变，音色不受影响。
    const partials: Array<{ freq: number; level: number }> = [
      { freq: voice.f0, level: 1 / PARTIAL_SUM },
      { freq: voice.f0 * 2, level: SECOND_HARMONIC / PARTIAL_SUM },
      { freq: voice.f0 * 3, level: THIRD_HARMONIC / PARTIAL_SUM },
      { freq: voice.f0 / 2, level: SUB_LEVEL / PARTIAL_SUM },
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
 *   （`system` 交给系统通知自带提示音）。
 * @param options - `volume`（0..1，缺省 1）；`factory` 用于单测注入。
 * @returns 是否真的排上了播放（false = 环境不支持或被浏览器策略挡住）。
 */
export function playSound(
  kind: SoundKind,
  options: { volume?: number; factory?: AudioContextCtor } = {},
): boolean {
  if (kind !== 'whale') return false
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
    scheduleWhale(ctx, ctx.currentTime + 0.01, options.volume)
    // 播完就关，避免每次通知都攒一个常驻 AudioContext（混响尾巴算进去）
    const lifetime = (soundDuration() + 0.6) * 1000
    setTimeout(() => { void ctx.close().catch(() => {}) }, lifetime)
    return true
  } catch {
    void ctx.close().catch(() => {})
    return false
  }
}
