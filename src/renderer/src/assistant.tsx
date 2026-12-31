import './lib/theme'
import { lazy, Suspense, useEffect, useRef, useState, useDeferredValue } from 'react'
import type { JSX, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type {
  AssistantInitPayload,
  LibraryPart,
  ConfigView,
  ModelSelection,
  ChatTurn,
  TranslateEngine,
} from '../../shared/types'
import { api, ApiError } from './lib/api'
import { dragStyle } from './lib/icons'
import {
  ArrowUp,
  Bookmark,
  Square,
  ScanText,
  Languages,
  Sparkles,
  Copy,
  Pin,
  Check,
  ShieldCheck,
  BookOpen,
  LoaderCircle,
} from 'lucide-react'
import { PromptActions, Screenshot } from './AssistantTools'
import { defaultPrompts } from '../../shared/providers'
import { exportImage, translatedImage } from './lib/image'
import { ModelPicker, AnswerFooter, defaultSelection } from './ModelPicker'
import { FloatTools, Capsule, ContextText } from './Floating'
import { ScrollView } from './ScrollView'
import './styles.css'
import './assistant.css'
const AnswerMarkdown = lazy(() => import('./AnswerMarkdown'))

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
    <div className="assistant-head" style={dragStyle()}>
      <span className="title-icon">{icon}</span>
      <span className="title-name">{title}</span>
      {children}
    </div>
  )
}

