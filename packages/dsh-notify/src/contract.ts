// wire 契约类型（唯一事实源：host 的 remote.ts 签名、生成的 client 契约、客户端
// 半边的载荷形状都从这里取）。
//
// ⚠ 只放类型，不放任何运行时代码：本模块经 src/types.ts 以公开类型子路径发布，
// typert 生成器要求 Remote 边界类型（方法参数/返回值引用的一切类型）从包的
// 公开非根类型子路径导出（"." 与 ./typert、./remote 均不计入），生成的
// lib/typert.remote-client.* 从这里 import 类型。

/**
 * 提示音种类。与 config.ts 的 SOUND_KINDS 同一口径。
 * · `whale`：本插件合成的鲸鱼音（大六度上行 + 低八度 sub）
 * · `bubble`：早期名字，保留为 `whale` 的别名，避免旧配置校验失败
 */
export type SoundKind = 'none' | 'system' | 'whale' | 'bubble'

/** 一条通知的载荷（宿主判定后推给客户端，客户端弹系统通知）。 */
export interface NotifyPayload {
  /** 通知标题。 */
  title: string
  /** 通知正文。 */
  body: string
  /** 回合结束原因（completed / error / …），客户端可据此分类。 */
  kind: string
  /**
   * 触发这条通知的会话 id。
   * 客户端点横幅时用它切回该会话（DSH 客户端的 uiWorkspace.openSession）。
   */
  sessionId?: string
  /**
   * 提示音种类：`none` / `system` / `bubble`。
   * `system` 由系统通知自带提示音发声；`bubble` 让通知本身静音，改由客户端用
   * Web Audio 合成一串水泡声；缺省按 `system` 处理（与默认配置一致）。
   */
  sound?: SoundKind
  /**
   * 提示音音量（0..1），只对 `sound: bubble` 生效。
   * 缺省按 0.8 处理（与默认配置一致）。
   */
  soundVolume?: number
}

