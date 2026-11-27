// @dreamariner/dsh-notify :: 水泡音效单测
//
// 合成逻辑拆成两层，这里两层都守：
//   · bubbleSchedule() 纯音符表：4 声、时间升序、每声都是上行扫频（水泡声的关键特征）
//   · scheduleBubbles() 排程：每个音符各建一个振荡器 + 增益节点，包络与扫频都排到位
//   · playSound() 三档分流：只有 bubble 发声，环境不支持或构造失败都不抛
import { describe, expect, it, vi } from 'vitest'
import {
  bubbleDuration,
  bubbleSchedule,
  playSound,
  scheduleBubbles,
  type AudioContextLike,
} from '../src/client/sound.ts'

/** 记录所有排程调用的假 AudioContext。 */
function fakeContext(): { ctx: AudioContextLike; log: unknown[][] } {
  const log: unknown[][] = []
  const param = (name: string) => ({
    value: 0,
    setValueAtTime: (value: number, time: number) => { log.push([`${name}.set`, value, time]) },
    exponentialRampToValueAtTime: (value: number, time: number) => { log.push([`${name}.ramp`, value, time]) },
  })
  const ctx: AudioContextLike = {
    currentTime: 100,
    state: 'running',
    resume: () => Promise.resolve(),
    createOscillator: () => ({
      type: '',
      frequency: param('freq'),
      connect: () => {},
      start: (time: number) => { log.push(['osc.start', time]) },
      stop: (time: number) => { log.push(['osc.stop', time]) },
    }),
    createGain: () => ({ gain: param('gain'), connect: () => {} }),
    destination: 'dest',
    close: () => Promise.resolve(),
  }
  return { ctx, log }
}

describe('水泡音符表', () => {
  it('4 声气泡，按时间升序', () => {
    const notes = bubbleSchedule()
    expect(notes).toHaveLength(4)
    for (let i = 1; i < notes.length; i += 1) {
      expect(notes[i].at).toBeGreaterThan(notes[i - 1].at)
    }
  })

  it('每一声都是上行扫频（toHz > fromHz，这是水泡声的关键特征）', () => {
    for (const note of bubbleSchedule()) {
      expect(note.toHz).toBeGreaterThan(note.fromHz)
      expect(note.duration).toBeGreaterThan(0)
      expect(note.peak).toBeGreaterThan(0)
      expect(note.peak).toBeLessThan(1)
    }
  })

  it('基频逐声上抬（气泡越小、音越高）', () => {
    const notes = bubbleSchedule()
    for (let i = 1; i < notes.length; i += 1) {
      expect(notes[i].fromHz).toBeGreaterThan(notes[i - 1].fromHz)
    }
  })

  it('总时长等于最后一个音符的结束时刻', () => {
    const notes = bubbleSchedule()
    const last = notes[notes.length - 1]
    expect(bubbleDuration()).toBeCloseTo(last.at + last.duration, 6)
  })
})

describe('水泡排程', () => {
  it('每个音符各建一个振荡器，且都排了 start/stop', () => {
    const { ctx, log } = fakeContext()
    scheduleBubbles(ctx, 100)
    expect(log.filter((entry) => entry[0] === 'osc.start')).toHaveLength(bubbleSchedule().length)
    expect(log.filter((entry) => entry[0] === 'osc.stop')).toHaveLength(bubbleSchedule().length)
  })

  it('振荡器先排起始频率再指数扫到终止频率', () => {
    const { ctx, log } = fakeContext()
    scheduleBubbles(ctx, 100)
    const first = bubbleSchedule()[0]
    expect(log).toContainEqual(['freq.set', first.fromHz, 100])
    expect(log).toContainEqual(['freq.ramp', first.toHz, 100 + first.duration])
  })

  it('增益包络：极小值起、4ms 冲到峰值、末尾回落到极小值', () => {
    const { ctx, log } = fakeContext()
    scheduleBubbles(ctx, 100)
    const first = bubbleSchedule()[0]
    expect(log).toContainEqual(['gain.set', 0.0001, 100])
    expect(log).toContainEqual(['gain.ramp', first.peak, 100 + 0.004])
    expect(log).toContainEqual(['gain.ramp', 0.0001, 100 + first.duration])
  })

  it('排程起点偏移生效（baseTime 不是 0 时音符跟着平移）', () => {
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
    expect(playSound('bubble', Failing)).toBe(false)
  })

  it('bubble 构造成功时排程并返回 true', () => {
    const { ctx, log } = fakeContext()
    const Ctor = function Ctor() { return ctx } as unknown as new () => AudioContextLike
    expect(playSound('bubble', Ctor)).toBe(true)
    expect(log.filter((entry) => entry[0] === 'osc.start')).toHaveLength(bubbleSchedule().length)
  })

  it('suspend 状态下尝试唤醒，唤醒失败不影响排程', () => {
    const { ctx } = fakeContext()
    const resume = vi.fn(() => Promise.reject(new Error('nope')))
    const suspended: AudioContextLike = { ...ctx, state: 'suspended', resume }
    const Ctor = function Ctor() { return suspended } as unknown as new () => AudioContextLike
    expect(playSound('bubble', Ctor)).toBe(true)
    expect(resume).toHaveBeenCalled()
  })
})
