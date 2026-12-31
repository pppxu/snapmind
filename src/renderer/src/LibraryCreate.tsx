import { useRef, useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { validSource, splitTags } from '../../shared/library'

export function LibraryCreate({
  close,
  created,
  tag,
}: {
  close: () => void
  created: (id: string) => void
  tag: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [url, setUrl] = useState('')
  const [tags, setTags] = useState(tag)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  const valid = validSource(url.trim())
  function dismiss() {
    if (
      !busy &&
      (!(title || text || url || tags !== tag) || window.confirm('放弃这条未保存的收藏？'))
    )
      close()
  }
  return (
    <dialog
      className="lib-detail lib-create"
      ref={dialog}
      aria-label="新建收藏"
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
    >
      <div className="row lib-head">
        <strong>新建收藏</strong>
        <button aria-label="关闭" onClick={dismiss}>
          <X size={17} />
        </button>
      </div>
      <div className="lib-scroll">
        <label className="field">
          摘录或笔记
          <textarea
            autoFocus
            rows={5}
            placeholder="粘贴文章片段，或写下自己的想法"
            value={text}
            maxLength={200000}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <label className="field">
          来源网址
          <input
            value={url}
            type="url"
            maxLength={4096}
            placeholder="https://…"
            onChange={(e) => setUrl(e.target.value)}
          />
        </label>
        <div className={valid ? 'lib-caption' : 'danger'}>
          {valid
            ? '正文和网址至少填一项。只贴网址会保存书签，不抓取网页。'
            : '请填写有效的 HTTP 或 HTTPS 链接。'}
        </div>
        <label className="field">
          标题
          <input
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="留空使用正文首行或网站域名"
          />
        </label>
        <label className="field">
          标签
          <input
            maxLength={500}
            placeholder="用空格或逗号分隔"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
          />
        </label>
      </div>
      {error && (
        <div className="lib-message danger" role="alert">
          {error}
        </div>
      )}
      <div className="lib-actions">
        <button disabled={busy} className="secondary" onClick={dismiss}>
          取消
        </button>
        <button
          className="primary"
          disabled={busy || !valid || (!text.trim() && !url.trim())}
          onClick={async () => {
            setBusy(true)
            try {
              created(await window.api.libraryCreate({ title, text, url, tags: splitTags(tags) }))
            } catch {
              setError('无法保存，请检查本地存储后重试。')
              setBusy(false)
            }
          }}
        >
          {busy ? '保存中…' : '保存收藏'}
        </button>
      </div>
    </dialog>
  )
}
