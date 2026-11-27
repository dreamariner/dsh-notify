// wire 契约类型（唯一事实源：host 的 remote.ts 签名、生成的 client 契约、客户端
// 半边的载荷形状都从这里取）。
//
// ⚠ 只放类型，不放任何运行时代码：本模块经 src/types.ts 以公开类型子路径发布，
// typert 生成器要求 Remote 边界类型（方法参数/返回值引用的一切类型）从包的
// 公开非根类型子路径导出（"." 与 ./typert、./remote 均不计入），生成的
// lib/typert.remote-client.* 从这里 import 类型。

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
   * 是否带系统提示音。缺省视为 true（响）。
   * 只映射到 Web Notification 的 `silent` 取反，音色由系统通知设置决定：
   * 插件不能指定自定义音频文件。
   */
  sound?: boolean
}

