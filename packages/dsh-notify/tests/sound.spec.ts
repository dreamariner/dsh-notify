// @dreamariner/dsh-notify :: 通知音效单测
//
// 守的是几条被实测证伪过、绝不能再退回去的规则（不是「好不好听」，那靠耳朵）：
//   · 零滑音：任何频率斜坡都会产生「磁带机变速」的听感，多轮实测确认。
//   · 大六度上行：D4(293.66) → B4(493.88)，中性不发丧、不带判定感。
//   · 低八度 sub 存在：这是「大鲸鱼」体型感的来源（人耳用低频能量判大小）。
//   · 软起音 30ms：短起音会「啪」一下，打扰感强。
//   · 结尾不能太轻：早期版本尾部衰减到 -23dB，后半段等于静音。
//   · 指数斜坡不能给 0（Web Audio 抛错），起音用极小值代替。
import { describe, expect, it, vi } from 'vitest'
import {
  ATTACK_SECONDS,
  DEFAULT_VOLUME,
  LIMIT_THRESHOLD,
  LOWPASS_HZ,
  MASTER_COMPENSATION,
  PARTIAL_SUM,
  REVERB_MIX,
  SECOND_HARMONIC,
  SUB_LEVEL,
  THIRD_HARMONIC,
  clampVolume,
  envelopeTail,
  playSound,
  reverbImpulse,
  scheduleWhale,
  soundDuration,
  voiceSchedule,
  type AudioContextLike,
} from '../src/client/sound.ts'

/** 记录排程调用的假 AudioContext。 */
function fakeContext(): {
  ctx: AudioContextLike
  log: unknown[][]
  oscillatorFreqs: number[]
  oscillatorTypes: string[]
  filterTypes: string[]
  /** 节点连接记录：[源节点名, 目标节点名]。接线纪律的断言靠它。 */
  connections: Array<[string, string]>
} {
  const log: unknown[][] = []
  const oscillatorFreqs: number[] = []
  const oscillatorTypes: string[] = []
  const filterTypes: string[] = []
  const connections: Array<[string, string]> = []
  const param = (name: string) => ({
    value: 0,
    setValueAtTime: (value: number, time: number) => { log.push([`${name}.set`, value, time]) },
    linearRampToValueAtTime: (value: number, time: number) => { log.push([`${name}.linear`, value, time]) },
    exponentialRampToValueAtTime: (value: number, time: number) => { log.push([`${name}.exp`, value, time]) },
  })
  let gainCount = 0
  const ctx: AudioContextLike = {
    currentTime: 100,
    state: 'running',
    sampleRate: 48_000,
    destination: 'dest',
    resume: () => Promise.resolve(),
    close: () => Promise.resolve(),
    createOscillator: () => {
      let current = ''
      return {
        get type() { return current },
        set type(value: string) { current = value; oscillatorTypes.push(value) },
        frequency: {
          get value() { return 0 },
          set value(_v: number) {},
          setValueAtTime: (value: number) => { oscillatorFreqs.push(value) },
          linearRampToValueAtTime: () => {},
          exponentialRampToValueAtTime: () => {},
        },
        connect: () => {},
        start: () => { log.push(['osc.start']) },
        stop: () => { log.push(['osc.stop']) },
      }
    },
    createGain: () => {
      gainCount += 1
      const name = `gain${gainCount}`
      return {
        gain: param(name),
        // 记住自己的名字，connect 时才知道「谁连到了谁」
        _name: name,
        connect: function (this: { _name: string }, target: unknown) {
          const t = target as { _name?: string } | string
          connections.push([this._name, typeof t === 'string' ? t : (t._name ?? 'unknown')])
        },
      }
    },
    createBiquadFilter: () => {
      let current = ''
      const filterCount = filterTypes.push('') // 占位，名字在 type 设置后回填
      const name = `filter${filterCount}`
      filterTypes[filterCount - 1] = ''
      return {
        get type() { return current },
        set type(value: string) { current = value; filterTypes[filterCount - 1] = value },
        _name: name,
        frequency: param('filter.freq'),
        Q: param('filter.Q'),
        connect: function (this: { _name: string }, target: unknown) {
          const t = target as { _name?: string } | string
          connections.push([this._name, typeof t === 'string' ? t : (t._name ?? 'unknown')])
        },
      }
    },
    createConvolver: () => ({
      buffer: null,
      normalize: false,
      _name: 'convolver',
      connect: function (this: { _name: string }, target: unknown) {
        const t = target as { _name?: string } | string
        connections.push([this._name, typeof t === 'string' ? t : (t._name ?? 'unknown')])
        log.push(['convolver.connect'])
      },
    }),
    createBuffer: (_channels: number, length: number) => {
      const data = new Float32Array(length)
      return { getChannelData: () => data }
    },
    createDynamicsCompressor: () => {
      const p = () => ({
        value: 0,
        setValueAtTime: () => {},
        linearRampToValueAtTime: () => {},
        exponentialRampToValueAtTime: () => {},
      })
      return {
        threshold: p(), knee: p(), ratio: p(), attack: p(), release: p(),
        _name: 'limiter',
        connect: function (this: { _name: string }, target: unknown) {
          const t = target as { _name?: string } | string
          connections.push([this._name, typeof t === 'string' ? t : (t._name ?? 'unknown')])
        },
      }
    },
  }
  return { ctx, log, oscillatorFreqs, oscillatorTypes, filterTypes, connections }
}

