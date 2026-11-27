// @dreamariner/dsh-notify :: 浏览器半边入口
//
// 职责：接住宿主推来的通知载荷，用系统的 Notification API 弹横幅；点了横幅就切回
// 触发这条通知的会话。
//
// 为什么在客户端发：桌面端（Electron）的渲染进程发出来的横幅，归属就是应用本身
// （显示「DeepSeek Harness」），点一下时 macOS 激活应用，桌面端的
// activate → focusPrimaryWindow 逻辑会把 DSH Desktop 的窗口拉到前台。
// 宿主自己用 osascript 发的话，归属是「脚本编辑器」，点它唤起的是脚本编辑器。
//
// 切会话：载荷里带会话 id，点击时用客户端的 uiWorkspace.openSession 切过去
// （uiWorkspace 是可选服务：取不到就只唤起窗口，不切会话）。
//
// 浏览器里发不出去时（通知权限没给 / 被拒）就没有提醒了：本插件只有这一条路，
// 不做宿主侧兜底通道。
//
// 官方形态（DSH skill cordis-plugin-development 的 templates/decoration/client.js）：
//   · 产物 lib/client.js 被 tsdown.config.ts 包上 window.__ModuleLoader__.load({...})
//     的 CJS 包装；factory 返回 { inject, apply } : 与 host 插件同构的 cordis 接口；
//   · react 来自宿主渲染进程模块表（构建时 EXTERNALS 外置），不打包、不 CDN、不自装。
//
// Remote 走 typert 生成的 $mount（lib/typert.remote-client.js），不能从 src/remote.ts
// 值导入：那会把 typert-protocol 的值依赖拖进浏览器 bundle → web boot: 1 entry did
// not activate。

import { TYPERT_REMOTE } from '@dreamariner/dsh-notify/remote'
import type { SoundKind } from '../contract.ts'
import { notificationOptions } from './notification-options.ts'
import { jumpToSession, type UiWorkspaceLike } from './session-jump.ts'
import { playSound } from './sound.ts'
import { ConfigPanel, type ConfigFormLike } from './config-panel.tsx'

/**
 * 必需服务白名单（cordis 服务，不是 npm 依赖）。
 *
 * ⚠ `slots` 与 `configForms` 必须在这里声明，不能靠 `ctx.slots?.` / `ctx.inject()` 兜底：
 *   cordis 的 inject 是白名单，没声明的服务在 ctx 上就是 undefined，可选链会把
 *   「插槽注册」这件事**静默吞掉**——插件照常工作、日志干净、配置页就是空白。
 *   官方 bundle 插件同样把这两项写死在顶层（见 experimental/client-ui-cot-translation
 *   的 mount.ts：`['remote', 'slots', 'locale', 'configForms']`）。
 *
 * 代价：宿主没有这几项服务时本插件不激活。对通知插件可以接受（没有配置面就没有
 * 可配的东西，通知本身也离不开客户端），换来的是配置 UI 一定挂得上。
 */
export const inject = ['remote', 'slots', 'configForms']

/**
 * 本包在宿主 settings 里的 namespace。
 *
 * ⚠ 不是包名：settings 的 namespace 是**插件条目 id**（cordis.patch.yml 里
 * `- id: dsh-notify` 那一行），包名 `@dreamariner/dsh-notify` 只是模块引用。
 */
const SETTINGS_NAMESPACE = 'dsh-notify'

/** 插槽 key：Plugin Manager 按**包名**分派 `plugins.bundle.config`。 */
const PACKAGE_NAME = '@dreamariner/dsh-notify'

/** configForms 服务的结构面（第三方插件不能值导入官方 client 包）。 */
interface ConfigFormsLike {
  get: <T>(namespace: string) => ConfigFormLike<T>
}

/** 一条通知载荷（与宿主侧 wire 契约同形）。 */
interface NotifyPayload {
  title: string
  body: string
  kind: string
  /** 触发通知的会话 id，点击横幅时据此切回该会话。 */
  sessionId?: string
  /** 提示音种类；缺省按 `system` 处理。 */
  sound?: SoundKind
  /** 提示音音量（0..1），只对 whale 生效。 */
  soundVolume?: number
}

/** 客户端侧用到的 Remote 命名空间形状。 */
interface NotifyNamespace {
  notifications: (signal?: AbortSignal) => AsyncIterable<NotifyPayload> & { dispose: () => void }
}

/** 客户端 ctx 的最小形状。 */
interface ClientContext {
  remote?: {
    $mount: (info: unknown) => Promise<() => void>
  }
  effect?: (fn: () => (() => void) | void, label: string) => void
  inject?: (keys: string[], callback: (scoped: unknown) => void) => void
  /** 可选服务查找（uiWorkspace 是可选服务，取不到就只唤起窗口）。 */
  get?: (name: string) => unknown
  /** 插槽注册（顶层 inject 已声明 `slots`，到这里一定有）。 */
  slots: {
    inject: (name: string, callback: () => unknown) => unknown
    register: (options: unknown, component: unknown) => unknown
  }
  /** 配置表单服务（顶层 inject 已声明 `configForms`）。 */
  configForms?: ConfigFormsLike
}

/** Electron 渲染进程（应用自己的窗口）。 */
function inElectron(): boolean {
  return typeof navigator !== 'undefined' && /Electron/i.test(navigator.userAgent)
}

/**
 * 弹一条系统通知，并按配置放提示音。
 * @param payload - 通知载荷。
 * @param onClick - 点横幅后的动作（切回触发通知的会话）。
 * @returns 是否真的弹出去了（弹不出去只记 warn：只有一条路，本次没有提醒）。
 */
