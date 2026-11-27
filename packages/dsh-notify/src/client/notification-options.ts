// @dreamariner/dsh-notify :: 通知选项构造（纯逻辑，便于单测）
//
// 为什么单独成文件：Notification 的选项映射是「配置与载荷怎么落到浏览器 API」的
// 唯一判断点。Web Notification API 只有 `silent` 一个音效开关，不支持指定音频
// 文件；所以 `bubble` 这一档把系统提示音关掉（silent: true），改由本插件的
// sound.ts 用 Web Audio 合成水泡声，避免两声响叠在一起。
// 把它抽出来就能在 node 环境单测，不用起浏览器。

import type { SoundKind } from '../contract.ts'

/** 构造 Notification 选项时用到的载荷字段。 */
export interface NotificationPayloadLike {
  body: string
  /** 提示音种类；缺省按 `system` 处理。 */
  sound?: SoundKind
}

/** Notification 构造选项（只列本插件用到的那两项）。 */
export interface NotificationOptions {
  body: string
  /** true = 静音。除 `system` 外都静音系统提示音。 */
  silent: boolean
}

/**
 * 把通知载荷映射成 Notification 的构造选项。
 * @param payload - 宿主推下来的载荷。
 * @returns `{ body, silent }`。
 *
 * 三档映射：
 * · `system`（缺省）：silent false，响系统提示音
 * · `none`：silent true，完全静音
 * · `bubble`：silent true，系统静音，由 sound.ts 播合成水泡声
 */
export function notificationOptions(payload: NotificationPayloadLike): NotificationOptions {
  return { body: payload.body, silent: (payload.sound ?? 'system') !== 'system' }
}