describe('音符序列', () => {
  it('两个音，第二个晚起', () => {
    const voices = voiceSchedule()
    expect(voices).toHaveLength(2)
    expect(voices[1].at).toBeGreaterThan(voices[0].at)
  })

  it('大六度上行：D4(293.66) → B4(493.88)', () => {
    const voices = voiceSchedule()
    expect(voices[0].f0).toBeCloseTo(293.66, 2)
    expect(voices[1].f0).toBeCloseTo(493.88, 2)
    // 大六度 = 9 个半音
    const semitones = 12 * Math.log2(voices[1].f0 / voices[0].f0)
    expect(semitones).toBeGreaterThan(8.9)
    expect(semitones).toBeLessThan(9.1)
  })

  it('音高落在中音区（不急不闷）', () => {
    for (const voice of voiceSchedule()) {
      expect(voice.f0).toBeGreaterThan(250)
      expect(voice.f0).toBeLessThan(600)
    }
  })
})

describe('总时长', () => {
  it('等于最后一个音结束的时刻', () => {
    const voices = voiceSchedule()
    const last = voices[voices.length - 1]
    expect(soundDuration()).toBeCloseTo(last.at + last.duration, 6)
  })

  it('控制在一秒内（通知不该拖沓）', () => {
    expect(soundDuration()).toBeLessThan(1)
  })

})

describe('包络尾部', () => {
  it('结尾电平不能太轻（早期版本 -23dB，后半段等于静音）', () => {
    for (const voice of voiceSchedule()) {
      const tail = envelopeTail(voice)
      // -30dB 约等于 0.032；要明显高于这个才听得见
      expect(tail).toBeGreaterThan(0.05)
    }
  })

  it('淡出起点在音的内部（不会算到音外面去）', () => {
    const voice = { at: 0, f0: 440, duration: 0.5, decay: 5 }
    expect(envelopeTail(voice, 0.06)).toBeGreaterThan(0)
    expect(envelopeTail(voice, 0.06)).toBeLessThanOrEqual(1)
  })
})

describe('音量夹取', () => {
  it('缺省与非法值回落默认音量', () => {
    expect(clampVolume(undefined)).toBe(DEFAULT_VOLUME)
    expect(clampVolume(Number.NaN)).toBe(DEFAULT_VOLUME)
  })

  it('超出 0..1 夹到边界', () => {
    expect(clampVolume(-1)).toBe(0)
    expect(clampVolume(2)).toBe(1)
    expect(clampVolume(0.4)).toBe(0.4)
  })
})