function postNotification(payload: NotifyPayload, onClick: (sessionId: string) => void): boolean {
  if (typeof Notification === 'undefined') return false
  try {
    if (Notification.permission === 'denied') return false
    // 普通浏览器里权限还是 default 时不弹：会弹权限询问框，打断正在做的事。
    if (Notification.permission === 'default' && !inElectron()) return false
    const notification = new Notification(payload.title, notificationOptions(payload))
    // whale 档下系统提示音已静音（silent: true），这里补上合成的鲸鱼音。
    // 合成失败（环境不支持 / 自动播放策略）不影响横幅，所以不看返回值。
    playSound(payload.sound ?? 'system', { volume: payload.soundVolume })
    notification.onclick = () => {
      // 点横幅：先把窗口拉到前台（macOS 激活应用后由桌面端 focusPrimaryWindow 兜底），
      // 再切回这条通知对应的会话。
      try { window.focus() } catch { /* 聚焦失败不影响已弹出的通知 */ }
      if (payload.sessionId !== undefined) {
        onClick(payload.sessionId)
      } else {
        console.info('[dsh-notify] 点横幅（载荷里没有会话 id，只唤起窗口）')
      }
    }
    return true
  } catch {
    return false
  }
}

export function apply(rawCtx: unknown): void {
  const ctx = rawCtx as ClientContext
  const remote = ctx.remote
  if (remote === undefined || typeof remote.$mount !== 'function') {
    throw new Error('[dsh-notify] ctx.remote 不可用:inject 白名单声明与宿主实际提供的服务不一致')
  }

  // $mount 与 inject 的顺序：mount 先行（不阻塞），scoped 注入在命名空间就绪后回调。
  const mounted = remote.$mount(TYPERT_REMOTE)
    .then((dispose) => { ctx.effect?.(() => dispose, 'dsh-notify: unmount remote'); return dispose })
    .catch((error: unknown) => { console.error('[dsh-notify] $mount 失败', error) })

  // 点横幅后切回触发通知的会话：uiWorkspace 是可选服务，取不到就只唤起窗口。
  // ⚠ 服务在**点击那一刻**才查（不是装载时）：web 模式下插件 client 装载得比
  //   ui-workspace 早，装载时查不到不等于点击时也没有。
  const openSession = (sessionId: string): void => {
    const uiWorkspace = ctx.get?.('uiWorkspace') as UiWorkspaceLike | undefined
    const result = jumpToSession(sessionId, uiWorkspace)
    if (result.outcome === 'opened') {
      console.info(`[dsh-notify] 点横幅 → 已切回会话：${sessionId}`)
      return
    }
    if (result.outcome === 'no-service') {
      console.warn('[dsh-notify] 点横幅：客户端没有 uiWorkspace 服务，只唤起窗口，切不回会话')
      return
    }
    if (result.outcome === 'failed') {
      console.error('[dsh-notify] 切回会话失败', result.error)
    }
  }

  console.info('[dsh-notify] 客户端就绪：已接入通知流')

  // 插件详情页的配置面板（issue 002）。
  //
  // ⚠ 三件必须自己做的事（官方 bundle 组件同样如此，见
  //   experimental/client-ui-cot-translation 的 mount.ts）：
  //   ① `plugins.bundle.config` 插槽渲染时**不给 form prop**（只有 plugins.row.config 给），
  //      所以面板得自己向 configForms 要一份；
  //   ② 插槽 key 是**包名** `@dreamariner/dsh-notify`（PluginManagerPage 传 pkg.name），
  //      而 settings namespace 是**条目 id** `dsh-notify`，两者不同名；
  //   ③ 表单实例由本插件创建、本插件释放（ConfigForms 按 namespace 缓存实例，
  //      别处可能还在用，不能交给组件在卸载时 dispose）。
  const forms = ctx.configForms as ConfigFormsLike | undefined
  if (forms === undefined) {
    console.warn('[dsh-notify] 没有 configForms 服务，配置面板不挂载（通知不受影响）')
  } else {
    const form = forms.get<Record<string, unknown>>(SETTINGS_NAMESPACE)
    ctx.effect?.(() => () => { form.dispose() }, 'dsh-notify: config form')
    ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
      name: 'plugins.bundle.config',
      key: PACKAGE_NAME,
    }, () => <ConfigPanel form={form} />))
  }

  ctx.inject?.(['remote.notify'], (scoped: unknown) => {
    void mounted
    const namespace = (scoped as { remote?: { notify?: NotifyNamespace } }).remote?.notify
    if (namespace === undefined) {
      console.error('[dsh-notify] remote.notify 命名空间不可用，通知不会弹出')
      return
    }

    ctx.effect?.(() => {
      const handle = namespace.notifications()
      void (async () => {
        for await (const payload of handle) {
          const posted = postNotification(payload, openSession)
          if (!posted) {
            // 没有第二路可走：通知权限没给或被拒时，这次就没有提醒。
            console.warn('[dsh-notify] 系统通知发不出去（通知权限未给或被拒），本次不提醒')
          } else {
            console.info(`[dsh-notify] 已弹系统通知：${payload.title} · 会话=${payload.sessionId ?? '无'}`)
          }
        }
      })().catch((error: unknown) => { console.error('[dsh-notify] 通知流中断', error) })
      return () => { handle.dispose() }
    }, 'dsh-notify: notification stream')
  })
}
