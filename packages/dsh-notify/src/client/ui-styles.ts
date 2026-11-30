// @dreamariner/dsh-notify :: 复制件样式注入
//
// dsh-ui-cell 的组件是「复制进插件、源码归插件」的模型。第三方插件的 client 构建
// 没有 CSS 管线（DSH 官方 client 预设的 lightningcss 通道对外插件不可用），所以样式
// 以字符串形式在运行时拼进一个 <style>。
//
// ⚠ 三条硬约束（来自 dsh-ui-cell 的消费说明，破坏即静默失效）：
//   ① foundation 必须排第一位：它定义间距刻度 --dsh-space-*，其余组件样式靠它解析，
//      漏了就是间距全没、零报错。
//   ② 注入顺序按依赖序：被复用者先注入。顺序取自 dsh-ui-cell add 的 note。
//   ③ 类名已在复制时加前缀（dnt- + 组件名段），跨组件唯一，不会与宿主或其他插件相撞。
//
// 为什么单独成模块：注入要在任何组件渲染前完成，且必须成对持有（React 组件可能多次
// 挂载 / 卸载）。集中在一处也方便排查「样式没生效」这类问题。
//
// 0.7.0 起注入走 injectCellStyles（044）：按块去重 + 引用计数，多插件同页时
// foundation 这类统一规范面只落地一份，卸载时计数归零才移除，互不影响。

import { injectCellStyles } from './ui/inject-cell-styles.ts'
import { styles as foundation } from './ui/foundation-css.ts'
import { styles as switchCss } from './ui/switch-css.ts'
import { styles as checkboxCss } from './ui/checkbox-css.ts'
import { styles as sliderCss } from './ui/slider-css.ts'
import { styles as selectCss } from './ui/select-css.ts'
import { styles as inputCss } from './ui/input-css.ts'
import { styles as fieldCss } from './ui/field-css.ts'
import { styles as cardCss } from './ui/card-css.ts'
import { styles as buttonCss } from './ui/button-css.ts'
import { styles as tagCss } from './ui/tag-css.ts'
import { styles as separatorCss } from './ui/separator-css.ts'

/**
 * 全部样式，按依赖序分块（foundation 必须第一：间距刻度易漏，漏了零报错）。
 * 每块交给 injectCellStyles 独立落地：同文块跨插件只注入一份、逐块引用计数持有
 * （issue 044，本仓 2026-11-30 接线）；icon 是纯 SVG 组件，没有独立样式文件。
 */
export const ALL_STYLES: readonly string[] = [
  foundation,
  switchCss,
  checkboxCss,
  sliderCss,
  selectCss,
  inputCss,
  fieldCss,
  cardCss,
  buttonCss,
  tagCss,
  separatorCss,
]

/** 拼接文本（调试 / 测试用；真实注入走分块）。 */
export const ALL_STYLES_TEXT = ALL_STYLES.join('\n')

/**
 * 把复制件样式注入文档（分块去重 + 引用计数）。
 * @returns 配对的 dispose：面板卸载时调用，计数归零才真正移除共享块，
 *   插件加载 / 卸载互不影响（React 里直接作为 effect 清理函数）。
 *   环境没有 document（如单测）时安静返回空清理器。
 */
export function injectStyles(): () => void {
  if (typeof document === 'undefined') return () => undefined
  return injectCellStyles(document, ALL_STYLES)
}
