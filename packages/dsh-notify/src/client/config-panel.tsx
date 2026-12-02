// @dreamariner/dsh-notify :: 配置面板（插件详情页的可视化 UI）
//
// 为什么要有它：9 个配置参数原本只能改 profile 的 cordis.patch.yml 再重启。
// 音效尤其不合理：改完得重启、跑一轮真实对话才听得到。（issue 002）
//
// 组件来源：dsh-ui-cell 复制件（`./ui/`）。第三方 DSH 插件禁止 load 官方 client 包，
// sanctioned 路径是复制源码进插件；类名已加 `dnt-` 前缀，跨组件唯一。
//
// 数据流：
//   configForms.get('dsh-notify')  ← 宿主 settings 服务，本面板自己取（见 index.tsx）
//     ↓ form.subscribe / form.getSnapshot()（accepted 值 + revision）
//   用户编辑，进本地草稿
//     ↓ form.mutate(ops, revision)
//   宿主写 profile 的 cordis.patch.yml
//     ↓ 配置字段全是 volatile 的：宿主原地刷新快照，**不重挂插件**
//   下一次回合判定就能读到新值（不用重启）
//
// ⚠ 两个容易踩的点：
//   ① 插槽 props 里**没有 form**（`plugins.bundle.config` 渲染时只给 view），
//      所以 form 由外部注入，本组件不从 props 读。
//   ② 插槽 key 是包名，settings namespace 是条目 id `dsh-notify`，两者不同名。

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { NotifyConfig, SoundKind } from '../config.ts'
import { playSound } from './sound.ts'
import { injectStyles } from './ui-styles.ts'
import { Switch } from './ui/switch.tsx'
import { Checkbox } from './ui/checkbox.tsx'
import { Slider } from './ui/slider.tsx'
import { Select } from './ui/select.tsx'
import { Input } from './ui/input.tsx'
import { Field } from './ui/field.tsx'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from './ui/card.tsx'
import { Button } from './ui/button.tsx'
import { Separator } from './ui/separator.tsx'

/** 宿主推下来的表单状态（形状见 DSH 的 `ConfigFormSnapshot`）。 */
export interface FormSnapshotLike {
  status: 'loading' | 'ready' | 'unavailable'
  value: Record<string, unknown> | undefined
  revision: number | undefined
  writable: boolean
}

/** 一条 mutate 操作（形状见 DSH 的 `SettingsPathOpView`）。 */
type PathOp =
  | { op: 'set'; path: string[]; value: unknown }
  | { op: 'unset'; path: string[] }

/**
 * 宿主配置表单的**结构面**（第三方插件不能值导入官方 client 包，只能按形状声明）。
 * 对应 `@deepseek-ai/dsh-client-ui-settings/client` 的 `ConfigForm<T>`。
 */
export interface ConfigFormLike<T = Record<string, unknown>> {
  getSnapshot(): FormSnapshotLike & { value: T | undefined }
  subscribe(listener: () => void): () => void
  mutate(ops: readonly PathOp[], expectedRevision?: number): Promise<boolean>
  /**
   * 释放订阅。
   * ⚠ 必须由**创建者**调（index.tsx 的 ctx.effect），不能让面板组件在卸载时调：
   *   ConfigForms 的表单是按 namespace 缓存的，别处可能还在用同一个实例。
   */
  dispose(): void
}

/** 插槽 owner 传下来的 props（注意：没有 form）。 */
export interface ConfigPanelProps {
  /** `summary` 只渲染一句话（插件卡片用），`page` 渲染完整表单。 */
  readonly view?: 'summary' | 'page'
  /** 宿主配置表单句柄，由 index.tsx 从 configForms 取来注入。 */
  readonly form?: ConfigFormLike | undefined
}

/** 可以通知的回合结束原因（宿主 turn/end 的全集）。 */
const NOTIFY_KINDS: ReadonlyArray<{ value: string; label: string; hint: string }> = [
  { value: 'completed', label: '正常完成', hint: '默认开启' },
  { value: 'error', label: '出错结束', hint: '默认开启' },
  { value: 'max-tokens', label: '达到输出上限', hint: '' },
  { value: 'blocked', label: '被阻塞', hint: '' },
  { value: 'aborted', label: '被中止', hint: '人自己按停的，开了会吵' },
  { value: 'interrupted', label: '被中断', hint: '' },
  { value: 'forked', label: '被派生', hint: '' },
]

