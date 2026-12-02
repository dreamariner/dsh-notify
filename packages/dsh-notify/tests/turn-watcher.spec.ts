// @dreamariner/dsh-notify :: 通知决策单测（纯逻辑，不依赖宿主）
//
// 这层是「什么情况下才响」的唯一真相源：四道闸（总开关 / 结束原因 / 子代理 / 耗时）
// 任何一道不过都不该发通知。守住它们，别让插件变成随机骚扰源。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decideNotification, summarize } from '../src/turn-watcher.ts'
import { Config, KNOWN_KEYS, readConfig, resolveNotifyConfig, type NotifyConfig, type RawConfig } from '../src/config.ts'

/** 直接跑 schema 拿 volatile 引用（绕过 z<RawConfig> 的输入类型约束）。 */
const parse = (input: unknown): Record<string, { get: () => unknown }> =>
  (Config as unknown as (v: unknown) => Record<string, { get: () => unknown }>)(input)

const base: NotifyConfig = resolveNotifyConfig({})

describe('通知决策', () => {
  it('总开关关掉时不通知', () => {
    const decision = decideNotification(
      { ...base, enabled: false },
      { isSubagent: false },
      { kind: 'completed', durationMs: 1000 },
    )
    expect(decision.notify).toBe(false)
    expect(decision.reason).toBe('disabled')
  })

  it('结束原因不在名单里时不通知（aborted 是人自己按停的，不该吵）', () => {
    const decision = decideNotification(
      base,
      { isSubagent: false },
      { kind: 'aborted', durationMs: 1000 },
    )
    expect(decision.notify).toBe(false)
    expect(decision.reason).toBe('kind-not-watched')
  })

  it('子代理会话默认不通知，避免一轮里弹好几次', () => {
    const skipped = decideNotification(
      base,
      { isSubagent: true },
      { kind: 'completed', durationMs: 1000 },
    )
    expect(skipped.notify).toBe(false)
    expect(skipped.reason).toBe('subagent')

    const included = decideNotification(
      { ...base, includeSubagents: true },
      { isSubagent: true },
      { kind: 'completed', durationMs: 1000 },
    )
    expect(included.notify).toBe(true)
  })

  it('耗时低于阈值时不通知', () => {
    const decision = decideNotification(
      { ...base, minDurationMs: 5000 },
      { isSubagent: false },
      { kind: 'completed', durationMs: 4999 },
    )
    expect(decision.notify).toBe(false)
    expect(decision.reason).toBe('too-fast')
  })

  it('正常完成时通知：正文取最后一条助手消息的摘要', () => {
    const decision = decideNotification(
      base,
      { isSubagent: false },
      { kind: 'completed', durationMs: 1000, lastText: '已经改完配置并跑通测试。' },
    )
    expect(decision.notify).toBe(true)
    expect(decision.body).toBe('已经改完配置并跑通测试。')
    expect(decision.title).toBe('DSH')
  })

  it('会话标题拼进通知标题', () => {
    const decision = decideNotification(
      base,
      { isSubagent: false, title: '品牌选型' },
      { kind: 'completed', durationMs: 1000, lastText: '好了' },
    )
    expect(decision.title).toBe('DSH · 品牌选型')
  })

  it('决策带上会话 id：客户端点横幅据此切回该会话', () => {
    const withId = decideNotification(
      base,
      { isSubagent: false, id: 'session-42' },
      { kind: 'completed', durationMs: 1000, lastText: '好了' },
    )
    expect(withId.sessionId).toBe('session-42')

    const withoutId = decideNotification(
      base,
      { isSubagent: false, id: '' },
      { kind: 'completed', durationMs: 1000, lastText: '好了' },
    )
    expect(withoutId.sessionId).toBeUndefined()
  })

  it('没有助手文本时用结束原因对应的兜底正文', () => {
    const completed = decideNotification(
      base,
      { isSubagent: false },
      { kind: 'completed', durationMs: 1000 },
    )
    expect(completed.body).toBe('回合已完成')

    const failed = decideNotification(
      base,
      { isSubagent: false },
      { kind: 'error', durationMs: 1000 },
    )
    expect(failed.body).toBe('回合出错结束')
  })

  it('关掉摘要后正文只留兜底文案', () => {
    const decision = decideNotification(
      { ...base, showSummary: false },
      { isSubagent: false },
      { kind: 'completed', durationMs: 1000, lastText: '这段不该出现' },
    )
    expect(decision.body).toBe('回合已完成')
  })
})

describe('摘要处理', () => {
  it('压平空白', () => {
    expect(summarize('第一行\n\n第二行\t带空格', 100)).toBe('第一行 第二行 带空格')
  })

  it('超长时截断并补省略号', () => {
    const out = summarize('abcdefghij', 5)
    expect(out).toBe('abcd…')
    expect(out.length).toBe(5)
  })

  it('空文本返回空串', () => {
    expect(summarize(undefined, 10)).toBe('')
    expect(summarize('   ', 10)).toBe('')
  })
})

