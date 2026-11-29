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
// 为什么单独成模块：注入必须只发生一次（React 组件可能多次挂载），且要在任何组件
// 渲染前完成。集中在一处也方便排查「样式没生效」这类问题。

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

/** 注入标记：`<style>` 元素的 id，避免重复注入。 */
const STYLE_ID = 'dsh-notify-ui-styles'

/**
 * 全部样式，按依赖序拼接。
 * foundation 必须第一（间距刻度）；icon 是纯 SVG 组件，没有独立样式文件。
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

/**
 * 把复制件样式注入文档（幂等）。
 * 已有同 id 的 `<style>` 时只更新内容不重复插入：客户端热替换后样式跟着新模块走，
 * 否则旧样式会一直挂在页面上（改样式后必须刷新窗口才生效）。
 * 环境没有 document（如单测）时安静跳过。
 */
export function injectStyles(): void {
  if (typeof document === 'undefined') return
  const text = ALL_STYLES.join('\n')
  const existing = document.getElementById(STYLE_ID)
  if (existing !== null) {
    if (existing.textContent !== text) existing.textContent = text
    return
  }
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = text
  document.head.appendChild(style)
}