/** 音效选项。 */
const SOUND_OPTIONS: ReadonlyArray<{ value: SoundKind; label: string }> = [
  { value: 'none', label: '静音' },
  { value: 'system', label: '系统提示音' },
  { value: 'whale', label: '鲸鱼音（默认）' },
]

/** 把宿主给的值收成强类型配置；缺字段用默认值兜底。 */
function normalize(raw: Record<string, unknown> | undefined): NotifyConfig {
  const read = <K extends keyof NotifyConfig>(key: K, fallback: NotifyConfig[K]): NotifyConfig[K] =>
    (raw?.[key] ?? fallback) as NotifyConfig[K]
  return {
    enabled: read('enabled', true),
    notifyKinds: read('notifyKinds', ['completed', 'error']),
    includeSubagents: read('includeSubagents', false),
    minDurationMs: read('minDurationMs', 0),
    title: read('title', 'DSH'),
    showSummary: read('showSummary', true),
    summaryMaxChars: read('summaryMaxChars', 120),
    sound: read('sound', 'whale'),
    soundVolume: read('soundVolume', 0.5),
  }
}

/** 把本地草稿转成宿主要的一组 mutate 操作（只发有变化的字段）。 */
function toOps(draft: NotifyConfig, accepted: NotifyConfig): Array<{ op: 'set'; path: string[]; value: unknown }> {
  const ops: Array<{ op: 'set'; path: string[]; value: unknown }> = []
  for (const key of Object.keys(draft) as Array<keyof NotifyConfig>) {
    if (JSON.stringify(draft[key]) !== JSON.stringify(accepted[key])) {
      ops.push({ op: 'set', path: [key], value: draft[key] })
    }
  }
  return ops
}

/**
 * 渲染配置面板。
 * @param props.view - `summary` 只渲染一句话（插件卡片用），`page` 渲染完整表单。
 * @param props.form - 宿主配置表单句柄；缺省时说明宿主没有提供配置面。
 * @returns 面板元素，或摘要文本。
 */
