// @dreamariner/dsh-notify :: 真机验收脚本
//
// 干什么：连本机 DSH 实例，往一个**固定的验收会话**里发一条提示词，等这一回合
// 跑完，然后读插件自己的日志文件，看通知到底有没有发出去、发的是什么正文。
//
// 为什么用固定会话而不是每次新建：每次新建会在会话列表里堆一串无用会话
// （2026-11-27 实测堆了 21 个）。脚本把会话 id 记在 $DSH_HOME/verify-notify-session，
// 第一次建完就复用；要重建就删掉那个文件。
//
// 为什么自己写而不是看屏幕：通知弹窗只有人眼能确认，脚本只能确认「决策走到了
// 发送这一步」；两者合起来才算验收通过。
//
// 用法：node scripts/verify-notify.mjs [提示词]
// 依赖：实例在跑（pnpm dsh:status），插件已装载（pnpm dsh:probe）。

import { readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh')
const LOG = join(DSH_HOME, 'logs', 'dsh-notify.log')
const SESSION_FILE = join(DSH_HOME, 'verify-notify-session')
const PROMPT = process.argv[2] || '请只回复两个字：收到'
const TIMEOUT_MS = 120_000

/** 读实例状态文件里的地址与 token。 */
function instance() {
  const state = JSON.parse(readFileSync(join(DSH_HOME, 'dsh-instance.json'), 'utf8'))
  if (typeof state.url !== 'string') throw new Error('dsh-instance.json 里没有 url')
  return state.url
}

/** 拿会话 cookie（token 换 cookie，DSH 的 web 通道靠它鉴权）。 */
async function cookie(base, token) {
  const res = await fetch(`${base}/?token=${token}`, { redirect: 'manual' })
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
}

/** 调一次客户端 RPC。 */
async function call(base, ck, method, args) {
  const res = await fetch(`${base}/api/${method}`, {
    method: 'POST',
    headers: { cookie: ck, 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'client-request',
      rpcId: `verify-${Date.now()}`,
      method,
      payload: { args },
    }),
    signal: AbortSignal.timeout(30_000),
  })
  const body = await res.json()
  if (!body.result?.ok) {
    throw new Error(`${method} 失败：${body.result?.error?.code ?? ''} ${body.result?.error?.message ?? res.status}`)
  }
  return body.result.value
}

/** 读日志文件现有内容（可能还不存在）。 */
function logSoFar() {
  try { return readFileSync(LOG, 'utf8') } catch { return '' }
}

const url = instance()
const base = new URL(url).origin
const token = new URL(url).searchParams.get('token')
console.log(`[verify] 实例 ${base}`)

const ck = await cookie(base, token)
const before = logSoFar()

/**
 * 取验收会话 id：优先复用记下的那个；没有或是 `--new` 时建一个新的并记下。
 * 复用是否有效由投递那一步验证（会话被归档/清掉时投递失败，脚本会重建一次）。
 */
function savedSession() {
  if (process.argv.includes('--new')) return undefined
  try {
    const saved = readFileSync(SESSION_FILE, 'utf8').trim()
    return saved === '' ? undefined : saved
  } catch {
    return undefined
  }
}

/** 新建验收会话并记下 id。 */
async function createSession() {
  const created = await call(base, ck, 'session/create', { request: { cwd: DSH_HOME } })
  writeFileSync(SESSION_FILE, created.sessionId, 'utf8')
  console.log(`[verify] 新建验收会话 ${created.sessionId}（后续复用，删 ${SESSION_FILE} 可重建）`)
  return created.sessionId
}

/** 往指定会话投递提示词。 */
async function deliver(sessionId) {
  return call(base, ck, 'session/prompt', {
    request: {
      requestId: `verify-${Date.now()}`,
      sessionId,
      mode: 'queue',
      content: [{ type: 'text', text: PROMPT }],
      clientTimeZone: 'Asia/Shanghai',
    },
  })
}

let sessionId = savedSession()
if (sessionId !== undefined) {
  console.log(`[verify] 复用验收会话 ${sessionId}（要重建加 --new）`)
  try {
    await deliver(sessionId)
  } catch (error) {
    console.log(`[verify] 旧会话不可用（${error.message}），重建一个`)
    sessionId = await createSession()
    await deliver(sessionId)
  }
} else {
  sessionId = await createSession()
  await deliver(sessionId)
}

console.log('[verify] 提示词已投递，等回合结束…')

const started = Date.now()
let hit = null
while (Date.now() - started < TIMEOUT_MS) {
  await new Promise((resolve) => { setTimeout(resolve, 2000) })
  const fresh = logSoFar().slice(before.length)
  const lines = fresh.split('\n').filter((line) => line.trim() !== '')
  const decided = lines.find((line) => line.includes('已通知') || line.includes('不通知') || line.includes('通知发送失败'))
  if (decided !== undefined) { hit = decided; break }
}

// 退出走 exitCode 哨兵，不直接 process.exit：脚本全程有 fetch（RPC 调实例），
// Windows 上带着未排空的套接字句柄直接 exit 会撞 libuv 断言（0xC0000409）。
if (hit === null) {
  console.error('[verify] ✗ 超时：日志里没有出现本回合的决策记录（回合可能还在跑）')
  console.error(`[verify] 日志文件：${LOG}`)
  process.exitCode = 1
} else {
  const notified = hit.includes('已通知')
  console.log(`[verify] ${notified ? '✓ 已发通知' : '✗ 未发通知'} ${hit}`)
  console.log(notified
    ? '[verify] 请看一眼屏幕，确认 macOS 横幅真的弹出来了'
    : '[verify] 插件记录了不通知的原因（见上面 reason 码），按预期即验收通过')
  process.exitCode = notified ? 0 : 2
}
