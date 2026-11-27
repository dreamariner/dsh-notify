// @dreamariner/dsh-notify :: 水泡音效单测
//
// 守三层：
//   · 音符表（bubbleSchedule / whaleVoice）：低频、轻扫频、鲸鸣先升后降
//   · 排程（scheduleBubbles）：低通滤波接在 destination 前、音量进 masterGain、
//     4 声泡泡 + 1 声鲸鸣各建振荡器
//   · 播放分流（playSound）：三档分流、环境不支持不抛、音量夹取
import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_VOLUME,
  WATER_LOWPASS_HZ,
  bubbleDuration,
  bubbleSchedule,
  clampVolume,
  playSound,
  scheduleBubbles,
  soundDuration,
  whaleVoice,
  type AudioContextLike,
} from '../src/client/sound.ts'

/** 记录所有排程调用的假 AudioContext。 */
function fakeContext(): { ctx: AudioContextLike; log: unknown[][]; types: string[] } {
  const log: unknown[][] = []
  const types: string[] = []
  const param = (name: string) => ({
    value: 0,
    setValueAtTime: (value: number, time: number) => { log.push([`${name}.set`, value, time]) },
    exponentialRampToValueAtTime: (value: number, time: number) => { log.push([`${name}.ramp`, value, time]) },
  })
  let gainCount = 0
  const ctx: AudioContextLike = {
    currentTime: 100,
    state: 'running',
    resume: () => Promise.resolve(),
    createOscillator: () => {
      const osc = {
        _type: '',
        get type() { return this._type },
        set type(value: string) { this._type = value; types.push(value) },
        frequency: param('freq'),
        connect: () => {},
        start: (time: number) => { log.push(['osc.start', time]) },
        stop: (time: number) => { log.push(['osc.stop', time]) },
      }
      return osc as never
    },
    createGain: () => {
      gainCount += 1
      return { gain: param(`gain${gainCount}`), connect: () => {} }
    },
    createBiquadFilter: () => ({
      type: '',
      frequency: param('filter.freq'),
      Q: param('filter.Q'),
      connect: () => {},
    }),
    destination: 'dest',
    close: () => Promise.resolve(),
  }
  return { ctx, log, types }
}

describe('气泡音符表', () => {
  it('4 声气泡，按时间升序', () => {
    const notes = bubbleSchedule()
    expect(notes).toHaveLength(4)
    for (let i = 1; i < notes.length; i += 1) {
      expect(notes[i].at).toBeGreaterThan(notes[i - 1].at)
    }
  })

  it('基频落在「听得清又不刺耳」的区间（400~800Hz，不是低频听不见、也不是高频的嘀）', () => {
    for (const note of bubbleSchedule()) {
      // 下限：低于 400Hz 时等响度衰减太快，200Hz 只有 1.5kHz 的八分之一响度
      expect(note.fromHz).toBeGreaterThanOrEqual(350)
      // 上限：刺耳感来自 2~4kHz，基频与扫频终点都要明显低于它
      expect(note.toHz).toBeLessThan(800)
    }
  })

  it('扫频幅度收窄（终点最多比起始高 45%，大幅高频扫频是刺耳感来源）', () => {
    for (const note of bubbleSchedule()) {
      expect(note.toHz / note.fromHz).toBeLessThanOrEqual(1.45)
      expect(note.toHz).toBeGreaterThan(note.fromHz)
    }
  })

  it('基频逐声微抬（气泡越小、音略高），峰值逐声递减', () => {
    const notes = bubbleSchedule()
    for (let i = 1; i < notes.length; i += 1) {
      expect(notes[i].fromHz).toBeGreaterThan(notes[i - 1].fromHz)
      expect(notes[i].peak).toBeLessThan(notes[i - 1].peak)
    }
  })
})

