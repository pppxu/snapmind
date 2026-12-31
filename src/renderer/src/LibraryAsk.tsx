import { Select } from './Select'
import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, Copy, Sparkles, X } from 'lucide-react'
import type { LibraryScope, LibraryFragment, ModelSelection } from '../../shared/types'
import { providerIds, providers } from '../../shared/providers'
import { api, ApiError } from './lib/api'

type Preview = Awaited<ReturnType<typeof window.api.libraryPreview>>
const summary = '请总结所选资料的要点，列出需要注意的事项，并逐项标明出处。'

export function LibraryAsk({
  scope,
  close,
  open,
}: {
  scope: LibraryScope
  close: () => void
  open: (p: LibraryFragment) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [models, setModels] = useState<ModelSelection[]>([])
  const [choice, setChoice] = useState(0)
  const [question, setQuestion] = useState('')
  const [preview, setPreview] = useState<Preview>()
  const [excluded, exclude] = useState<string[]>([])
  const [error, setError] = useState('')
  const [configError, setConfigError] = useState('')
  const [answer, setAnswer] = useState('')
  const [stale, setStale] = useState(false)
  const [copy, setCopy] = useState('')
  const [busy, setBusy] = useState<'preview' | 'send' | ''>('')
  const controller = useRef<AbortController | null>(null)
  const model = models[choice]
  const included = preview?.items.filter((p) => !excluded.includes(p.id)) ?? []
  const scopeName =
    'ids' in scope
      ? '已选 ' + scope.ids.length + ' 条收藏'
      : '标签「' + scope.tag + '」下的全部收藏'
  async function load() {
    try {
      const view = await api.getConfig()
      const options: ModelSelection[] = [
        { provider: view.provider, model: view.model, baseURL: view.baseURL },
      ]
      for (const provider of providerIds) {
        const profile = view.profiles[provider]
        if (profile && provider !== view.provider)
          options.push({ provider, model: profile.model, baseURL: profile.baseURL })
      }
      setModels(options)
      setChoice(0)
      setConfigError('')
    } catch {
      setConfigError('无法读取模型设置，仍可在本机预览。')
    }
  }
  useEffect(() => {
    dialog.current?.showModal()
    void load()
    const unsubscribe = window.api.onLibraryChanged((updated) => {
      if (!updated || 'tag' in scope || scope.ids.includes(updated)) setStale(true)
    })
    return () => {
      unsubscribe()
      controller.current?.abort()
    }
  }, [])
  function edit(value: string) {
    setQuestion(value)
    setPreview(undefined)
    exclude([])
    setError('')
    setAnswer('')
    setCopy('')
  }
  async function match(q: string) {
    edit(q)
    setStale(false)
    setBusy('preview')
    try {
      setPreview(await window.api.libraryPreview(scope, q))
    } catch {
      setError('所选收藏可能已删除，请返回重新选择。')
    } finally {
      setBusy('')
    }
  }
  async function send() {
    if (!model || !included.length || busy || stale) return
    setError('')
    setAnswer('')
    setBusy('send')
    setCopy('')
    const request = new AbortController()
    controller.current = request
    try {
      const response = await api.ask(
        {
          selection: model,
          question: question.trim(),
          library: included.map(({ label, content }) => ({ label, content })),
        },
        request.signal,
        (delta) => setAnswer((prev) => prev + delta)
      )
      setAnswer(response.answer || '模型没有返回内容。')
    } catch (e) {
      setAnswer('')
      setError(
        request.signal.aborted
          ? '已停止生成。'
          : e instanceof ApiError
            ? e.message
            : '回答中断，请重试。'
      )
    } finally {
      controller.current = null
      setBusy('')
    }
  }
  const cited = included
    .map((p, i) => ({ p, n: i + 1 }))
    .filter(({ n }) => answer.includes('[' + n + ']'))
  return (
    <dialog
      className="lib-detail lib-ask"
      ref={dialog}
      aria-label="问这些收藏"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <div className="row lib-head">
        <strong>问这些收藏</strong>
        <span className="truncate" title={scopeName}>
          {scopeName}
        </span>
        <button onClick={close} aria-label="关闭问答">
          <X size={17} />
        </button>
      </div>
      <div className="lib-scroll">
        {answer || busy === 'send' ? (
          <>
            <div className="lib-caption">
              {providers[model.provider].name} · {model.model}
            </div>
            <h2>{question}</h2>
            <div className="lib-response">
              {answer
                ? answer.split(/(\[\d+\])/g).map((v, i) => {
                    const num = /^\[(\d+)\]$/.exec(v)
                    const item = num && included[Number(num[1]) - 1]
                    return item ? (
                      <button
                        className="lib-cite"
                        key={i}
                        onClick={() => open(item)}
                        title={item.title}
                      >
                        {v}
                      </button>
                    ) : (
                      v
                    )
                  })
                : '正在回答…'}
            </div>
            {!busy && (
              <>
                <div className="lib-caption">
                  {cited.length ? '回答中标注的出处' : '模型未标注有效出处，请核对原文。'}
                </div>
                {cited.map(({ p, n }) => (
                  <button key={p.id} className="lib-origin" onClick={() => open(p)}>
                    [{n}] {p.title} · {p.label}
                  </button>
                ))}
                <details>
                  <summary>已发送的 {included.length} 段资料</summary>
                  {included.map((p) => (
                    <button key={p.id} className="lib-origin" onClick={() => open(p)}>
                      {p.title} · {p.label}
                      <span>{p.content}</span>
                    </button>
                  ))}
                </details>
              </>
            )}
          </>
        ) : (
          <>
            <label className="field">
              你的问题
              <textarea
                rows={2}
                autoFocus
                maxLength={2000}
                value={question}
                disabled={!!busy}
                onChange={(e) => edit(e.target.value)}
                placeholder="例如，入库异常时需要通知谁？"
              />
            </label>
            <div className="row lib-prompt">
              <button className="minor" disabled={!!busy} onClick={() => match(summary)}>
                <Sparkles size={14} />
                总结要点
              </button>
              <button
                className={preview ? 'secondary' : 'primary'}
                disabled={!question.trim() || !!busy}
                onClick={() => match(question)}
              >
                {busy === 'preview' ? '正在本机查找…' : '预览相关片段'}
              </button>
            </div>
            {!preview && (
              <div className="lib-caption">
                先在本机查找原文、译文和备注，确认后才发送。已收藏的 AI 回答和图片不会发送。
              </div>
            )}
            {preview &&
              (preview.items.length ? (
                <>
                  <div className="lib-caption">
                    {preview.semantic ? '本地语义与关键词匹配' : '本地关键词匹配'} · 从{' '}
                    {preview.total} 段中列出 {preview.items.length} 段，请勾选要发送的内容
                  </div>
                  {preview.items.map((p) => (
                    <label className="lib-fragment" key={p.id}>
                      <input
                        type="checkbox"
                        checked={!excluded.includes(p.id)}
                        onChange={(e) =>
                          exclude(
                            e.target.checked
                              ? excluded.filter((id) => id !== p.id)
                              : [...excluded, p.id]
                          )
                        }
                      />
                      <span>
                        <strong>
                          {p.title} · {p.label}
                        </strong>
                        <span>{p.content}</span>
                      </span>
                    </label>
                  ))}
                </>
              ) : (
                <div className="lib-caption">
                  所选收藏没有可用正文。可先添加摘录、校对文字或备注，只有网址时不会读取网页。
                </div>
              ))}
          </>
        )}
      </div>
      {stale && preview && !answer && (
        <div className="lib-message" role="status">
          收藏有变化，请重新预览后发送。
        </div>
      )}
      {error && (
        <div className="lib-message danger" role="alert">
          {error}
        </div>
      )}
      {answer || busy === 'send' ? (
        <div className="lib-actions">
          {busy ? (
            <button className="secondary" onClick={() => controller.current?.abort()}>
              停止生成
            </button>
          ) : (
            <>
              <button className="secondary" onClick={() => setAnswer('')}>
                <ChevronLeft size={14} />
                返回预览
              </button>
              <button
                className="secondary"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(answer)
                    setCopy('已复制')
                  } catch {
                    setCopy('复制失败')
                  }
                }}
              >
                <Copy size={14} />
                {copy || '复制回答'}
              </button>
              <button className="primary" onClick={() => edit('')}>
                新问题
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="lib-actions">
          {configError ? (
            <button className="minor" onClick={load}>
              {configError} 重试
            </button>
          ) : (
            model && (
              <div className="lib-target">
                <Select
                  aria-label="回答模型"
                  value={choice}
                  onChange={(e) => setChoice(Number(e.target.value))}
                >
                  {models.map((m, i) => (
                    <option value={i} key={m.provider}>
                      {providers[m.provider].name} · {m.model}
                    </option>
                  ))}
                </Select>
                <small>仅将问题、片段类型和正文发往 {new URL(model.baseURL).host}</small>
              </div>
            )
          )}
          <button
            className="primary"
            disabled={!model || !included.length || !!busy || stale}
            onClick={send}
          >
            发送 {included.length} 段
          </button>
        </div>
      )}
    </dialog>
  )
}
