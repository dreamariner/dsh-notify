// @dreamariner/dsh-notify :: 通知选项单测（纯逻辑，不依赖浏览器）
//
// 守两件事：载荷没写 sound 时按默认开（不能静默变成静音）；写 false 才静音。
// Web Notification API 只有 silent 一个开关，不支持自定义音频文件。
import { describe, expect, it } from 'vitest'
import { notificationOptions } from '../src/client/notification-options.ts'

describe('通知选项', () => {
  it('载荷没写 sound 时按默认开处理（silent: false）', () => {
    expect(notificationOptions({ body: '跑完了' })).toEqual({ body: '跑完了', silent: false })
  })

  it('sound: true 时响', () => {
    expect(notificationOptions({ body: 'x', sound: true }).silent).toBe(false)
  })

  it('sound: false 时静音', () => {
    expect(notificationOptions({ body: 'x', sound: false }).silent).toBe(true)
  })

  it('正文原样透传（不在这一层改写摘要）', () => {
    expect(notificationOptions({ body: '带\n换行的正文', sound: true }).body).toBe('带\n换行的正文')
  })
})