export function ConfigPanel({ view = 'page', form }: ConfigPanelProps) {
  // 样式必须在任何组件渲染前注入；injectStyles 返回配对的 dispose（引用计数，
  // 面板卸载时计数减一，归零才移除共享块，见 issue 044）
  useEffect(() => injectStyles(), [])

  // 订阅宿主表单：首帧用 getSnapshot()，之后随 subscribe 更新。
  // 不用 useSyncExternalStore 是因为要兼容没有 form 的情况（getServerSnapshot 用不上）。
  const [snapshot, setSnapshot] = useState<FormSnapshotLike | undefined>(() => form?.getSnapshot())
  useEffect(() => {
    if (form === undefined) return
    setSnapshot(form.getSnapshot())
    return form.subscribe(() => { setSnapshot(form.getSnapshot()) })
  }, [form])

  const accepted = useMemo(() => normalize(snapshot?.value), [snapshot?.value])
  const [draft, setDraft] = useState<NotifyConfig>(accepted)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string | undefined>(undefined)

  // 宿主推来新值（首次装载、或保存成功后的回推）时，草稿跟随
  useEffect(() => { setDraft(accepted) }, [accepted])

  const dirty = useMemo(() => toOps(draft, accepted).length > 0, [draft, accepted])

  const patch = useCallback((next: Partial<NotifyConfig>) => {
    setDraft(current => ({ ...current, ...next }))
    setMessage(undefined)
  }, [])

  const toggleKind = useCallback((kind: string, on: boolean) => {
    setDraft(current => {
      const set = new Set(current.notifyKinds)
      if (on) set.add(kind)
      else set.delete(kind)
      // 保持 NOTIFY_KINDS 的稳定顺序，避免每次保存都因为顺序不同被判定为「有变化」
      return { ...current, notifyKinds: NOTIFY_KINDS.map(k => k.value).filter(v => set.has(v)) }
    })
    setMessage(undefined)
  }, [])

  const save = useCallback(async () => {
    if (form === undefined) return
    const ops = toOps(draft, accepted)
    if (ops.length === 0) return
    setSaving(true)
    setMessage(undefined)
    try {
      const ok = await form.mutate(ops, snapshot?.revision)
      setMessage(ok ? '已保存（立即生效，不用重启）' : '保存被拒：宿主不接受这次修改（可能配置不可写；若刚热更新过插件，刷新窗口后重试）')
    } catch (error) {
      setMessage(`保存失败：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setSaving(false)
    }
  }, [accepted, draft, form, snapshot?.revision])

  const preview = useCallback(() => {
    const played = playSound('whale', { volume: draft.soundVolume })
    if (!played) setMessage('试听失败：当前环境不支持 Web Audio，或被浏览器自动播放策略挡住')
  }, [draft.soundVolume])

  if (view === 'summary') {
    return <span>回合结束时发系统通知（音效：{SOUND_OPTIONS.find(o => o.value === accepted.sound)?.label ?? accepted.sound}）</span>
  }

  if (form === undefined) return <p>没有可编辑的配置：这个宿主没有提供 configForms 服务。</p>
  if (snapshot?.status === 'loading' || snapshot === undefined) return <p>正在读取配置…</p>
  if (snapshot.status === 'unavailable') return <p>配置不可用：宿主没有把这个插件的配置暴露给客户端。</p>

  const disabled = saving || snapshot.writable === false
  const numberValue = (n: number): string => (Number.isFinite(n) ? String(n) : '')

  return (
    <div>
      {/* 配置区标题 + 分割线。
          为什么必须有：插件详情页把「详细介绍」（README 全文）和这个配置区依次排在
          一个 32px 间距的列里（宿主 PluginManagerPage.module.css 的 .detailSections），
          中间没有任何分隔。结果是 README 最后一段话下面直接接上一张卡片，
          看不出「从这里开始是能改的配置」。

          分割线加重到 border-l2：separator 复制件默认用 border-l3（0.5px），
          在这个页面底色上几乎看不见，起不到分界作用。改的是调用处样式，
          不动复制件本身（复制件归 dsh-ui-cell 所有，改了下次 add 会被覆盖）。

          间距：三段都用 32px（--dsh-space-32），与宿主的节间距同节奏
          （.detailSections 的 gap 也是 32px）。之前是「32 / 12 / 16」三种混排，
          视觉上像随便挤出来的三块；统一成一种之后读起来是干净的两层：
          分割线上方 32 → [标题+说明] → 32 → 卡片。标题与说明之间仍用 4px，
          因为它们是一个整体（标题+副标题），不是并列的两块。 */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--dsh-space-32)' }}>
        <Separator style={{ background: 'var(--dsw-alias-border-l2)', height: '1px' }} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--dsh-space-4)' }}>
          <h3 style={{
            margin: 0,
            font: 'var(--dsw-font-l-20)',
            color: 'var(--dsw-alias-label-primary)',
          }}>
            配置
          </h3>
          <p style={{
            margin: 0,
            font: 'var(--dsw-font-s-14)',
            color: 'var(--dsw-alias-label-secondary)',
          }}>
            修改配置后点保存立即生效。
          </p>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--dsh-space-16)', marginTop: 'var(--dsh-space-32)' }}>
        <Card>
          <CardHeader>
            <CardTitle>通知规则</CardTitle>
            <CardDescription>什么情况下发通知。</CardDescription>
          </CardHeader>
          <CardContent>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--dsh-space-16)' }}>
              <Field label="启用通知" description="关掉后插件仍然装载，但一条通知也不发。">
                <Switch
                  checked={draft.enabled}
                  onChange={next => { patch({ enabled: next }) }}
                  label="启用通知"
                  disabled={disabled}
                />
              </Field>

              {/* 多选用复选框，不用开关：开关表示「一个东西开或关」，一排开关读起来像
                  七个独立开关；复选框才是「从这几项里勾若干项」的正确语义。
                  说明放在标题行右侧，不放在组下方：Field 的 description 渲染在 children
                  之后，夹在复选框组与下一项之间会被读成下一项的说明。 */}
              <Field label={(
                <span>
                  通知哪些结束原因
                  <span style={{ marginLeft: 'var(--dsh-space-8)', font: 'var(--dsw-font-xs-13)', color: 'var(--dsw-alias-label-tertiary)' }}>
                    勾选的才发通知
                  </span>
                </span>
              )}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--dsh-space-8) var(--dsh-space-20)' }}>
                  {NOTIFY_KINDS.map(({ value, label, hint }) => (
                    <span key={value} style={{ display: 'inline-flex', alignItems: 'baseline', gap: 'var(--dsh-space-4)' }}>
                      <Checkbox
                        checked={draft.notifyKinds.includes(value)}
                        onChange={next => { toggleKind(value, next) }}
                        label={label}
                        disabled={disabled}
                        title={hint === '' ? undefined : hint}
                      />
                      {hint !== '' && (
                        <span style={{ font: 'var(--dsw-font-xs-13)', color: 'var(--dsw-alias-label-tertiary)' }}>（{hint}）</span>
                      )}
                    </span>
                  ))}
                </div>
              </Field>

              <Field label="子代理也通知" description="默认关。开了以后一轮里可能弹好几次。">
                <Switch
                  checked={draft.includeSubagents}
                  onChange={next => { patch({ includeSubagents: next }) }}
                  label="子代理也通知"
                  disabled={disabled}
                />
              </Field>

              <Field label="最短耗时（毫秒）" description="低于这个耗时的回合不发通知。0 表示不限。">
                <Input
                  value={numberValue(draft.minDurationMs)}
                  onChange={event => {
                    const n = Number(event.target.value)
                    patch({ minDurationMs: Number.isFinite(n) && n >= 0 ? n : 0 })
                  }}
                  disabled={disabled}
                  inputMode="numeric"
                />
              </Field>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>通知内容</CardTitle>
            <CardDescription>横幅上显示什么。</CardDescription>
          </CardHeader>
          <CardContent>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--dsh-space-16)' }}>
              <Field label="标题" description="会话有标题时会拼在后面，显示为「标题 · 会话名」。">
                <Input
                  value={draft.title}
                  onChange={event => { patch({ title: event.target.value }) }}
                  disabled={disabled}
                />
              </Field>

              <Field label="正文显示摘要" description="关掉后只按结束原因显示一句兜底文案。">
                <Switch
                  checked={draft.showSummary}
                  onChange={next => { patch({ showSummary: next }) }}
                  label="正文显示摘要"
                  disabled={disabled}
                />
              </Field>

              <Field label="摘要字数上限" description="超出的部分会被省略号截断。最小 1。">
                <Input
                  value={numberValue(draft.summaryMaxChars)}
                  onChange={event => {
                    const n = Number(event.target.value)
                    patch({ summaryMaxChars: Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1 })
                  }}
                  disabled={disabled || !draft.showSummary}
                  inputMode="numeric"
                />
              </Field>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>提示音</CardTitle>
            <CardDescription>横幅弹出时的声音。</CardDescription>
          </CardHeader>
          <CardContent>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--dsh-space-16)' }}>
              <Field
                label="音效"
                description="「鲸鱼音」由插件实时合成，不占额外文件；选它时会自动静音系统提示音，避免两声响。"
              >
                <Select
                  value={draft.sound}
                  onChange={event => { patch({ sound: event.target.value as SoundKind }) }}
                  options={SOUND_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
                  disabled={disabled}
                />
              </Field>

              <Field
                label={`音量　${Math.round(draft.soundVolume * 100)}%`}
                description={draft.sound === 'whale'
                  ? '只对插件合成的鲸鱼音生效。最终音量还要乘系统音量。'
                  : '当前音效不使用这个音量（只有鲸鱼音使用）。'}
              >
                <Slider
                  value={draft.soundVolume}
                  min={0}
                  max={1}
                  step={0.05}
                  onValueChange={next => { patch({ soundVolume: next }) }}
                  disabled={disabled || draft.sound !== 'whale'}
                />
              </Field>

              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--dsh-space-8)' }}>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={preview}
                  disabled={draft.sound !== 'whale'}
                >
                  试听音效
                </Button>
                <span style={{ font: 'var(--dsw-font-xs-13)', color: 'var(--dsw-alias-label-tertiary)' }}>
                  {draft.sound === 'whale'
                    ? '不用保存、不用重启，直接听当前音量。'
                    : '只有「鲸鱼音」能试听，其余档位的声音由系统负责。'}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--dsh-space-12)', marginTop: 'var(--dsh-space-16)' }}>
        <Button variant="primary" onClick={() => { void save() }} disabled={disabled || !dirty}>
          {saving ? '保存中…' : '保存'}
        </Button>
        <Button
          variant="ghost"
          onClick={() => { setDraft(accepted); setMessage(undefined) }}
          disabled={disabled || !dirty}
        >
          放弃改动
        </Button>
        {message !== undefined && (
          <span style={{ font: 'var(--dsw-font-s-14)', color: 'var(--dsw-alias-label-secondary)' }}>{message}</span>
        )}
        {snapshot.writable === false && (
          <span style={{ font: 'var(--dsw-font-s-14)', color: 'var(--dsw-alias-state-warn-primary)' }}>
            宿主当前不允许写配置
          </span>
        )}
      </div>
    </div>
  )
}
