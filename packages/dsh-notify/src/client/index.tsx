// @dreamariner/dsh-notify :: 浏览器半边入口
//
// 职责：接住宿主推来的通知载荷，用系统的 Notification API 弹横幅；点了横幅就切回
// 触发这条通知的会话。
//
// 为什么在客户端发：桌面端（Electron）的渲染进程发出来的横幅，归属就是应用本身
// （显示「DeepSeek Harness」），点一下系统会激活应用（macOS 靠 activate 事件、
// Windows 靠系统的应用激活），桌面端的 focusPrimaryWindow 逻辑把窗口拉到前台。
// 宿主侧兜底无论用什么实现，横幅归属都是别的进程（macOS 的 osascript 归属
// 「脚本编辑器」），点它唤起的也是那个进程——这正是没有兜底通道的原因。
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
 * 只有 `remote`（通知流）是硬依赖：没有它就没有通知，插件不激活是对的。
 *
 * `slots` 与 `configForms` **不写在这里**，走下面的 `ctx.inject(['slots', 'configForms'], ...)`
 * 做可选注入。两个理由：
 *   ① 失败模式：写进顶层 inject 时，宿主缺任一项 → fiber INACTIVE → **连通知都不发**，
 *      而且用户看不出原因（插件就是没起来）。本插件的主功能是通知，不该被配置界面绑架；
 *      走 ctx.inject 时最坏只是配置面板不出现，通知照常。
 *   ② 不会静默失败：ctx.inject 的回调只在两个服务**都就绪**时执行，进去以后
 *      `ctx.slots` / `ctx.configForms` 一定有值，不需要可选链（可选链才是真正会吞错的写法）。
 *
 * 曾经的坑（2026-11-27）：用 `ctx.slots?.inject?.()` 且没声明 inject，可选链把插槽注册
 * 静静吞掉——插件照常工作、日志干净、配置页空白，排查成本极高。
 */
export const inject = ['remote']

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
  /** 提示音种类；缺省按 `whale`（配置默认档）处理。 */
  sound?: SoundKind
  /** 提示音音量（0..1），只对 whale 生效。 */
  soundVolume?: number
}

/** 客户端侧用到的 Remote 命名空间形状。 */
interface NotifyNamespace {
  notifications: (signal?: AbortSignal) => AsyncIterable<NotifyPayload> & { dispose: () => void }
}

/** 插槽注册服务的结构面（第三方插件不能值导入官方 client 包）。 */
interface SlotsLike {
  inject: (name: string, callback: () => unknown) => unknown
  register: (options: unknown, component: unknown) => unknown
}

/** 客户端 ctx 的最小形状。 */
interface ClientContext {
  remote?: {
    $mount: (info: unknown) => Promise<() => void>
  }
  effect?: (fn: () => (() => void) | void, label: string) => void
  /**
   * 可选注入：`keys` 里的服务全部就绪后回调，作用域 ctx 上它们一定有值。
   * 插槽与配置表单走这条（见文件头 `inject` 常量的注释）。
   */
  inject?: (keys: string[], callback: (scoped: unknown) => void) => void
  /** 可选服务查找（uiWorkspace 是可选服务，取不到就只唤起窗口）。 */
  get?: (name: string) => unknown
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
    playSound(payload.sound ?? 'whale', { volume: payload.soundVolume })
    notification.onclick = () => {
      // 点横幅：先把窗口拉到前台（macOS 激活应用、Windows 的 toast 点击同样会激活
      // 应用窗口，focusPrimaryWindow 兜底），再切回这条通知对应的会话。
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
  // 为什么用 ctx.inject 而不是顶层 inject：见文件头 `inject` 常量的注释（主功能不该被
  // 配置界面绑架）。回调在 slots + configForms 都就绪时执行，进去以后两者一定有值。
  //
  // ⚠ 三件必须自己做的事（官方 bundle 组件同样如此，见
  //   experimental/client-ui-cot-translation 的 mount.ts）：
  //   ① `plugins.bundle.config` 插槽渲染时**不给 form prop**（只有 plugins.row.config 给），
  //      所以面板得自己向 configForms 要一份；
  //   ② 插槽 key 是**包名** `@dreamariner/dsh-notify`（PluginManagerPage 传 pkg.name），
  //      而 settings namespace 是**条目 id** `dsh-notify`，两者不同名；
  //   ③ 表单实例**只取用、不释放**：`configForms.get()` 返回 ui-settings 按 namespace
  //      缓存的共享实例，生命周期归 ConfigForms（provider 释放时统一 dispose）。
  //      插件自己 dispose 会把缓存里的实例永久弄死（get 不会重建），客户端热替换
  //      （改 lib/client.js 即触发）之后保存恒失败，报「宿主拒绝了这次修改」。
  //      2026-11-29 实测：重建 client.js 后保存必失败，刷新窗口（provider 重建）才恢复。
  ctx.inject?.(['slots', 'configForms'], (scoped: unknown) => {
    const { slots, configForms } = scoped as { slots: SlotsLike; configForms: ConfigFormsLike }
    const form = configForms.get<Record<string, unknown>>(SETTINGS_NAMESPACE)
    slots.inject('plugins.bundle.config', () => slots.register({
      name: 'plugins.bundle.config',
      key: PACKAGE_NAME,
    }, () => <ConfigPanel form={form} />))
  })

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