describe('鲸鱼尾音', () => {
  it('低沉、缓慢、先升后降：起点与终点都低于峰值，且收尾回落到起点附近', () => {
    const whale = whaleVoice()
    expect(whale.fromHz).toBeLessThan(250)
    expect(whale.peakHz).toBeGreaterThan(whale.fromHz)
    expect(whale.toHz).toBeLessThan(whale.peakHz)
    expect(whale.duration).toBeGreaterThan(0.25)
  })

  it('鲸鸣增益接近泡泡（低频等响度衰减大，按泡泡三成给会听不见）', () => {
    const whale = whaleVoice()
    const quietestBubble = Math.min(...bubbleSchedule().map((note) => note.peak))
    expect(whale.peak).toBeGreaterThanOrEqual(quietestBubble * 0.9)
  })

  it('排在最后一个气泡之后（不叠在一起糊掉）', () => {
    const lastBubble = bubbleSchedule()[bubbleSchedule().length - 1]
    expect(whaleVoice().at).toBeGreaterThan(lastBubble.at + lastBubble.duration)
  })
})

describe('总时长', () => {
  it('等于鲸鸣结束的时刻', () => {
    const whale = whaleVoice()
    expect(soundDuration()).toBeCloseTo(whale.at + whale.duration, 6)
  })

  it('bubbleDuration 是 soundDuration 的别名（旧名保留）', () => {
    expect(bubbleDuration()).toBe(soundDuration())
  })
})

describe('音量夹取', () => {
  it('缺省与非法值回落默认音量', () => {
    expect(clampVolume(undefined)).toBe(DEFAULT_VOLUME)
    expect(clampVolume(Number.NaN)).toBe(DEFAULT_VOLUME)
  })

  it('超出 0..1 的值被夹到边界', () => {
    expect(clampVolume(-1)).toBe(0)
    expect(clampVolume(2)).toBe(1)
    expect(clampVolume(0.35)).toBe(0.35)
  })
})

describe('水泡排程', () => {
  it('4 声泡泡 + 1 声鲸鸣，共 5 个振荡器', () => {
    const { ctx, log } = fakeContext()
    scheduleBubbles(ctx, 100)
    expect(log.filter((entry) => entry[0] === 'osc.start')).toHaveLength(bubbleSchedule().length + 1)
  })

  it('低通滤波接在输出链上，截止频率是 WATER_LOWPASS_HZ（削刺耳泛音但保住主体）', () => {
    const { ctx, log } = fakeContext()
    scheduleBubbles(ctx, 100)
    expect(log).toContainEqual(['filter.freq.set', WATER_LOWPASS_HZ, 100])
    expect(log).toContainEqual(['filter.Q.set', 0.9, 100])
  })

  it('低通截止频率明显高于气泡基频（压太低会把基频泛音一起削掉，音量塌下去）', () => {
    const highestBubble = Math.max(...bubbleSchedule().map((note) => note.toHz))
    expect(WATER_LOWPASS_HZ).toBeGreaterThan(highestBubble * 2)
  })

  it('音量写进 masterGain（首个增益节点就是总线）', () => {
    const { ctx, log } = fakeContext()
    scheduleBubbles(ctx, 100, 0.35)
    expect(log).toContainEqual(['gain1.set', 0.35, 100])
  })

  it('音量缺省时用 DEFAULT_VOLUME', () => {
    const { ctx, log } = fakeContext()
    scheduleBubbles(ctx, 100)
    expect(log).toContainEqual(['gain1.set', DEFAULT_VOLUME, 100])
  })

  it('每个气泡排了起始频率与收尾频率', () => {
    const { ctx, log } = fakeContext()
    scheduleBubbles(ctx, 100)
    const first = bubbleSchedule()[0]
    expect(log).toContainEqual(['freq.set', first.fromHz, 100])
    expect(log).toContainEqual(['freq.ramp', first.toHz, 100 + first.duration])
  })

  it('气泡用三角波（有泛音，低通才滤得出水下感），鲸鸣用正弦（纯净低沉）', () => {
    const { ctx, types } = fakeContext()
    scheduleBubbles(ctx, 100)
    const bubbleCount = bubbleSchedule().length
    // 前 bubbleCount 个是气泡，最后 1 个是鲸鸣
    expect(types.slice(0, bubbleCount)).toEqual(Array.from({ length: bubbleCount }, () => 'triangle'))
    expect(types[types.length - 1]).toBe('sine')
  })

  it('气泡包络：极小值起、8ms 冲到峰值、末尾回落', () => {
    const { ctx, log } = fakeContext()
    scheduleBubbles(ctx, 100)
    const first = bubbleSchedule()[0]
    // 第一个产生的增益是 master，第二个才是首个气泡的包络
    expect(log).toContainEqual(['gain2.set', 0.0001, 100])
    expect(log).toContainEqual(['gain2.ramp', first.peak, 100 + 0.008])
    expect(log).toContainEqual(['gain2.ramp', 0.0001, 100 + first.duration])
  })

  it('鲸鸣频率先升后降到两个转折点', () => {
    const { ctx, log } = fakeContext()
    scheduleBubbles(ctx, 100)
    const whale = whaleVoice()
    const start = 100 + whale.at
    expect(log).toContainEqual(['freq.set', whale.fromHz, start])
    expect(log).toContainEqual(['freq.ramp', whale.peakHz, start + whale.duration * 0.4])
    expect(log).toContainEqual(['freq.ramp', whale.toHz, start + whale.duration])
  })

  it('排程起点偏移生效', () => {
    const { ctx, log } = fakeContext()
    scheduleBubbles(ctx, 50)
    const second = bubbleSchedule()[1]
    expect(log).toContainEqual(['osc.start', 50 + second.at])
  })
})

