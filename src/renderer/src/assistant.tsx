import { useEffect, useRef, useState } from 'react'
import type { JSX, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type {
  AssistantInitPayload,
  ConfigView,
  ModelSelection,
  ChatTurn,
  TranslateEngine,
} from '../../shared/types'
import { api, ApiError } from './lib/api'
import { dragStyle, IconGlobe, IconText, IconSend, IconSpark } from './lib/icons'
import { defaultPrompts } from '../../shared/providers'
import { exportImage, translatedImage } from './lib/image'
import { ModelPicker, AnswerFooter, defaultSelection } from './ModelPicker'
import { ScrollView } from './ScrollView'
import './styles.css'

function Header({
  title,
  icon,
  children,
}: {
  title: string
  icon: ReactNode
  children?: ReactNode
}): JSX.Element {
  return (
    <div className="flex h-11 shrink-0 items-center gap-2 pr-3 pl-20" style={dragStyle()}>
      <span className="text-blue-400">{icon}</span>
      <span className="shrink-0 text-sm font-medium text-white/90">{title}</span>
      {children}
    </div>
  )
}

function OcrView({ init }: { init: AssistantInitPayload }) {
  const [text, setText] = useState('')
  const [status, setStatus] = useState('正在本机识别…')
  useEffect(() => {
    void api
      .ocr(init.image)
      .then((data) => {
        setText(data.text)
        setStatus(data.text ? '已在本机识别 · 可编辑' : '未识别到文字')
      })
      .catch((e) => setStatus(e.message))
  }, [init.image])
  return (
    <div className="flex flex-col h-full">
      <Header title="提取文字" icon={<IconText />} />
      <div className="flex flex-col flex-1 min-h-0 gap-4 px-4 pb-4">
        <img src={init.image} className="max-h-48 object-contain bg-black rounded-xl" alt="截图" />
        <textarea
          spellCheck={false}
          className="flex-1 min-h-0 resize-none rounded-xl bg-white/5 border border-white/10 p-4 text-sm leading-6 outline-blue-500"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setStatus('已编辑')
          }}
        />
        <div className="flex justify-between items-center text-xs text-white/60">
          <span>
            {status} · {text.length} 字符
          </span>
          <button
            disabled={!text}
            className="bg-blue-500 disabled:opacity-40 text-white px-4 py-2 rounded-lg"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text)
                setStatus('已复制')
              } catch {
                setStatus('复制失败，请手动复制')
              }
            }}
          >
            复制文字
          </button>
        </div>
      </div>
    </div>
  )
}

const ENGINE_KEY = 'snapmind.translateEngine'

