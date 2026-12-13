// checkbox 样式（由 dsh-ui-cell add 生成，勿手改）。
// 源：dsh-ui-cell/src/checkbox.css @ dnt- 前缀 + 组件名段（keyframes 同规则改名）。
// 第三方插件的 client 构建无 CSS 管线，样式走运行时 <style> 注入（见插件的 panel-css 约定）。
// 源里的 :global(...) 外壳已剥掉（运行期注入的纯 CSS 不认这个伪类，内层契约类名原样保留）。

/** 类名表：键是原类名，值是加前缀与组件名段后的最终类名。 */
export const css: Record<string, string> = {
  'checkbox': 'dnt-checkbox',
  'control': 'dnt-checkbox-control',
  'mark': 'dnt-checkbox-mark',
  'dash': 'dnt-checkbox-dash',
}

/** 样式文本（注入 <style> 用）。 */
export const styles = ".dnt-checkbox {\n  display: inline-flex;\n  align-items: center;\n  gap: 8px;\n  font-size: 14px;\n  line-height: 20px;\n  color: var(--dsw-alias-label-primary);\n  cursor: pointer;\n}\n\n.dnt-checkbox-control {\n  position: relative;\n  display: inline-flex;\n  flex: none;\n}\n\n.dnt-checkbox input {\n  appearance: none;\n  box-sizing: border-box;\n  flex: 0 0 auto;\n  width: 16px;\n  height: 16px;\n  margin: 0;\n  border: 0.5px solid var(--dsw-alias-border-l4);\n  border-radius: var(--dsw-radius-xs);\n  background: var(--dsw-alias-bg-layer-1);\n  cursor: inherit;\n}\n\n.dnt-checkbox input:checked,\n.dnt-checkbox input:indeterminate {\n  border-color: var(--dsw-alias-button-primary-fill);\n  background: var(--dsw-alias-button-primary-fill);\n}\n\n.dnt-checkbox-mark {\n  position: absolute;\n  inset: 0;\n  margin: auto;\n  display: flex;\n  width: 12px;\n  height: 12px;\n  visibility: hidden;\n  pointer-events: none;\n  color: var(--dsw-alias-label-primary-foreground);\n}\n\n.dnt-checkbox input:checked:not(:indeterminate) + .dnt-checkbox-mark {\n  visibility: visible;\n}\n\n.dnt-checkbox-dash {\n  position: absolute;\n  inset: 0;\n  margin: auto;\n  width: 8px;\n  height: 2px;\n  border-radius: 1px;\n  visibility: hidden;\n  pointer-events: none;\n  background: var(--dsw-alias-label-primary-foreground);\n}\n\n.dnt-checkbox input:indeterminate ~ .dnt-checkbox-dash {\n  visibility: visible;\n}\n\n@media (forced-colors: active) {\n  .dnt-checkbox input {\n    appearance: auto;\n  }\n\n  .dnt-checkbox input:checked:not(:indeterminate) + .dnt-checkbox-mark,\n  .dnt-checkbox input:indeterminate ~ .dnt-checkbox-dash {\n    visibility: hidden;\n  }\n}\n\n.dnt-checkbox input:focus-visible {\n  outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));\n  outline-offset: 2px;\n}\n\n.dnt-checkbox:has(input:disabled) {\n  cursor: default;\n  opacity: 0.5;\n}\n"
