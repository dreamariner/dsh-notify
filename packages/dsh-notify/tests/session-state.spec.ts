// @dreamariner/dsh-notify :: 会话事件折叠单测
//
// 守一条最容易漏的规则：回合级状态（开始时刻、最后一条助手文本）每回合重置，
// 会话级状态（标题）跨回合保留。漏重置的后果不是报错，而是**正文串台**：
// 上一回合的助手回复被下一回合复用（下一回合直接出错、没有助手消息时最明显）。
import { describe, expect, it } from 'vitest'
import { foldSessionEvent, reasonKind, textOfMessage, type SessionState } from '../src/session-state.ts'
import { decideNotification } from '../src/turn-watcher.ts'
import { Config, resolveConfig } from '../src/config.ts'

const config = resolveConfig(Config, {}, 'test')
const assistant = (text: string): { type: string; data: Record<string, unknown> } => ({
  type: 'assistant/message',
  data: { message: { content: [{ type: 'text', text }] } },
})

describe('会话事件折叠', () => {
  it('turn/start 记下开始时刻', () => {
    const state = foldSessionEvent({}, { type: 'turn/start', time: 1000 })
    expect(state.startedAt).toBe(1000)
  })

  it('assistant/message 取 text 块，跳过思考块与工具调用', () => {
    const state = foldSessionEvent({}, {
      type: 'assistant/message',
      data: {
        message: {
          content: [
            { type: 'reasoning', text: '思考过程不要进正文' },
            { type: 'text', text: '第一段' },
            { type: 'tool-call', name: 'read' },
            { type: 'text', text: '第二段' },
          ],
        },
      },
    })
    expect(state.lastText).toBe('第一段\n第二段')
  })

  it('session/title 记下标题，且跨回合保留', () => {
    let state: SessionState = foldSessionEvent({}, { type: 'session/title', data: { title: '会话名' } })
    state = foldSessionEvent(state, { type: 'turn/start', time: 1 })
    state = foldSessionEvent(state, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
    expect(state.title).toBe('会话名')
  })

  it('turn/start 清掉上一回合的助手文本（防正文串台）', () => {
    let state = foldSessionEvent({}, { type: 'turn/start', time: 1 })
    state = foldSessionEvent(state, assistant('上一回合的回复'))
    expect(state.lastText).toBe('上一回合的回复')

    state = foldSessionEvent(state, { type: 'turn/start', time: 2 })
    expect(state.lastText).toBeUndefined()

    const decision = decideNotification(config, { isSubagent: false, id: 's1' }, {
      kind: 'error', durationMs: 1000, lastText: state.lastText,
    })
    expect(decision.body).toBe('回合出错结束')
  })

  it('不认识的会话事件不改状态', () => {
    const state = foldSessionEvent({ startedAt: 5, lastText: 'x' }, { type: 'tool/result' })
    expect(state).toEqual({ startedAt: 5, lastText: 'x' })
  })

  it('事件没有 time 时用注入的 now 兜底', () => {
    const state = foldSessionEvent({}, { type: 'turn/start' }, 4242)
    expect(state.startedAt).toBe(4242)
  })
})

describe('事件取值', () => {
  it('reasonKind 取 turn/end 的 reason.kind，形状不对时给空串', () => {
    expect(reasonKind({ reason: { kind: 'completed' } })).toBe('completed')
    expect(reasonKind({})).toBe('')
    expect(reasonKind(undefined)).toBe('')
    expect(reasonKind({ reason: { kind: 123 } })).toBe('')
  })

  it('textOfMessage 对非数组 content 返回 undefined', () => {
    expect(textOfMessage(undefined)).toBeUndefined()
    expect(textOfMessage({ content: 'text' })).toBeUndefined()
    expect(textOfMessage({ content: [{ type: 'reasoning', text: '只有思考' }] })).toBeUndefined()
  })
})