describe('播放分流', () => {
  it('none / system 由系统或静音负责，本模块不发声', () => {
    expect(playSound('none')).toBe(false)
    expect(playSound('system')).toBe(false)
  })

  it('bubble 在没有 AudioContext 的环境里返回 false 而不是抛错', () => {
    const saved = (globalThis as { AudioContext?: unknown }).AudioContext
    delete (globalThis as { AudioContext?: unknown }).AudioContext
    try {
      expect(playSound('bubble')).toBe(false)
    } finally {
      if (saved !== undefined) (globalThis as { AudioContext?: unknown }).AudioContext = saved
    }
  })

  it('bubble 构造失败（自动播放策略等）时返回 false 不抛', () => {
    const Failing = function Failing() { throw new Error('blocked') } as unknown as new () => AudioContextLike
    expect(playSound('bubble', { factory: Failing })).toBe(false)
  })

  it('bubble 构造成功时排程并返回 true', () => {
    const { ctx, log } = fakeContext()
    const Ctor = function Ctor() { return ctx } as unknown as new () => AudioContextLike
    expect(playSound('bubble', { factory: Ctor })).toBe(true)
    expect(log.filter((entry) => entry[0] === 'osc.start')).toHaveLength(bubbleSchedule().length + 1)
  })

  it('音量参数透传到 masterGain', () => {
    const { ctx, log } = fakeContext()
    const Ctor = function Ctor() { return ctx } as unknown as new () => AudioContextLike
    playSound('bubble', { factory: Ctor, volume: 1 })
    expect(log).toContainEqual(['gain1.set', 1, 100.01])
  })

  it('suspend 状态下尝试唤醒，唤醒失败不影响排程', () => {
    const { ctx } = fakeContext()
    const resume = vi.fn(() => Promise.reject(new Error('nope')))
    const suspended: AudioContextLike = { ...ctx, state: 'suspended', resume }
    const Ctor = function Ctor() { return suspended } as unknown as new () => AudioContextLike
    expect(playSound('bubble', { factory: Ctor })).toBe(true)
    expect(resume).toHaveBeenCalled()
  })
})
