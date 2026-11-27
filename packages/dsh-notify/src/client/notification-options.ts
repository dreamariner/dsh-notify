// @dreamariner/dsh-notify :: 通知选项构造（纯逻辑，便于单测）
//
// 为什么单独成文件：Notification 的选项映射是「配置与载荷怎么落到浏览器 API」的
// 唯一判断点。Web Notification API 只有 `silent` 一个音效开关，**不支持指定音频
// 文件**，音色由系统通知设置决定（macOS 系统设置 → 通知 → DeepSeek Harness）。
// 把它抽出来就能在 node 环境单测，不用起浏览器。

/** 构造 Notification 选项时用到的载荷字段。 */
export interface NotificationPayloadLike {
  body: string
  /** 是否带系统提示音；缺省视为 true。 */
  sound?: boolean
}

/** Notification 构造选项（只列本插件用到的那两项）。 */
export interface NotificationOptions {
  body: string
  /** true = 静音。由载荷的 sound 取反得到。 */
  silent: boolean
}

/**
 * 把通知载荷映射成 Notification 的构造选项。
 * @param payload - 宿主推下来的载荷。
 * @returns `{ body, silent }`；载荷没写 sound 时按默认开处理（silent: false）。
 */
export function notificationOptions(payload: NotificationPayloadLike): NotificationOptions {
  return { body: payload.body, silent: payload.sound === false }
}
