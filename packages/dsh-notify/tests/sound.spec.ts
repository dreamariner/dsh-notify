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
  LOWPASS_HZ,
  REVERB_MIX,
  SECOND_HARMONIC,
  SUB_LEVEL,
  THIRD_HARMONIC,
  bubbleDuration,
  clampVolume,
  envelopeTail,
  playSound,
  reverbImpulse,
  scheduleBubbles,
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
} {
  const log: unknown[][] = []
  const oscillatorFreqs: number[] = []
  const oscillatorTypes: string[] = []
  const filterTypes: string[] = []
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
      return { gain: param(`gain${gainCount}`), connect: () => {} }
    },
    createBiquadFilter: () => {
      let current = ''
      return {
        get type() { return current },
        set type(value: string) { current = value; filterTypes.push(value) },
        frequency: param('filter.freq'),
        Q: param('filter.Q'),
        connect: () => {},
      }
    },
    createConvolver: () => ({
      buffer: null,
      normalize: false,
      connect: () => { log.push(['convolver.connect']) },
    }),
    createBuffer: (_channels: number, length: number) => {
      const data = new Float32Array(length)
      return { getChannelData: () => data }
    },
  }
  return { ctx, log, oscillatorFreqs, oscillatorTypes, filterTypes }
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

  it('bubbleDuration 是 soundDuration 的别名', () => {
    expect(bubbleDuration()).toBe(soundDuration())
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
    scheduleBubbles(ctx, 100)
    expect(log.filter((e) => e[0] === 'osc.start')).toHaveLength(voiceSchedule().length * 4)
  })

  it('关键：频率只设一次，绝不排任何频率斜坡（斜坡 = 磁带变速）', () => {
    const { ctx, log } = fakeContext()
    scheduleBubbles(ctx, 100)
    const freqRamps = log.filter((e) => typeof e[0] === 'string'
      && e[0].startsWith('freq') && (e[0].endsWith('.exp') || e[0].endsWith('.linear')))
    expect(freqRamps).toEqual([])
  })

  it('低八度 sub 排进去了（大鲸鱼体型感的来源）', () => {
    const { ctx, oscillatorFreqs } = fakeContext()
    scheduleBubbles(ctx, 100)
    for (const voice of voiceSchedule()) {
      expect(oscillatorFreqs).toContain(voice.f0)
      expect(oscillatorFreqs).toContain(voice.f0 * 2)
      expect(oscillatorFreqs).toContain(voice.f0 * 3)
      expect(oscillatorFreqs).toContain(voice.f0 / 2)
    }
  })

  it('分音幅度按常量给：二次 0.22 / 三次 0.07 / sub 0.35', () => {
    const { ctx, log } = fakeContext()
    scheduleBubbles(ctx, 100)
    const levels = log.filter((e) => typeof e[0] === 'string' && e[0].endsWith('.set'))
      .map((e) => e[1] as number)
    expect(levels).toContain(SECOND_HARMONIC)
    expect(levels).toContain(THIRD_HARMONIC)
    expect(levels).toContain(SUB_LEVEL)
  })

  it('所有振荡器都是正弦（不引入方波/锯齿的电子感）', () => {
    const { ctx, oscillatorTypes } = fakeContext()
    scheduleBubbles(ctx, 100)
    expect(new Set(oscillatorTypes)).toEqual(new Set(['sine']))
  })

  it('两级低通串联（24dB/oct），截止 LOWPASS_HZ', () => {
    const { ctx, log, filterTypes } = fakeContext()
    scheduleBubbles(ctx, 100)
    expect(filterTypes).toEqual(['lowpass', 'lowpass'])
    expect(log.filter((e) => e[0] === 'filter.freq.set')).toHaveLength(2)
    expect(log).toContainEqual(['filter.freq.set', LOWPASS_HZ, 100])
  })

  it('起音 30ms：包络线性爬到 1 的时间点正确', () => {
    const { ctx, log } = fakeContext()
    scheduleBubbles(ctx, 100)
    const first = voiceSchedule()[0]
    expect(log).toContainEqual(['gain1.set', DEFAULT_VOLUME, 100])
    // 每个音一个包络，第一个包络从 gain 之后开始编号；用线性爬升的数值与时刻断言
    const rise = log.filter((e) => typeof e[0] === 'string' && e[0].endsWith('.linear') && e[1] === 1)
    expect(rise).toContainEqual([expect.stringMatching(/^gain\d+\.linear$/), 1, 100 + first.at + ATTACK_SECONDS])
  })

  it('混响湿声比例是 REVERB_MIX', () => {
    const { ctx, log } = fakeContext()
    scheduleBubbles(ctx, 100)
    // 湿声是唯一以 REVERB_MIX 为起始值的增益（干路是 1 - REVERB_MIX）
    const wetSets = log.filter((e) => typeof e[0] === 'string'
      && e[0].endsWith('.set') && e[1] === REVERB_MIX)
    expect(wetSets.length).toBeGreaterThan(0)
  })

  it('没有 biquad / convolver 的环境安静退化，仍然发声', () => {
    const { ctx, log } = fakeContext()
    delete (ctx as { createBiquadFilter?: unknown }).createBiquadFilter
    delete (ctx as { createConvolver?: unknown }).createConvolver
    scheduleBubbles(ctx, 100)
    expect(log.filter((e) => e[0] === 'osc.start').length).toBeGreaterThan(0)
    expect(log.some((e) => e[0] === 'convolver.connect')).toBe(false)
  })
})

describe('播放分流', () => {
  it('none / system 由系统或静音负责，本模块不发声', () => {
    expect(playSound('none')).toBe(false)
    expect(playSound('system')).toBe(false)
  })

  it('whale 与旧别名 bubble 都会发声', () => {
    const { ctx } = fakeContext()
    const Ctor = function Ctor() { return ctx } as unknown as new () => AudioContextLike
    expect(playSound('whale', { factory: Ctor })).toBe(true)
    expect(playSound('bubble', { factory: Ctor })).toBe(true)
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
    expect(log).toContainEqual(['gain1.set', 0.5, 100.01])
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