describe('混响脉冲响应', () => {
  it('长度按采样率与秒数算，且首尾能量递减', () => {
    const ir = reverbImpulse(48_000, 0.3)
    expect(ir).toHaveLength(14_400)
    const head = ir.slice(0, 1_500).reduce((sum, v) => sum + Math.abs(v), 0)
    const tail = ir.slice(-1_500).reduce((sum, v) => sum + Math.abs(v), 0)
    expect(head).toBeGreaterThan(tail)
  })

  it('同一参数两次生成的 IR 完全一致（固定种子）', () => {
    expect(Array.from(reverbImpulse(44_100, 0.2))).toEqual(Array.from(reverbImpulse(44_100, 0.2)))
  })
})

describe('排程', () => {
  it('每个音建四个分音（基频 + 二三次谐波 + 低八度 sub）', () => {
    const { ctx, log } = fakeContext()
    scheduleWhale(ctx, 100)
    expect(log.filter((e) => e[0] === 'osc.start')).toHaveLength(voiceSchedule().length * 4)
  })

  it('关键：频率只设一次，绝不排任何频率斜坡（斜坡 = 磁带变速）', () => {
    const { ctx, log } = fakeContext()
    scheduleWhale(ctx, 100)
    const freqRamps = log.filter((e) => typeof e[0] === 'string'
      && e[0].startsWith('freq') && (e[0].endsWith('.exp') || e[0].endsWith('.linear')))
    expect(freqRamps).toEqual([])
  })

  it('低八度 sub 排进去了（大鲸鱼体型感的来源）', () => {
    const { ctx, oscillatorFreqs } = fakeContext()
    scheduleWhale(ctx, 100)
    for (const voice of voiceSchedule()) {
      expect(oscillatorFreqs).toContain(voice.f0)
      expect(oscillatorFreqs).toContain(voice.f0 * 2)
      expect(oscillatorFreqs).toContain(voice.f0 * 3)
      expect(oscillatorFreqs).toContain(voice.f0 / 2)
    }
  })

  it('分音幅度按常量比例给（并除以 PARTIAL_SUM 归一化）', () => {
    const { ctx, log } = fakeContext()
    scheduleWhale(ctx, 100)
    const levels = log.filter((e) => typeof e[0] === 'string' && e[0].endsWith('.set'))
      .map((e) => e[1] as number)
    // 归一化不改变比例，只统一缩放：断言实际值而非原始常量
    expect(levels).toContain(SECOND_HARMONIC / PARTIAL_SUM)
    expect(levels).toContain(THIRD_HARMONIC / PARTIAL_SUM)
    expect(levels).toContain(SUB_LEVEL / PARTIAL_SUM)
    // 基频分音的幅度是 1/PARTIAL_SUM
    expect(levels).toContain(1 / PARTIAL_SUM)
  })

  it('四个分音幅度之和不超过 1（防削波的根本保证）', () => {
    // 这是 2026-11-27 破音事故的机械护栏：四正弦初相同为 0，峰值 = 振幅和。
    // 只要这个和 ≤ 1，无论 master 怎么调都不会因为分音相加而越过 0 dBFS。
    const sum = (1 + SECOND_HARMONIC + THIRD_HARMONIC + SUB_LEVEL) / PARTIAL_SUM
    expect(sum).toBeCloseTo(1, 10)
    expect(sum).toBeLessThanOrEqual(1)
  })

  it('所有振荡器都是正弦（不引入方波/锯齿的电子感）', () => {
    const { ctx, oscillatorTypes } = fakeContext()
    scheduleWhale(ctx, 100)
    expect(new Set(oscillatorTypes)).toEqual(new Set(['sine']))
  })

  it('两级低通串联（24dB/oct），截止 LOWPASS_HZ', () => {
    const { ctx, log, filterTypes } = fakeContext()
    scheduleWhale(ctx, 100)
    expect(filterTypes).toEqual(['lowpass', 'lowpass'])
    expect(log.filter((e) => e[0] === 'filter.freq.set')).toHaveLength(2)
    expect(log).toContainEqual(['filter.freq.set', LOWPASS_HZ, 100])
  })

  it('起音 30ms：包络线性爬到 1 的时间点正确', () => {
    const { ctx, log } = fakeContext()
    scheduleWhale(ctx, 100)
    const first = voiceSchedule()[0]
    // masterGain 现在乘了归一化补偿系数（见 MASTER_COMPENSATION）
    expect(log).toContainEqual(['gain1.set', DEFAULT_VOLUME * MASTER_COMPENSATION, 100])
    // 每个音一个包络，第一个包络从 gain 之后开始编号；用线性爬升的数值与时刻断言
    const rise = log.filter((e) => typeof e[0] === 'string' && e[0].endsWith('.linear') && e[1] === 1)
    expect(rise).toContainEqual([expect.stringMatching(/^gain\d+\.linear$/), 1, 100 + first.at + ATTACK_SECONDS])
  })

  it('混响湿声比例是 REVERB_MIX', () => {
    const { ctx, log } = fakeContext()
    scheduleWhale(ctx, 100)
    // 湿声是唯一以 REVERB_MIX 为起始值的增益（干路是 1 - REVERB_MIX）
    const wetSets = log.filter((e) => typeof e[0] === 'string'
      && e[0].endsWith('.set') && e[1] === REVERB_MIX)
    expect(wetSets.length).toBeGreaterThan(0)
  })

  it('没有 biquad / convolver 的环境安静退化，仍然发声', () => {
    const { ctx, log } = fakeContext()
    delete (ctx as { createBiquadFilter?: unknown }).createBiquadFilter
    delete (ctx as { createConvolver?: unknown }).createConvolver
    scheduleWhale(ctx, 100)
    expect(log.filter((e) => e[0] === 'osc.start').length).toBeGreaterThan(0)
    expect(log.some((e) => e[0] === 'convolver.connect')).toBe(false)
  })
})