function SavePart({ source, part }: { source?: string; part: LibraryPart }) {
  const [saved, setSaved] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!source) return null
  const key = JSON.stringify(part)
  const done = saved === key
  return (
    <button
      type="button"
      className="save-part"
      disabled={busy || !part.text.trim()}
      title="将来源和这段内容保存到我的收藏"
      onClick={async () => {
        setBusy(true)
        setFailed(false)
        try {
          await window.api.libraryAttach(source, part)
          setSaved(key)
        } catch {
          setFailed(true)
        } finally {
          setBusy(false)
        }
      }}
    >
      {done ? <Check size={14} /> : <Bookmark size={14} />}
      {busy
        ? '收藏中…'
        : failed
          ? '收藏失败，重试'
          : done
            ? '已收藏'
            : part.kind === 'ask'
              ? '收藏回答'
              : '收藏'}
    </button>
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
    <div className="assistant reveal">
      <Header title="提取文字" icon={<ScanText size={17} />} />
      <div className="flex flex-col flex-1 min-h-0 gap-4 px-4 pb-4">
        <Screenshot image={init.image} className="source-shot" />
        <textarea
          spellCheck={false}
          className="ocr-editor"
          aria-label="识别文字"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setStatus('已编辑')
          }}
        />
        <div className="flex flex-wrap gap-2 items-center text-xs muted">
          <span role="status">
            {status} · {text.length} 字符
          </span>
          <div className="ml-auto">
            <SavePart source={init.historyId} part={{ kind: 'ocr', text }} />
          </div>
          <button
            disabled={!text}
            className="primary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text)
                setStatus('已复制')
              } catch {
                setStatus('复制失败，请手动复制')
              }
            }}
          >
            <Copy size={14} />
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
  const [language, setLanguage] = useState('')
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
      setLanguage(res.targetLang)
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
    <div className="assistant reveal">
      <Header title="截图翻译" icon={<Languages size={18} />}>
        <div className="segmented engine">
          <button aria-pressed={engine === 'local'} onClick={() => switchEngine('local')}>
            本地离线
          </button>
          <button aria-pressed={engine === 'ai'} onClick={() => switchEngine('ai')}>
            AI 模型
          </button>
        </div>
      </Header>
      <div className="translate-view">
        <div className="translate-options">
          <span>
            <ShieldCheck size={14} />
            {engine === 'local'
              ? '仅在本机处理'
              : overlay
                ? '向模型提交识别文字'
                : '向模型提交截图'}
          </span>
          <label>
            <input
              type="checkbox"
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
        <Screenshot image={preview || init.image} className="source-shot" />
        {status === 'loading' && (
          <div className="state" role="status">
            <LoaderCircle className="animate-spin" size={20} />
            正在识别并翻译…
          </div>
        )}
        {status === 'error' && (
          <div className="state">
            <p className="danger" role="alert">
              {error}
            </p>
            <div className="flex gap-2">
              <button className="secondary" onClick={() => exportImage(init, init.image, 'ocr')}>
                仅提取原文
              </button>
              <button className="primary" onClick={() => void run(engine)}>
                重试
              </button>
            </div>
          </div>
        )}
        {status === 'done' && (
          <>
            <div className="translation-results reveal">
              {sourceText && (
                <article>
                  <h2>识别原文</h2>
                  <p>{sourceText}</p>
                </article>
              )}
              <article>
                <h2>译文</h2>
                <p>{result}</p>
              </article>
            </div>
            <div className="translate-actions">
              <SavePart
                source={init.historyId}
                part={{ kind: 'translate', language, engine, text: result, original: sourceText }}
              />
              {preview && (
                <>
                  <button className="secondary" onClick={() => exportImage(init, preview, 'pin')}>
                    <Pin size={14} />
                    贴回原位
                  </button>
                  <button className="secondary" onClick={() => exportImage(init, preview, 'copy')}>
                    复制译图
                  </button>
                </>
              )}
              <button onClick={() => void copy()} className="primary">
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? '已复制' : '复制译文'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function Answer({
  message,
  streaming = false,
  source,
  question,
}: {
  message: ChatTurn
  streaming?: boolean
  source?: string
  question?: string
}) {
  return (
    <article className="answer reveal">
      <Suspense fallback={<div className="whitespace-pre-wrap">{message.content}</div>}>
        <AnswerMarkdown text={message.content} streaming={streaming} />
      </Suspense>
      {message.warning && <p className="warning">{message.warning}</p>}
      {!!message.sources?.length && (
        <details className="citations">
          <summary>
            <BookOpen size={14} />
            知识库引用 · {message.sources.length}
          </summary>
          {message.sources.map((src, i) => (
            <section key={i}>
              <strong>
                [{i + 1}] {src.title}
              </strong>
              <p>{src.snippet}</p>
              <small>{src.source}</small>
            </section>
          ))}
        </details>
      )}
      {!streaming && (
        <AnswerFooter message={message}>
          {question && (
            <SavePart
              source={source}
              part={{
                kind: 'ask',
                question,
                text: message.content,
                model: message.stats?.reportedModel || message.stats?.requestedModel || '',
                sources: message.sources?.map((s) => s.title + ' · ' + s.source) ?? [],
              }}
            />
          )}
        </AnswerFooter>
      )}
    </article>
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
  const visibleDraft = useDeferredValue(draft)
  const follow = useRef(true)
  const composer = useRef<HTMLTextAreaElement>(null)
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

  const thread = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = listRef.current
    if (!el || !thread.current) return
    // The image and lazy Markdown renderer can change height after the message arrives.
    const scrollToLatest = () => {
      if (follow.current) el.scrollTop = el.scrollHeight
    }
    scrollToLatest()
    const observer = new ResizeObserver(scrollToLatest)
    observer.observe(thread.current)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!busy) composer.current?.focus()
  }, [busy])
  useEffect(() => {
    const el = composer.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = el.scrollHeight + 'px'
  }, [input])

  const send = async (text?: string): Promise<void> => {
    const q = (text ?? input).trim()
    if (!q || busy || !active || configError) return
    follow.current = true
    const history: ChatTurn[] = messages.map((m) => ({ role: m.role, content: m.content }))
    setMessages((prev) => [...prev, { role: 'user', content: q }])
    if (text === undefined) setInput('')
    setError('')
    setBusy(true)
    const request = new AbortController()
    controller.current = request
    setDraft('')
    try {
      const res = await api.ask(
        {
          ...(init.text ? { contextText: init.text } : { image: init.image }),
          question: q,
          history: history.slice(-40),
          selection: active,
        },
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
      if (text === undefined || !input) setInput(q)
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
    <div className="assistant reveal">
      <Header title="SnapMind" icon={<Sparkles size={16} />}>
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
          <span className="ml-auto text-xs muted">
            {configError ? '服务未连接' : '读取配置中…'}
          </span>
        )}
        <FloatTools initialKept={!!init.kept} />
      </Header>
      {configError && (
        <div role="alert" className="warning">
          {configError}
        </div>
      )}
      <div
        ref={listRef}
        className="chat-scroll"
        onScroll={(e) => {
          const el = e.currentTarget
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 52
        }}
      >
        <div ref={thread} className={'thread' + (!messages.length ? ' fresh' : '')}>
          {init.text ? (
            <ContextText text={init.text} origin={init.origin} />
          ) : (
            <Screenshot image={init.image} className="attachment" />
          )}
          {!messages.length && (
            <div className="intro">
              <h1>{init.text ? '想对这段文字做什么？' : '想了解截图里的什么？'}</h1>
              <p>选择指令或输入问题，发送时会附上{init.text ? '原文' : '截图'}。</p>
            </div>
          )}
          {messages.map((m, i) =>
            m.role === 'user' ? (
              <div key={i} className="question reveal">
                {m.content}
              </div>
            ) : (
              <Answer
                key={i}
                message={m}
                source={init.historyId}
                question={messages[i - 1]?.content}
              />
            )
          )}
          {busy &&
            (visibleDraft ? (
              <Answer message={{ content: visibleDraft, role: 'assistant' }} streaming />
            ) : (
              <p className="thinking">
                <Sparkles size={15} />
                正在分析截图<span>···</span>
              </p>
            ))}
          {error && (
            <p role="alert" className="warning">
              {error}
            </p>
          )}
        </div>
      </div>
      <div className="chat-bottom">
        <PromptActions
          prompts={suggestions}
          names={view?.promptNames}
          textLanguage={init.text ? view?.targetLang || '简体中文' : undefined}
          disabled={busy || !active || !!configError}
          send={(text) => void send(text)}
        />
        <div className="composer">
          {!init.text && messages.length > 0 && (
            <Screenshot image={init.image} className="tiny-shot" />
          )}
          <textarea
            ref={composer}
            disabled={busy}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onInputKey}
            rows={1}
            aria-label="输入问题"
            placeholder={
              busy ? '正在生成回答…' : messages.length ? '继续追问…' : '输入问题，按回车发送…'
            }
          />
          <button
            className="send"
            aria-label={busy ? '停止生成' : '发送问题'}
            title={busy ? '停止生成' : '发送 (Enter)'}
            onClick={() => (busy ? controller.current?.abort() : void send())}
            disabled={!busy && (!active || !!configError || !input.trim())}
          >
            {busy ? <Square size={12} fill="currentColor" /> : <ArrowUp size={18} />}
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

  if (!init) return <div className="state">正在加载截图…</div>
  if (init.mode === 'capsule') return <Capsule />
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