function TranslateView({ init }: { init: AssistantInitPayload }): JSX.Element {
  const [engine, setEngine] = useState<TranslateEngine>(() => {
    try {
      return localStorage.getItem(ENGINE_KEY) === 'ai' ? 'ai' : 'local'
    } catch {
      return 'local'
    }
  })
  const [overlay, setOverlay] = useState(() => localStorage.getItem('snapmind.place') === 'yes')
  const [preview, setPreview] = useState('')
  const [status, setStatus] = useState<'loading' | 'done' | 'error'>('loading')
  const [result, setResult] = useState('')
  const [sourceText, setSourceText] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const reqSeq = useRef(0)

  const run = async (eng: TranslateEngine, place = overlay): Promise<void> => {
    const seq = ++reqSeq.current
    setStatus('loading')
    setPreview('')
    setError('')
    try {
      const res = await api.translate(init.image, undefined, eng, place)
      const image = place && res.blocks?.length ? await translatedImage(init.image, res.blocks) : ''
      if (image.startsWith('data:,') || (place && !image))
        throw new ApiError('无法生成译图，请使用普通翻译')
      if (seq !== reqSeq.current) return
      setPreview(image)
      setResult(res.translation)
      setSourceText(res.sourceText ?? '')
      setStatus('done')
    } catch (err) {
      if (seq !== reqSeq.current) return
      setError(err instanceof ApiError ? err.message : '翻译失败，请重试')
      setStatus('error')
    }
  }

  useEffect(() => {
    void run(engine)
    return () => {
      reqSeq.current++
    }
  }, [])

  const switchEngine = (eng: TranslateEngine): void => {
    if (eng === engine) return
    setEngine(eng)
    try {
      localStorage.setItem(ENGINE_KEY, eng)
    } catch {
      // localStorage 不可用时忽略
    }
    setResult('')
    setSourceText('')
    void run(eng)
  }

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(result)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // 剪贴板不可用时忽略
    }
  }

  return (
    <div className="flex h-full flex-col bg-[#0f1115]">
      <Header title="截图翻译" icon={<IconGlobe />} />
      <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4">
        <div className="flex shrink-0 items-center justify-between">
          <div className="flex rounded-lg bg-white/10 p-0.5 text-xs">
            <button
              onClick={() => switchEngine('ai')}
              className={`rounded-md px-2.5 py-1 transition-colors ${
                engine === 'ai' ? 'bg-blue-500 text-white' : 'text-white/60 hover:text-white'
              }`}
            >
              AI 模型
            </button>
            <button
              onClick={() => switchEngine('local')}
              className={`rounded-md px-2.5 py-1 transition-colors ${
                engine === 'local' ? 'bg-blue-500 text-white' : 'text-white/60 hover:text-white'
              }`}
            >
              本地离线
            </button>
          </div>
          <span className="text-[11px] text-white/50">
            {engine === 'local' ? '仅在本机处理' : overlay ? '提交识别文字' : '提交截图'}
          </span>
          <label
            title="按识别位置逐行重译，AI 模式只提交文字"
            className="flex items-center gap-2 text-xs text-white/75"
          >
            <input
              type="checkbox"
              className="accent-blue-500"
              checked={overlay}
              onChange={(e) => {
                localStorage.setItem('snapmind.place', e.target.checked ? 'yes' : 'no')
                setOverlay(e.target.checked)
                void run(engine, e.target.checked)
              }}
            />
            原位翻译
          </label>
        </div>
        <div className="flex max-h-44 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black">
          <img src={preview || init.image} alt="截图" className="max-h-44 max-w-full object-contain" />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-white/10 bg-white/[0.03] p-4">
          {status === 'loading' && <p className="text-sm text-white/50">正在识别并翻译…</p>}
          {status === 'error' && (
            <div className="space-y-3">
              <button
                className="text-xs text-blue-300"
                onClick={() => exportImage(init, init.image, 'ocr')}
              >
                仅提取原文
              </button>
              <p className="text-sm leading-6 text-red-400">{error}</p>
              <button
                onClick={() => void run(engine)}
                className="rounded-lg bg-white/10 px-3 py-1.5 text-xs text-white/80 hover:bg-white/15"
              >
                重试
              </button>
            </div>
          )}
          {status === 'done' && (
            <div className="space-y-3">
              {sourceText && (
                <div>
                  <p className="mb-1 text-[11px] text-white/40">识别原文（系统 OCR）</p>
                  <p className="text-xs leading-5 whitespace-pre-wrap text-white/50">{sourceText}</p>
                </div>
              )}
              <div>
                {sourceText && <p className="mb-1 text-[11px] text-white/40">译文</p>}
                <p className="text-[15px] leading-7 whitespace-pre-wrap text-white/90">{result}</p>
              </div>
            </div>
          )}
        </div>
        {status === 'done' && (
          <div className="flex justify-end gap-2 text-xs">
            {preview && (
              <>
                <button
                  className="rounded-lg bg-white/10 px-3 py-1.5"
                  onClick={() => exportImage(init, preview, 'pin')}
                >
                  贴回原位
                </button>
                <button
                  className="rounded-lg bg-white/10 px-3 py-1.5"
                  onClick={() => exportImage(init, preview, 'copy')}
                >
                  复制译图
                </button>
              </>
            )}
            <button
              onClick={() => void copy()}
              className="rounded-lg bg-blue-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-400"
            >
              {copied ? '已复制' : '复制译文'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function AskView({ init }: { init: AssistantInitPayload }): JSX.Element {
  const [messages, setMessages] = useState<ChatTurn[]>(init.messages ?? [])
  const [view, setView] = useState<ConfigView>()
  const [override, setOverride] = useState<ModelSelection | null>(null)
  const [configError, setConfigError] = useState('')
  const active = override ?? (view && defaultSelection(view))
  const suggestions = view?.prompts ?? defaultPrompts
  const [draft, setDraft] = useState('')
  const controller = useRef<AbortController | null>(null)
  useEffect(() => {
    let current = true
    let retry: number | undefined
    const refresh = async () => {
      try {
        if (controller.current) return
        window.clearTimeout(retry)
        const c = await api.getConfig()
        if (!current) return
        setView(c)
        setConfigError('')
      } catch (e) {
        if (current) {
          setConfigError(e instanceof ApiError ? e.message : '无法读取模型配置')
          retry = window.setTimeout(refresh, 4000)
        }
      }
    }
    void refresh()
    window.addEventListener('focus', refresh)
    return () => {
      current = false
      window.clearTimeout(retry)
      window.removeEventListener('focus', refresh)
      controller.current?.abort()
    }
  }, [])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const listRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, busy, draft])

  const send = async (text?: string): Promise<void> => {
    const q = (text ?? input).trim()
    if (!q || busy || !active || configError) return
    const history: ChatTurn[] = messages.map((m) => ({ role: m.role, content: m.content }))
    setMessages((prev) => [...prev, { role: 'user', content: q }])
    setInput('')
    setError('')
    setBusy(true)
    const request = new AbortController()
    controller.current = request
    setDraft('')
    try {
      const res = await api.ask(
        { image: init.image, question: q, history: history.slice(-40), selection: active },
        request.signal,
        (delta) => setDraft((v) => v + delta)
      )
      const next: ChatTurn[] = [
        ...messages,
        { role: 'user', content: q },
        {
          role: 'assistant',
          content: res.answer,
          stats: res.stats,
          sources: res.sources,
          warning: res.warning,
        },
      ]
      setMessages(next)
      if (init.historyId) window.api.updateHistory(init.historyId, next)
    } catch (err) {
      setMessages(messages)
      setInput(q)
      setError(
        request.signal.aborted
          ? '已停止生成'
          : err instanceof ApiError
            ? err.message
            : '请求失败，请重试'
      )
    } finally {
      setDraft('')
      controller.current = null
      setBusy(false)
    }
  }

  const onInputKey = (e: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void send()
    }
  }

  return (
    <div className="flex h-full flex-col bg-[#0f1115]">
      <Header title="AI 问答" icon={<IconSpark />}>
        {view && active ? (
          <ModelPicker
            view={view}
            active={active}
            busy={busy}
            messages={messages}
            onSelect={(s) => {
              setOverride(s)
              setError('')
            }}
          />
        ) : (
          <span className="ml-auto text-xs text-white/50">
            {configError ? '服务未连接' : '读取配置中…'}
          </span>
        )}
      </Header>
      {configError && (
        <div role="alert" className="mx-4 mb-2 text-xs text-amber-300">
          {configError}
        </div>
      )}
      <div className="px-4">
        <div className="flex max-h-32 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black">
          <img src={init.image} alt="截图" className="max-h-32 w-auto object-contain" />
        </div>
      </div>
      <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {messages.length === 0 && !busy && (
          <div className="pt-2">
            <p className="text-xs text-white/55">发送时会将截图提交给当前模型</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {suggestions.map((s, i) => (
                <button
                  key={i}
                  disabled={!active || !!configError}
                  onClick={() => void send(s)}
                  className="rounded-full border border-white/15 px-3 py-1 text-xs text-white/70 hover:bg-white/10"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
            <div
              className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm leading-6 whitespace-pre-wrap ${
                m.role === 'user' ? 'bg-blue-500 text-white' : 'bg-white/10 text-white/90'
              }`}
            >
              <div className="break-words [overflow-wrap:anywhere]">{m.content}</div>
              {m.warning && <p className="text-amber-300 text-xs">{m.warning}</p>}
              {m.sources && m.sources.length > 0 && (
                <div className="mt-2 space-y-1.5 border-t border-white/10 pt-2">
                  <p className="text-[11px] text-white/40">知识库引用</p>
                  {m.sources.map((src, j) => (
                    <div
                      key={j}
                      className="rounded-lg bg-black/30 p-2 text-[11px] leading-5 text-white/60"
                    >
                      <span className="text-blue-300">
                        [{j + 1}] {src.title}
                      </span>
                      <p className="line-clamp-2">{src.snippet}</p>
                      <p className="text-white/35">{src.source}</p>
                    </div>
                  ))}
                </div>
              )}
              {m.role === 'assistant' && <AnswerFooter message={m} />}
            </div>
          </div>
        ))}
        {busy && (
          <p className="rounded-xl bg-white/5 p-3 text-sm leading-6 whitespace-pre-wrap [overflow-wrap:anywhere]">
            {draft || '正在分析截图…'}
          </p>
        )}
        {error && (
          <div className="rounded-xl bg-red-500/10 px-3 py-2 text-xs leading-5 text-red-300">
            {error}
          </div>
        )}
      </div>
      <div className="shrink-0 border-t border-white/10 p-3">
        <div className="flex items-end gap-2">
          <textarea
            disabled={busy}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onInputKey}
            rows={1}
            placeholder="输入问题，Enter 发送（Shift+Enter 换行）"
            className="max-h-24 min-h-[38px] flex-1 resize-none rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder-white/30 outline-none focus:border-blue-500/60"
          />
          <button
            title={busy ? '停止生成' : '发送'}
            onClick={() => (busy ? controller.current?.abort() : void send())}
            disabled={!busy && (!active || !!configError || !input.trim())}
            className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-blue-500 text-white hover:bg-blue-400 disabled:opacity-40"
          >
            {busy ? <span className="h-3 w-3 bg-white rounded-sm" /> : <IconSend size={16} />}
          </button>
        </div>
      </div>
    </div>
  )
}

function Assistant(): JSX.Element {
  const [init, setInit] = useState<AssistantInitPayload | null>(null)
  // 复用窗口时每来一张新截图就递增，用作组件 key 强制重置内部状态
  const [sessionSeq, setSessionSeq] = useState(0)

  useEffect(() => {
    const off = window.api.onAssistantInit((p) => {
      setInit(p)
      setSessionSeq((s) => s + 1)
    })
    window.api.assistantReady()
    return off
  }, [])

  if (!init) return <div className="h-screen bg-[#0f1115]" />
  if (init.mode === 'ocr') return <OcrView key={sessionSeq} init={init} />
  if (init.mode === 'scroll') return <ScrollView key={sessionSeq} init={init} />
  return init.mode === 'translate' ? (
    <TranslateView key={sessionSeq} init={init} />
  ) : (
    <AskView key={sessionSeq} init={init} />
  )
}

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(<Assistant />)
}
