import { useEffect, useRef, useState } from 'react'
import type { ChatTurn, ConfigView, ModelSelection } from '../../shared/types'
import { providerIds, providers, type Provider } from '../../shared/providers'
import { Copy, Check } from 'lucide-react'
import { noDragStyle } from './lib/icons'

function label(provider: Provider, host: string): string {
  if (host === 'open.bigmodel.cn') return '智谱'
  return provider === 'custom' ? host : providers[provider].name
}

export function defaultSelection(view: ConfigView): ModelSelection {
  return { provider: view.provider, baseURL: view.baseURL, model: view.model }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return '地址无效'
  }
}

interface PickerProps {
  view: ConfigView
  active: ModelSelection
  busy: boolean
  messages: ChatTurn[]
  onSelect: (selection: ModelSelection | null) => void
}

export function ModelPicker({ view, active, busy, messages, onSelect }: PickerProps) {
  const [open, setOpen] = useState(false)
  const [choice, setChoice] = useState(active)
  const box = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const host = hostOf(active.baseURL)
  const profile = view.profiles[active.provider] ?? view
  const ready = profile.apiKeySet || ['127.0.0.1', 'localhost', '[::1]'].includes(host)
  const same = (s: ModelSelection) =>
    s.provider === view.provider && s.model === view.model && s.baseURL === view.baseURL
  const last = messages.at(-1)?.stats
  const answered = last?.host === host && last.requestedModel === active.model
  const state = busy
    ? '生成中'
    : !ready
      ? '未设置密钥'
      : answered
        ? '上次请求成功'
        : '已配置，尚未验证连接'
  useEffect(() => {
    if (!open) return
    menu.current?.focus()
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        toggle.current?.focus()
      }
    }
    window.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', escape)
    }
  }, [open])
  const options: ModelSelection[] = [defaultSelection(view)]
  for (const provider of providerIds) {
    const slot = view.profiles[provider]
    if (slot && provider !== view.provider)
      options.push({ provider, model: slot.model, baseURL: slot.baseURL })
  }
  const recent = new Set<string>()
  for (const msg of messages) {
    if (msg.stats?.provider === choice.provider && msg.stats.host === hostOf(choice.baseURL))
      recent.add(msg.stats.requestedModel)
  }
  recent.delete(choice.model)
  const apply = (s: ModelSelection) => {
    onSelect(same(s) ? null : s)
    setOpen(false)
    toggle.current?.focus()
  }
  return (
    <div
      ref={box}
      className="relative ml-auto min-w-0"
      style={noDragStyle()}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <button
        type="button"
        ref={toggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={'切换模型，' + label(active.provider, host) + ' ' + active.model + '，' + state}
        disabled={busy}
        onClick={() => {
          setChoice(active)
          setOpen(!open)
        }}
        title={host + ' · ' + active.model + ' · ' + state}
        className="model-button"
      >
        <span
          className={
            'size-1.5 shrink-0 rounded-full ' +
            (busy
              ? 'animate-pulse bg-sky-400'
              : !ready
                ? 'bg-amber-400'
                : answered
                  ? 'bg-emerald-400'
                  : 'bg-sky-400')
          }
        />
        <span className="truncate">
          {label(active.provider, host)} · {active.model}
        </span>
        <svg width="12" height="12" viewBox="0 0 12 12" className="shrink-0" aria-hidden="true">
          <path d="M2 4L6 8L10 4" stroke="currentColor" fill="none" strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <div
          ref={menu}
          role="dialog"
          aria-label="切换当前对话模型"
          tabIndex={-1}
          className="model-menu absolute top-9 right-0 z-30 overflow-auto overscroll-contain rounded-xl p-3 text-xs reveal"
        >
          <div className="flex items-center justify-between mb-2 text-[var(--sub)]">
            <span>选择服务 · 仅本次对话</span>
            <button
              type="button"
              className="text-[var(--blue)]"
              onClick={() => apply(defaultSelection(view))}
            >
              恢复默认
            </button>
          </div>
          {options.map((s) => {
            const selected = choice.provider === s.provider
            return (
              <button
                key={s.provider}
                type="button"
                aria-pressed={selected}
                onClick={() => setChoice(s)}
                className={
                  'mb-1 flex w-full items-center gap-2 rounded-lg p-2 text-left ' +
                  (selected ? 'bg-[var(--tint)] text-[var(--blue)]' : 'hover:bg-[var(--soft)]')
                }
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">
                    {label(s.provider, hostOf(s.baseURL))} · {s.model}
                    {same(s) ? '（默认）' : ''}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-[var(--sub)]">
                    {hostOf(s.baseURL)}
                  </span>
                </span>
                {selected && <span className="text-[var(--blue)]">✓</span>}
              </button>
            )
          })}
          <form
            className="mt-3 border-t border-[var(--line)] pt-3"
            onSubmit={(e) => {
              e.preventDefault()
              if (choice.model.trim()) apply({ ...choice, model: choice.model.trim() })
            }}
          >
            <label>
              模型 ID
              <input
                aria-label="模型 ID"
                value={choice.model}
                autoComplete="off"
                maxLength={200}
                onChange={(e) => setChoice({ ...choice, model: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2.5 py-2 font-mono text-[13px] outline-blue-500"
              />
            </label>
            {!!recent.size && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {[...recent]
                  .reverse()
                  .slice(0, 4)
                  .map((model) => (
                    <button
                      key={model}
                      type="button"
                      onClick={() => setChoice({ ...choice, model })}
                      className="max-w-full truncate rounded bg-[var(--soft)] px-2 py-1 text-[var(--sub)] hover:text-[var(--ink)]"
                    >
                      {model}
                    </button>
                  ))}
              </div>
            )}
            <p className="mt-2 text-[11px] leading-5 text-[var(--sub)]">
              下次提问会将原文或截图以及对话记录发给所选服务。
            </p>
            <div className="mt-2 flex justify-end gap-2">
              <button
                type="button"
                className="px-3 py-1.5 text-[var(--sub)]"
                onClick={() => {
                  setOpen(false)
                  toggle.current?.focus()
                }}
              >
                取消
              </button>
              <button disabled={!choice.model.trim()} className="primary">
                使用此模型
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}

function duration(ms: number) {
  return ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(2) + ' s'
}

export function AnswerFooter({
  message,
  children,
}: {
  message: ChatTurn
  children?: React.ReactNode
}) {
  const [copied, setCopied] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const details = useRef<HTMLDListElement>(null)
  useEffect(() => {
    if (expanded) details.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [expanded])
  const s = message.stats
  const usage = s?.usage
  const copy = async () => {
    await navigator.clipboard.writeText(message.content)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div className="mt-2 text-[11px] leading-5 text-[var(--sub)] whitespace-normal">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {s && (
          <button
            type="button"
            aria-expanded={expanded}
            title="查看本轮模型和用量详情"
            onClick={() => setExpanded(!expanded)}
            className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-left hover:text-[var(--ink)]"
          >
            <span className="max-w-full truncate">{s.reportedModel || s.requestedModel}</span>
            <span>· {duration(s.elapsedMs)}</span>
            <span>
              ·{' '}
              {usage?.total != null
                ? usage.total.toLocaleString() + ' Tokens'
                : usage
                  ? '部分用量'
                  : '用量未返回'}
            </span>
            <span aria-hidden="true">{expanded ? '⌃' : '⌄'}</span>
          </button>
        )}
        <button onClick={copy} className="inline-flex items-center gap-1 hover:text-[var(--blue)]">
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? '已复制' : '复制回答'}
        </button>
        {children}
      </div>
      {s && expanded && (
        <dl
          ref={details}
          className="scroll-mb-3 mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 rounded-lg bg-[var(--panel)] px-2.5 py-2 [overflow-wrap:anywhere] [&>dd]:text-[var(--ink)]"
        >
          <dt>服务</dt>
          <dd>
            {label(s.provider, s.host)} · {s.host}
          </dd>
          <dt>请求模型</dt>
          <dd>{s.requestedModel}</dd>
          <dt>接口返回模型</dt>
          <dd>{s.reportedModel || '未返回，以上显示请求模型'}</dd>
          <dt>响应时间</dt>
          <dd>
            {s.firstTextMs !== undefined && '首段 ' + duration(s.firstTextMs) + ' · '}总计{' '}
            {duration(s.elapsedMs)}
          </dd>
          <dt>Token 用量</dt>
          <dd>
            {usage
              ? '输入 ' +
                (usage.input ?? '—') +
                ' · 输出 ' +
                (usage.output ?? '—') +
                ' · 合计 ' +
                (usage.total ?? '—')
              : '服务未返回统计'}
          </dd>
        </dl>
      )}
    </div>
  )
}