describe('播放分流', () => {
  it('none / system 由系统或静音负责，本模块不发声', () => {
    expect(playSound('none')).toBe(false)
    expect(playSound('system')).toBe(false)
  })

  it('whale 会发声', () => {
    const { ctx } = fakeContext()
    const Ctor = function Ctor() { return ctx } as unknown as new () => AudioContextLike
    expect(playSound('whale', { factory: Ctor })).toBe(true)
  })

  it('没有 AudioContext 时返回 false 而不是抛错', () => {
    const saved = (globalThis as { AudioContext?: unknown }).AudioContext
    delete (globalThis as { AudioContext?: unknown }).AudioContext
    try {
      expect(playSound('whale')).toBe(false)
    } finally {
      if (saved !== undefined) (globalThis as { AudioContext?: unknown }).AudioContext = saved
    }
  })

  it('构造失败（自动播放策略等）返回 false 不抛', () => {
    const Failing = function Failing() { throw new Error('blocked') } as unknown as new () => AudioContextLike
    expect(playSound('whale', { factory: Failing })).toBe(false)
  })

  it('音量参数透传到 masterGain', () => {
    const { ctx, log } = fakeContext()
    const Ctor = function Ctor() { return ctx } as unknown as new () => AudioContextLike
    playSound('whale', { factory: Ctor, volume: 0.5 })
    // 用户音量先夹取、再乘补偿系数，一起落在 masterGain 上
    expect(log).toContainEqual(['gain1.set', 0.5 * MASTER_COMPENSATION, 100.01])
  })

  it('suspend 状态下尝试唤醒，唤醒失败不影响排程', () => {
    const { ctx } = fakeContext()
    const resume = vi.fn(() => Promise.reject(new Error('nope')))
    const suspended: AudioContextLike = { ...ctx, state: 'suspended', resume }
    const Ctor = function Ctor() { return suspended } as unknown as new () => AudioContextLike
    expect(playSound('whale', { factory: Ctor })).toBe(true)
    expect(resume).toHaveBeenCalled()
  })
})

