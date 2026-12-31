import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Pencil, Plus, Sparkles, Trash2, X, Zap } from 'lucide-react'
import { api } from './lib/api'
import type { ConfigView } from '../../shared/types'
import { defaultPrompts, commandTitle } from '../../shared/providers'

export function Commands({
  form,
  saved,
  update,
}: {
  form: ConfigView
  saved?: ConfigView
  update: (patch: Partial<ConfigView>) => void
}) {
  const [draft, setDraft] = useState<{ index: number; name: string; text: string }>()
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const commands = form.prompts.map((text, index) => ({
    name: form.promptNames?.[index] || commandTitle(text),
    text,
  }))
  function apply(list: typeof commands) {
    update({ prompts: list.map((c) => c.text), promptNames: list.map((c) => c.name) })
  }
  function close() {
    controller.current?.abort()
    controller.current = null
    setBusy(false)
    setDraft(undefined)
    fail('')
  }
  async function generate() {
    if (!draft || busy || !saved) return
    setBusy(true)
    fail('')
    const request = new AbortController()
    controller.current = request
    try {
      const reply = await api.ask(
        {
          composeCommand: true,
          question: draft.text.trim(),
          selection: {
            provider: saved.provider,
            model: saved.model,
            baseURL: saved.baseURL,
          },
        },
        request.signal,
        () => {}
      )
      if (!request.signal.aborted && reply.answer.trim())
        setDraft({ ...draft, text: reply.answer.trim() })
    } catch (e) {
      if (!request.signal.aborted) fail((e as Error).message)
    } finally {
      if (!request.signal.aborted) setBusy(false)
    }
  }
  return (
    <>
      <div className="row command-title">
        <h2>快捷指令</h2>
        <button
          className="secondary"
          disabled={commands.length >= 8}
          onClick={() => setDraft({ index: commands.length, name: '', text: '' })}
        >
          <Plus size={14} />
          新建指令
        </button>
      </div>
      <p>前三条显示在问答输入框上方。按 ⌘K 可搜索全部指令，最多 8 条。</p>
      <div className="record-list">
        {commands.map((command, index) => (
          <article key={index}>
            <button className="record-content" onClick={() => setDraft({ index, ...command })}>
              <Zap size={15} />
              <span>
                <strong>{command.name}</strong>
                <small>{command.text}</small>
              </span>
            </button>
            <div className="record-buttons">
              <button
                title="上移"
                aria-label="上移"
                disabled={!index}
                onClick={() => {
                  const list = [...commands]
                  list.splice(index, 1)
                  list.splice(index - 1, 0, command)
                  apply(list)
                }}
              >
                <ArrowUp size={15} />
              </button>
              <button
                title="编辑"
                aria-label="编辑"
                onClick={() => setDraft({ index, ...command })}
              >
                <Pencil size={14} />
              </button>
              <button
                title="删除"
                aria-label="删除指令"
                disabled={commands.length === 1}
                onClick={() => {
                  if (window.confirm('删除这条指令？'))
                    apply(commands.filter((_, i) => i !== index))
                }}
              >
                <Trash2 size={15} />
              </button>
            </div>
          </article>
        ))}
      </div>
      <button
        className="minor"
        onClick={() => {
          if (window.confirm('用内置指令替换当前列表？'))
            update({ prompts: defaultPrompts, promptNames: [] })
        }}
      >
        恢复默认指令
      </button>
      {draft && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal()
          }}
          className="shortcut-dialog command-editor"
          aria-label="编辑指令"
          onCancel={close}
        >
          <div className="row">
            <h2>{draft.index === commands.length ? '新建指令' : '编辑指令'}</h2>
            <button aria-label="关闭" onClick={close}>
              <X size={16} />
            </button>
          </div>
          <label className="field">
            名称
            <input
              value={draft.name}
              maxLength={32}
              disabled={busy}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="例如：整理会议待办"
            />
          </label>
          <label className="field">
            提示词
            <textarea
              rows={5}
              value={draft.text}
              disabled={busy}
              onChange={(e) => setDraft({ ...draft, text: e.target.value })}
              placeholder="描述你的需求，或直接输入指令…"
            />
          </label>
          <p>生成时将提示词发给已保存的模型 {saved?.model}。</p>
          {error && (
            <div role="alert" className="danger">
              {error}
            </div>
          )}
          <div className="shortcut-actions">
            <button
              className="minor inline-flex items-center gap-1"
              disabled={busy || !draft.text.trim() || draft.text.length > 4000}
              onClick={generate}
            >
              <Sparkles size={14} />
              {busy ? '生成中…' : 'AI 改写指令'}
            </button>
            <button className="secondary" onClick={close}>
              取消
            </button>
            <button
              className="primary"
              disabled={busy || !draft.text.trim()}
              onClick={() => {
                commands[draft.index] = {
                  name: draft.name.trim() || commandTitle(draft.text),
                  text: draft.text.trim(),
                }
                apply(commands)
                close()
              }}
            >
              应用到列表
            </button>
          </div>
        </dialog>
      )}
    </>
  )
}
