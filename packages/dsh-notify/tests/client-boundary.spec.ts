// @dreamariner/dsh-notify :: client 半边边界护栏
//
// client 产物跑在浏览器 iframe 里，Node 内建与宿主侧包一概不可用；而这类破界
// 在构建/装载期的报错离破界处很远（模块表 miss / 打包进 bundle 后运行期炸）。
// 按官方 practices 补一条硬规则：不 require 任何 @deepseek-ai/dsh-client-* 包
// （控件自己写）。护栏扫**源码**不扫产物：扫产物要求先 build，忘了 build 会
// 静默扫到旧产物；扫源码没有这个空档。
import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

// full 布局：本 spec 在根 vitest 下跑（cwd = 仓根），client 源码在 packages/<id>/src/client；
// 单包布局时 packages/dsh-notify 为空串（join 忽略空段）。
const CLIENT_DIR = join(process.cwd(), 'packages/dsh-notify', 'src', 'client')

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry)
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p))
    else if (/\.tsx?$/.test(entry)) out.push(p)
  }
  return out
}

const files = sourceFiles(CLIENT_DIR)

describe('client 半边边界', () => {
  it('扫到源码文件（防止目录挪走后护栏空转成绿）', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  it('不 import node: 内建模块（client 跑在浏览器 iframe，没有 Node）', () => {
    for (const f of files) {
      const code = readFileSync(f, 'utf8')
      expect(code, `${f} import 了 node: 内建模块:浏览器半边不可用`).not.toMatch(/from\s+['"]node:/)
      expect(code, `${f} import 了 node: 内建模块:浏览器半边不可用`).not.toMatch(/require\(\s*['"]node:/)
    }
  })

  it('不 import 任何 @deepseek-ai/dsh-client-* 包（官方 practices：控件自己写）', () => {
    for (const f of files) {
      const code = readFileSync(f, 'utf8')
      expect(code, `${f} import 了 Harness Client 包:它们不在你的模块表请求里，且随时可能变`).not.toMatch(/['"]@deepseek-ai\/dsh-client-/)
    }
  })
})

describe('client 插件装配面（issue 002 踩过的两个坑）', () => {
  const entry = join(CLIENT_DIR, 'index.tsx')
  const code = readFileSync(entry, 'utf8')
  // 去掉行注释与块注释再断言：注释里正好在讲「不要用 ctx.slots?.」这件事本身。
  const bare = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

  // 坑 1：cordis 的 inject 是白名单，没声明的服务在 ctx 上就是 undefined，而可选链
  // （ctx.slots?.）会把「插槽注册」静默吞掉：插件照常工作、日志干净、配置页空白，
  // 排查成本极高（2026-11-27 实测）。
  //
  // 现在的形态：通知主链路（remote）写顶层 inject；插槽与配置表单走 ctx.inject 可选注入。
  // 这样宿主缺 ui-settings 时只是没有配置页，通知照发，不会整个插件不激活。
  it('只有 remote 是顶层硬依赖（配置 UI 不该绑架通知主功能）', () => {
    const declared = /export const inject = \[([^\]]*)\]/.exec(bare)?.[1] ?? ''
    expect(declared, 'inject 里没有 remote').toMatch(/'remote'/)
    expect(declared, 'slots / configForms 不该写进顶层 inject：缺任一项会让插件整个不激活')
      .not.toMatch(/'slots'|'configForms'/)
  })

  it('插槽与配置表单走 ctx.inject 可选注入，且回调内不用可选链', () => {
    expect(bare, '没用 ctx.inject 做可选注入').toMatch(/ctx\.inject\??\.\(\['slots', 'configForms'\]/)
    // 可选注入的回调里两个服务一定有值，任何 ctx.slots? / ctx.configForms? 都属于误解
    expect(bare, '回调内不该再用可选链取 slots/configForms').not.toMatch(/ctx\.slots\?\.|ctx\.configForms\?\./)
  })

  // 坑 2：插槽 key 与 settings namespace 是两个不同的名字，写混了面板拿不到配置。
  it('插槽 key 用包名，configForms 的 namespace 用条目 id', () => {
    expect(code).toMatch(/PACKAGE_NAME = '@dreamariner\/dsh-notify'/)
    expect(code).toMatch(/SETTINGS_NAMESPACE = 'dsh-notify'/)
  })

  // 坑 3：configForms.get() 返回的是 ui-settings 按 namespace 缓存的共享实例，get 不重建。
  // 插件自己 dispose 一次，缓存里那份就永久失效：客户端热替换（重建 lib/client.js 即触发）
  // 后保存恒返回 false，界面报「宿主拒绝了这次修改」，而同一次保存宿主根本没收到请求
  // （profile patch 不变、日志无错）。释放归 ConfigForms 管，插件只取用（2026-11-29 实测）。
  it('不 dispose 共享的 configForms 实例', () => {
    expect(bare, 'form.dispose() 会弄死 ConfigForms 缓存里的共享实例，热更新后保存恒失败')
      .not.toMatch(/form\.dispose\(/)
  })
})
