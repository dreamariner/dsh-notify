// @dreamariner/dsh-notify :: 通知选项单测（纯逻辑，不依赖浏览器）
//
// 守三档映射：system 响系统提示音；none 全静音；bubble 静音系统提示音
// （由 sound.ts 播合成水泡声，避免两声响叠在一起）。
import { describe, expect, it } from 'vitest'
import { notificationOptions } from '../src/client/notification-options.ts'

describe('通知选项', () => {
  it('缺省（没写 sound）按 system 处理：响系统提示音', () => {
    expect(notificationOptions({ body: '跑完了' })).toEqual({ body: '跑完了', silent: false })
  })

  it('sound: system 时响系统提示音', () => {
    expect(notificationOptions({ body: 'x', sound: 'system' }).silent).toBe(false)
  })

  it('sound: none 时完全静音', () => {
    expect(notificationOptions({ body: 'x', sound: 'none' }).silent).toBe(true)
  })

  it('sound: bubble 时静音系统提示音（合成声另有播放，不能叠响）', () => {
    expect(notificationOptions({ body: 'x', sound: 'bubble' }).silent).toBe(true)
  })

  it('正文原样透传（不在这一层改写摘要）', () => {
    expect(notificationOptions({ body: '带\n换行的正文', sound: 'system' }).body).toBe('带\n换行的正文')
  })
})
