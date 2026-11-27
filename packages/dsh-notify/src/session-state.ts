// @dreamariner/dsh-notify :: 会话事件折叠（纯逻辑，便于单测）
//
// 宿主半边要跨事件攒三样东西：本回合开始时刻（算耗时）、最后一条助手消息的
// 纯文本（当通知正文）、会话标题（拼进通知标题）。前两样是**回合级**状态，
// 每回合必须重新开始；标题是**会话级**，跨回合保留。
//
// 为什么单独成文件：回合边界一旦漏清，上一回合的助手回复会被下一回合复用成
// 正文（例如上一回合正常收尾、下一回合直接出错且没有助手消息时，通知会写上一
// 回合的旧回复）。这是纯状态判断，抽出来就能在 node 环境单测，不用起宿主。

/** 本插件用到的会话事件最小形状（只取订阅点用到的字段，不依赖宿主类型包）。 */
export interface EventLike {
  type?: string
  /** Unix epoch milliseconds. */
  time?: number
  data?: Record<string, unknown>
}

/** 一个会话的累积状态。字段缺失表示尚未收到对应事件。 */
export interface SessionState {
  /** 本回合的开始时刻（epoch ms），用于算耗时。回合级，每回合重置。 */
  startedAt?: number
  /** 本回合最后一条助手消息的纯文本，作为通知正文。回合级，每回合重置。 */
  lastText?: string
  /** 会话标题，拼进通知标题。会话级，跨回合保留。 */
  title?: string
}

/** 从助手消息里取纯文本（只取 text 块，思考块与工具调用不进通知正文）。 */
export function textOfMessage(message: unknown): string | undefined {
  const content = (message as { content?: unknown } | undefined)?.content
  if (!Array.isArray(content)) return undefined
  const parts: string[] = []
  for (const block of content) {
    if (block === null || typeof block !== 'object') continue
    const typed = block as { type?: unknown; text?: unknown }
    if (typed.type === 'text' && typeof typed.text === 'string') parts.push(typed.text)
  }
  return parts.length > 0 ? parts.join('\n') : undefined
}

/** 取 turn/end 的 reason.kind。 */
export function reasonKind(data: Record<string, unknown> | undefined): string {
  const reason = data?.reason as { kind?: unknown } | undefined
  return typeof reason?.kind === 'string' ? reason.kind : ''
}

/**
 * 把一个会话事件折叠进状态，返回新状态（不改入参）。
 * @param state - 上一份状态。
 * @param event - 宿主推送的会话事件。
 * @param now - 事件没有 time 时的兜底时刻（注入以便单测）。
 * @returns 新状态；回合级字段在 turn/start 时清空。
 */
export function foldSessionEvent(state: SessionState, event: EventLike, now: number = Date.now()): SessionState {
  switch (event?.type) {
    case 'turn/start':
      // 回合开始即清空回合级状态：上一回合的助手文本绝不能漏进这一回合的正文。
      return { ...state, startedAt: typeof event.time === 'number' ? event.time : now, lastText: undefined }

    case 'assistant/message':
      return { ...state, lastText: textOfMessage(event.data?.message) }

    case 'session/title':
      return { ...state, title: typeof event.data?.title === 'string' ? event.data.title : undefined }

    default:
      return state
  }
}