describe('配置范围校验', () => {
  it('summaryMaxChars 低于 1 时校验失败（0 会产出只剩省略号的正文）', () => {
    expect(() => resolveNotifyConfig({ summaryMaxChars: 0 })).toThrow()
    expect(() => resolveNotifyConfig({ summaryMaxChars: -3 })).toThrow()
  })

  it('minDurationMs 为负时校验失败（耗时不可能为负）', () => {
    expect(() => resolveNotifyConfig({ minDurationMs: -1 })).toThrow()
  })

  it('边界值合法：summaryMaxChars=1 与 minDurationMs=0 都能通过', () => {
    const config = resolveNotifyConfig({ summaryMaxChars: 1, minDurationMs: 0 })
    expect(config.summaryMaxChars).toBe(1)
    expect(config.minDurationMs).toBe(0)
  })

  it('sound 缺省为 whale（默认用内置合成的鲸鱼音）', () => {
    expect(resolveNotifyConfig({}).sound).toBe('whale')
  })

  it('sound 接受 none / system / whale 三档', () => {
    expect(resolveNotifyConfig({ sound: 'none' }).sound).toBe('none')
    expect(resolveNotifyConfig({ sound: 'system' }).sound).toBe('system')
    expect(resolveNotifyConfig({ sound: 'whale' }).sound).toBe('whale')
  })

  it('sound 取值不在三档内时校验失败', () => {
    expect(() => resolveNotifyConfig({ sound: 'yes' })).toThrow()
    expect(() => resolveNotifyConfig({ sound: 'bell' })).toThrow()
  })

  it('soundVolume 缺省 0.5（默认半音量，够听见又不吵）', () => {
    expect(resolveNotifyConfig({}).soundVolume).toBe(0.5)
  })

  it('soundVolume 超出 0..1 时校验失败', () => {
    expect(() => resolveNotifyConfig({ soundVolume: -0.1 })).toThrow()
    expect(() => resolveNotifyConfig({ soundVolume: 1.1 })).toThrow()
  })

  it('soundVolume 边界值合法', () => {
    expect(resolveNotifyConfig({ soundVolume: 0 }).soundVolume).toBe(0)
    expect(resolveNotifyConfig({ soundVolume: 1 }).soundVolume).toBe(1)
  })
})

describe('volatile 契约（插件详情页配置 UI 的前提）', () => {
  // 为什么守这条：宿主的 settings.describe() 会把 schema 过一遍 volatileForm()，
  // 只保留标了 meta.volatile 的字段；一个字段都没标，整个 namespace 会被静默跳过，
  // 表现为「配置页空白」，宿主不报任何错。官方插件（ui-chat / agent-loop / llm-pi-ai）
  // 都是逐字段 .volatile() 标出来的。
  it('九个字段全部标了 volatile（漏一个都可能让宿主跳过整个 namespace）', () => {
    const parsed = parse({})
    for (const key of KNOWN_KEYS) {
      expect(typeof parsed[key]?.get, `${key} 没标 .volatile()`).toBe('function')
    }
  })

  it('volatile 字段调 get() 拿到值，且默认值被填充', () => {
    const parsed = parse({})
    expect(parsed.enabled.get()).toBe(true)
    expect(parsed.notifyKinds.get()).toEqual(['completed', 'error'])
    expect(parsed.sound.get()).toBe('whale')
    expect(parsed.soundVolume.get()).toBe(0.5)
  })

  it('readConfig 把 volatile 引用拍平成判定逻辑要的普通值', () => {
    const raw = parse({ sound: 'whale', soundVolume: 0.5 }) as unknown as RawConfig
    const value = readConfig(raw)
    expect(value.sound).toBe('whale')
    expect(value.soundVolume).toBe(0.5)
    // 数组必须是可变副本：宿主快照是深冻结的，判定逻辑与调用方不该收到 readonly
    expect(Array.isArray(value.notifyKinds)).toBe(true)
    expect(Object.isFrozen(value.notifyKinds)).toBe(false)
  })
})

describe('apply() 的配置契约（cordis 已校验，不能再校验一次）', () => {
  // 为什么守这条：cordis 在调用 apply() 之前已经用模块导出的 Config 校验并填过默认值，
  // 传进来的是带 volatile 引用的结果。apply 里若再调一次 resolveConfig，
  // 会把 `{ get() }` 当作原始值 → 「enabled: expected boolean but got [object Object]」
  // → 插件直接 failed（2026-11-27 实测）。这条用静态扫描守，比启动真机便宜。
  const entry = readFileSync(join(process.cwd(), 'packages', 'dsh-notify', 'src', 'index.ts'), 'utf8')
  const bare = entry.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

  it('apply 里不出现 resolveConfig（二次校验会让插件装载失败）', () => {
    expect(bare).not.toMatch(/resolveConfig\s*\(/)
  })

  it('apply 里用 parseConfig 兜底缺省配置', () => {
    expect(bare).toMatch(/parseConfig\(/)
  })
})