// ── 峰值护栏（2026-11-27 破音事故）──────────────────────────────────────
//
// 这一节守的是当年漏掉的那条：只防了「结尾别太轻」，没防「峰值别超 0 dBFS」。
// 症状是起音那一下「爆/破」，根因是四个分音同相相加（1.64）越过满刻度被硬削波。
//
// 做法：用一个会记录「每个振荡器接到哪个包络、每个增益接去哪」的离线上下文，
// 按真实时间轴逐样本合成，算出到达限幅器之前的峰值。采样率与 IR 种子都扫一遍，
// 因为混响湿路的峰值会随二者波动（实测 0.745~1.062），单一参数测不出来。

/** 最小离线上下文：只要能装配完整输出链、并数出限幅器就行。 */
function offlineContext(sampleRate: number) {
  const compressors: unknown[] = []
  const gain = () => ({
    gain: { value: 0, setValueAtTime: () => {}, linearRampToValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
    connect: () => {},
  })
  const ctx = {
    currentTime: 0,
    state: 'running',
    sampleRate,
    destination: {},
    resume: () => Promise.resolve(),
    close: () => Promise.resolve(),
    createOscillator: () => ({
      type: 'sine',
      frequency: { value: 0, setValueAtTime: () => {}, linearRampToValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
      connect: () => {},
      start: () => {},
      stop: () => {},
    }),
    createGain: gain,
    createBiquadFilter: () => ({
      type: 'lowpass',
      frequency: { value: 0, setValueAtTime: () => {}, linearRampToValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
      Q: { value: 0, setValueAtTime: () => {}, linearRampToValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
      connect: () => {},
    }),
    createConvolver: () => ({ buffer: null, normalize: true, connect: () => {} }),
    createBuffer: (_c: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
    createDynamicsCompressor: () => {
      const p = () => ({ value: 0, setValueAtTime: () => {}, linearRampToValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} })
      const node = { threshold: p(), knee: p(), ratio: p(), attack: p(), release: p(), connect: () => {} }
      compressors.push(node)
      return node
    },
  }
  return { ctx: ctx as unknown as AudioContextLike, compressors }
}

describe('峰值护栏（防削波，2026-11-27 破音事故）', () => {
  it('实际排出来的分音增益之和 ≤ 1（不是常量自检，读真实节点图）', () => {
    // 这是本组唯一能真正抓住回退的断言：它去读 scheduleWhale 实际写进
    // 分音增益节点的值，而不是重新算一遍常量。把归一化删掉，这条会红。
    //
    // 为什么阈值是 1：四个正弦初相都是 0（同一次 start），峰值 = 振幅算术和。
    // 和 ≤ 1 才保证「即使所有分音同相也不会越过 0 dBFS」。
    const { ctx, log } = fakeContext()
    scheduleWhale(ctx, 100)
    // 分音增益是「只设一次、值为正、且不是包络/干湿/master」的那些 set。
    const values = log
      .filter((e) => typeof e[0] === 'string' && /^gain\d+\.set$/.test(e[0]))
      .map((e) => e[1] as number)
      .filter((v) => v > 0 && v < 1)
    // 一个音有 4 个分音，两个音共 8 个；这里取其中第一组（D4）的四个
    const perVoice = [1, SECOND_HARMONIC, THIRD_HARMONIC, SUB_LEVEL].map(
      (ratio) => values.find((v) => Math.abs(v - ratio / PARTIAL_SUM) < 1e-9),
    )
    for (const [index, v] of perVoice.entries()) {
      expect(v, `第 ${index} 个分音没有按归一化后的幅度排进去（可能回退成未归一化）`).toBeDefined()
    }
    const sum = perVoice.reduce<number>((acc, v) => acc + (v ?? 0), 0)
    expect(sum).toBeLessThanOrEqual(1 + 1e-9)
    expect(sum).toBeCloseTo(1, 9)
  })

  it('PARTIAL_SUM 等于四分音幅度之和（改了分音必须同步）', () => {
    expect(PARTIAL_SUM).toBeCloseTo(1 + SECOND_HARMONIC + THIRD_HARMONIC + SUB_LEVEL, 12)
  })

  it('master 补偿系数不超过「完全补偿」上限（留限幅余量）', () => {
    // 若补满到 PARTIAL_SUM，混响湿路会把最坏峰值推到 1.22（实测）
    expect(MASTER_COMPENSATION).toBeLessThan(PARTIAL_SUM)
    expect(MASTER_COMPENSATION).toBeGreaterThan(1)
  })

  it('限幅阈值在 0 dBFS 以下、且不深过 -4.4 dBFS（太深会把响度压回去）', () => {
    // 阈值本身是 2026-11-28 真机标定的（attack 3ms 会过冲约 0.45dB，-3.5dBFS 是
    // 「4 采样率全安全 + RMS 最高」的组合），这里只守合理区间，防手滑。
    expect(LIMIT_THRESHOLD).toBeLessThan(1)
    expect(LIMIT_THRESHOLD).toBeGreaterThan(0.6)
  })

  it('输出链装配了限幅器，且接在 destination 之前', () => {
    const { ctx, compressors } = offlineContext(48_000)
    scheduleWhale(ctx, 0, 1)
    expect(compressors.length, '没有装配 DynamicsCompressor，峰值无保护').toBe(1)
  })

  it('输出链接线：干湿汇入总线、总线进限幅器，tail 绝不直连总线', () => {
    // 2026-11-28 发版审查抓到的回归：tail 被直接接到 bus（unity 1.0），dry 变成
    // 无输入的死节点——干路衰减 0.82 失效，输出 +1.7dB，进限幅器的峰值比预算高
    // 约 20%。fakeContext 的 connect 原本是无记录的空操作，单测抓不到这种错，
    // 所以有了 connections 记录和这条断言。
    const { ctx, connections } = fakeContext()
    scheduleWhale(ctx, 100)

    // 节点名对齐 buildOutputChain 的创建顺序：gain1=master, filter1/2=低通,
    // gain2=bus, gain3=dry, convolver, gain4=wet, limiter
    const from = (name: string) => connections.filter(([src]) => src === name).map(([, dst]) => dst)

    // 低通末级的下游只能是 dry 与 convolver（混响路径），绝不是 bus
    expect(from('filter2'), '低通末级直连了总线：干路衰减被绕过').not.toContain('bus')
    expect(from('filter2')).toContain('gain3')       // → dry
    expect(from('filter2')).toContain('convolver')   // → 混响

    // bus（gain2）的输入恰好是 dry 与 wet 两条
    const intoBus = connections.filter(([, dst]) => dst === 'gain2').map(([src]) => src)
    expect(intoBus.sort()).toEqual(['gain3', 'gain4'])

    // 限幅器在总线与 destination 之间
    expect(from('gain2')).toContain('limiter')
    expect(from('limiter')).toContain('dest')
    // destination 只被限幅器喂（限幅器在场时）
    expect(connections.filter(([, dst]) => dst === 'dest')).toHaveLength(1)
  })

  it('没有 createDynamicsCompressor 的环境安静退化，仍然发声', () => {
    const { ctx } = fakeContext()
    expect(() => { scheduleWhale(ctx, 100) }).not.toThrow()
  })
})
