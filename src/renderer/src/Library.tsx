import { Select } from './Select'
import { useEffect, useRef, useState } from 'react'
import {
  Bookmark,
  FileText,
  Link2,
  Plus,
  Sparkles,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import {
  LIBRARY_PAGE_SIZE,
  type LibraryEntry,
  type LibraryPage,
  type LibraryFragment,
  type LibraryScope,
} from '../../shared/types'
import { Screenshot } from './AssistantTools'
import { partLabel, partText, splitTags, validSource } from '../../shared/library'
import { LibraryCreate } from './LibraryCreate'
import { LibraryAsk } from './LibraryAsk'
import './library.css'

function useLibraryVersion(id?: string) {
  const [version, setVersion] = useState(0)
  useEffect(
    () =>
      window.api.onLibraryChanged((updated) => {
        if (!id || updated === id) setVersion((v) => v + 1)
      }),
    [id]
  )
  return version
}

function highlight(text: string, query: string) {
  const start = text.toLowerCase().indexOf(query.toLowerCase())
  if (!query || start < 0) return text
  return (
    <>
      {text.slice(0, start)}
      <mark>{text.slice(start, start + query.length)}</mark>
      {text.slice(start + query.length)}
    </>
  )
}

export function Library({ initialId }: { initialId?: string }) {
  const [selected, select] = useState(initialId)
  const [creating, setCreating] = useState(false)
  const [picking, setPicking] = useState(false)
  const [ids, setIds] = useState<string[]>([])
  const [scope, setScope] = useState<LibraryScope>()
  const [fragment, setFragment] = useState<LibraryFragment>()
  function toggle(id: string) {
    setIds((prev) => (prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]))
  }
  const [query, setQuery] = useState('')
  const [tag, setTag] = useState('')
  const [untagged, setUntagged] = useState(false)
  const [semantic, setSemantic] = useState(false)
  const [searching, setSearching] = useState(false)
  const [page, setPage] = useState(0)
  const [data, setData] = useState<LibraryPage>()
  const [error, setError] = useState(false)
  const [reload, setReload] = useState(0)
  const version = useLibraryVersion()
  const top = useRef<HTMLDivElement>(null)
  const term = query.trim()
  useEffect(() => {
    let active = true
    const timer = window.setTimeout(
      () => {
        setSearching(semantic && !!term)
        window.api
          .libraryList({ query: term, tag, untagged, page, semantic })
          .then((result) => {
            if (!active) return
            setSearching(false)
            if (page && !result.items.length) {
              setPage(0)
              return
            }
            setError(false)
            setData(result)
          })
          .catch(() => {
            if (active) {
              setSearching(false)
              setError(true)
            }
          })
      },
      term ? (semantic ? 350 : 120) : 0
    )
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [term, tag, untagged, page, version, reload, semantic])

  const pages = Math.ceil((data?.total ?? 0) / LIBRARY_PAGE_SIZE)
  function move(n: number) {
    setPage(n)
    top.current?.scrollIntoView({ block: 'start' })
  }
  return (
    <>
      <div className="row" ref={top}>
        <h1>我的收藏</h1>
        <div className="lib-tools">
          <button
            className="secondary"
            disabled={!data?.total && !picking}
            onClick={() => {
              setIds([])
              setPicking(!picking)
            }}
          >
            <Sparkles size={15} />
            {picking ? '取消选择' : '问收藏'}
          </button>
          <button className="primary" onClick={() => setCreating(true)}>
            <Plus size={15} />
            新建收藏
          </button>
        </div>
      </div>
      <p>只保存在本机。可以收藏截图，也可以添加文字和链接。</p>
      <div className="lib-filters">
        <label className="lib-query">
          <Search size={16} />
          <input
            aria-label="搜索收藏"
            placeholder="搜索标题、正文、标签或备注"
            type="search"
            maxLength={160}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              if (!e.target.value.trim()) setSemantic(false)
              setPage(0)
            }}
          />
        </label>
        {!untagged && (
          <Select
            disabled={!data?.tags.length && !tag}
            aria-label="按标签筛选"
            value={tag}
            title={tag || '全部标签'}
            onChange={(e) => {
              setTag(e.target.value)
              setPage(0)
            }}
          >
            <option value="">全部标签</option>
            {tag && !data?.tags.includes(tag) && <option value={tag}>{tag}</option>}
            {data?.tags.map((t) => (
              <option value={t} key={t} title={t}>
                {t}
              </option>
            ))}
          </Select>
        )}
      </div>
      <div className="lib-subrow">
        <div className="segmented">
          <button
            aria-pressed={!untagged}
            onClick={() => {
              setUntagged(false)
              setPage(0)
            }}
          >
            全部
          </button>
          <button
            aria-pressed={untagged}
            onClick={() => {
              setUntagged(true)
              setTag('')
              setPage(0)
            }}
          >
            待整理
          </button>
        </div>
        {term && (
          <button
            className="lib-mode"
            aria-pressed={semantic}
            onClick={() => {
              setSemantic(!semantic)
              setPage(0)
            }}
            title="本机查找意思相近的资料，最多 20 条"
          >
            <Sparkles size={13} />
            语义搜索
          </button>
        )}
        {data && (
          <span role="status">
            {searching
              ? '正在本机查找…'
              : data.total +
                ' 条收藏' +
                (term && semantic && data.semantic === false ? ' · 关键词匹配' : '')}
          </span>
        )}
      </div>
      {picking && (
        <div className="lib-choose">
          <span>已选 {ids.length} 条</span>
          {tag && !term && !ids.length && (
            <button className="secondary" onClick={() => setScope({ tag })}>
              按当前标签提问
            </button>
          )}
          <button className="primary" disabled={!ids.length} onClick={() => setScope({ ids })}>
            问这些收藏
          </button>
        </div>
      )}
      {error ? (
        <div className="empty" role="alert">
          无法读取本地收藏，请检查磁盘空间与目录权限。
          <button className="secondary" onClick={() => setReload((n) => n + 1)}>
            重试
          </button>
        </div>
      ) : !data ? (
        <div className="empty">正在读取收藏…</div>
      ) : !data.total ? (
        <div className="empty">
          <Bookmark size={32} />
          {term || tag ? (
            <>
              没有找到匹配的收藏
              <button
                className="secondary"
                onClick={() => {
                  setQuery('')
                  setSemantic(false)
                  setTag('')
                  setUntagged(false)
                }}
              >
                清除筛选
              </button>
            </>
          ) : untagged ? (
            '没有待整理的收藏。未添加标签的内容会显示在这里。'
          ) : (
            <>
              点「新建收藏」添加文字和链接，或在框选截图后点「收藏」。
              <button className="primary" onClick={() => window.api.startCapture()}>
                开始截图
              </button>
            </>
          )}
        </div>
      ) : (
        <>
          {data.items.map((item) => (
            <button
              key={item.id}
              className="lib-row"
              aria-pressed={picking ? ids.includes(item.id) : undefined}
              onClick={() => (picking ? toggle(item.id) : select(item.id))}
            >
              {picking && (
                <span className="lib-check">{ids.includes(item.id) && <Check size={13} />}</span>
              )}
              {item.kind === 'image' ? (
                <img alt="" src={item.thumb} />
              ) : (
                <span className="lib-symbol">
                  {item.url ? <Link2 size={22} /> : <FileText size={22} />}
                </span>
              )}
              <span className="lib-info">
                <strong>{highlight(item.title, term)}</strong>
                <span>
                  {highlight(
                    item.snippet ||
                      (item.status === 'pending'
                        ? '正在本地识别…'
                        : item.status === 'failed'
                          ? '识别失败，打开后可重试'
                          : '没有识别到文字'),
                    term
                  )}
                </span>
                <small>
                  {new Date(item.created).toLocaleString('zh-CN', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                  {item.kind === 'text' && (
                    <em>{item.url ? (item.onlyLink ? '仅链接' : '网页摘录') : '笔记'}</em>
                  )}
                  {item.tags.length ? (
                    item.tags.map((t) => <em key={t}>#{highlight(t, term)}</em>)
                  ) : (
                    <em>待整理</em>
                  )}
                </small>
              </span>
              {!picking && <ChevronRight size={16} />}
            </button>
          ))}
          {pages > 1 && (
            <div className="lib-pages">
              <button disabled={page === 0} className="secondary" onClick={() => move(page - 1)}>
                <ChevronLeft size={14} />
                上一页
              </button>
              {page + 1} / {pages}
              <button
                disabled={page + 1 === pages}
                className="secondary"
                onClick={() => move(page + 1)}
              >
                下一页
                <ChevronRight size={14} />
              </button>
            </div>
          )}
        </>
      )}
      {creating && (
        <LibraryCreate
          tag={tag}
          close={() => setCreating(false)}
          created={(id) => {
            setCreating(false)
            setQuery('')
            setSemantic(false)
            setTag('')
            setUntagged(false)
            setPicking(false)
            setIds([])
            move(0)
            select(id)
          }}
        />
      )}
      {scope && (
        <LibraryAsk
          scope={scope}
          close={() => setScope(undefined)}
          open={(p) => {
            setFragment(p)
            select(p.entryId)
          }}
        />
      )}
      {selected && (
        <LibraryDetail
          key={selected}
          id={selected}
          fragment={fragment}
          open={(id) => {
            setFragment(undefined)
            select(id)
          }}
          ask={
            scope
              ? undefined
              : () => {
                  select(undefined)
                  setScope({ ids: [selected] })
                }
          }
          removed={() => setIds((prev) => prev.filter((v) => v !== selected))}
          close={() => {
            select(undefined)
            setFragment(undefined)
          }}
        />
      )}
    </>
  )
}

function LibraryDetail({
  id,
  close,
  open,
  fragment,
  ask,
  removed,
}: {
  removed: () => void
  id: string
  close: () => void
  open: (id: string) => void
  fragment?: LibraryFragment
  ask?: () => void
}) {
  const [body, setBody] = useState<string>()
  const [url, setUrl] = useState<string>()
  const [related, setRelated] = useState<{ id: string; title: string }[]>([])
  const dialog = useRef<HTMLDialogElement>(null)
  const [entry, setEntry] = useState<LibraryEntry>()
  const [image, setImage] = useState('')
  const [title, setTitle] = useState<string>()
  const [note, setNote] = useState<string>()
  const [tags, setTags] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const version = useLibraryVersion(id)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  useEffect(() => {
    let active = true
    window.api
      .libraryRelated(id)
      .then((v) => {
        if (active) setRelated(v)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [id, version])
  useEffect(() => {
    if (entry?.kind !== 'image') return
    let active = true
    window.api
      .libraryImage(id)
      .then((value) => {
        if (active) setImage(value)
      })
      .catch(() => {
        if (active) setError('图片无法读取，请检查本地文件。')
      })
    return () => {
      active = false
    }
  }, [id, entry?.kind])
  useEffect(() => {
    let active = true
    window.api
      .libraryGet(id)
      .then((value) => {
        if (active) setEntry(value)
      })
      .catch(() => {
        if (active) setError('原收藏已删除或无法读取。')
      })
    return () => {
      active = false
    }
  }, [id, version])

  const currentTitle = title ?? entry?.title ?? ''
  const currentNote = note ?? entry?.note ?? ''
  const currentTags = tags ?? entry?.tags.join('，') ?? ''
  const currentBody = body ?? entry?.text ?? ''
  const currentUrl = url ?? entry?.url ?? ''
  const valid =
    entry?.kind !== 'text' ||
    (validSource(currentUrl.trim()) && !!(currentBody.trim() || currentUrl.trim()))
  const dirty =
    !!entry &&
    (currentBody !== entry.text ||
      currentUrl !== entry.url ||
      currentTitle !== entry.title ||
      currentNote !== entry.note ||
      currentTags !== entry.tags.join('，'))
  function dismiss() {
    if (!busy && (!dirty || window.confirm('放弃未保存的修改？'))) close()
  }
  async function run(action: () => Promise<string>, failure: string) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      setMessage(await action())
    } catch {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  function save() {
    void run(async () => {
      await window.api.libraryEdit(id, {
        title,
        note: currentNote,
        tags: splitTags(currentTags),
        body:
          entry?.kind === 'text' ? { text: currentBody.trim(), url: currentUrl.trim() } : undefined,
      })
      setEntry(await window.api.libraryGet(id))
      setBody(undefined)
      setUrl(undefined)
      setTitle(undefined)
      setNote(undefined)
      setTags(undefined)
      return '已保存'
    }, '保存失败，请检查磁盘空间后重试。')
  }

  return (
    <dialog
      className="lib-detail"
      aria-label="收藏详情"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
    >
      <div className="row lib-head">
        <strong>收藏详情</strong>
        <span>{entry && new Date(entry.created).toLocaleString('zh-CN')}</span>
        {ask && entry && (
          <button disabled={dirty || busy} className="minor" onClick={ask}>
            <Sparkles size={14} />
            问这条收藏
          </button>
        )}
        <button aria-label="关闭详情" onClick={dismiss}>
          <X size={18} />
        </button>
      </div>
      {entry && (
        <div className="lib-body">
          <div className="lib-source">
            {fragment && (
              <div className="lib-quote">
                <strong>本次引用 · {fragment.label}</strong>
                <div>{fragment.content}</div>
              </div>
            )}
            {entry.kind === 'text' ? (
              <>
                <label className="field">
                  摘录或笔记
                  <textarea
                    rows={7}
                    maxLength={200000}
                    value={currentBody}
                    placeholder="添加正文"
                    disabled={busy}
                    onChange={(e) => {
                      setBody(e.target.value)
                      setMessage('')
                    }}
                  />
                </label>
                <label className="field">
                  来源网址
                  <input
                    type="url"
                    value={currentUrl}
                    maxLength={4096}
                    placeholder="https://…"
                    disabled={busy}
                    onChange={(e) => {
                      setUrl(e.target.value)
                      setMessage('')
                    }}
                  />
                </label>
                {!valid && <div className="danger">请填写正文或有效的 HTTP / HTTPS 网址。</div>}
                <div className="lib-tools">
                  {[currentBody, currentUrl].map(
                    (v, i) =>
                      v && (
                        <button
                          key={i}
                          className="minor"
                          onClick={() =>
                            run(async () => {
                              await navigator.clipboard.writeText(v)
                              return '已复制'
                            }, '复制失败。')
                          }
                        >
                          {i ? '复制网址' : '复制正文'}
                        </button>
                      )
                  )}
                </div>
              </>
            ) : (
              <>
                {image && <Screenshot image={image} className="lib-preview" />}
                <div className="row">
                  <strong>识别文字</strong>
                  <button
                    className="minor"
                    disabled={!entry.text || busy}
                    onClick={() =>
                      run(async () => {
                        await navigator.clipboard.writeText(entry.text)
                        return '文字已复制'
                      }, '复制失败，请手动复制。')
                    }
                  >
                    复制文字
                  </button>
                </div>
                <div className="lib-text">
                  {entry.status === 'pending'
                    ? '正在本机识别…'
                    : entry.status === 'failed'
                      ? '文字识别失败，截图已保存。'
                      : entry.text || '未识别到文字'}
                </div>
                {entry.status !== 'pending' && !entry.text && (
                  <button
                    className="minor"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await window.api.libraryRetry(id)
                        return ''
                      }, '重试失败。')
                    }
                  >
                    <RefreshCw size={13} />
                    重新识别
                  </button>
                )}
              </>
            )}
            {entry.parts.map((part, i) => (
              <div key={i} className="lib-part">
                <div className="row">
                  <strong>{partLabel(part)}</strong>
                  <button
                    className="minor"
                    onClick={() =>
                      run(async () => {
                        await navigator.clipboard.writeText(part.text)
                        return '已复制'
                      }, '复制失败。')
                    }
                  >
                    复制
                  </button>
                </div>
                <div className="lib-text">{partText(part)}</div>
              </div>
            ))}
          </div>
          <fieldset disabled={busy}>
            <label className="field">
              标题
              <input
                maxLength={120}
                value={currentTitle}
                onChange={(e) => {
                  setTitle(e.target.value)
                  setMessage('')
                }}
              />
            </label>
            <label className="field">
              标签
              <input
                placeholder="用空格或逗号分隔"
                maxLength={500}
                value={currentTags}
                onChange={(e) => {
                  setTags(e.target.value)
                  setMessage('')
                }}
              />
            </label>
            <label className="field">
              我的备注
              <textarea
                rows={5}
                placeholder="为什么要留这条？"
                maxLength={10000}
                value={currentNote}
                onChange={(e) => {
                  setNote(e.target.value)
                  setMessage('')
                }}
              />
            </label>
            {!!related.length && (
              <div className="lib-related">
                <strong>相关收藏</strong>
                {related.map((r) => (
                  <button
                    key={r.id}
                    disabled={dirty}
                    className="lib-origin"
                    onClick={() => open(r.id)}
                  >
                    {r.title}
                  </button>
                ))}
              </div>
            )}
          </fieldset>
        </div>
      )}
      <div className={'lib-message ' + (error ? 'danger' : 'success')} role="status">
        {error || message}
      </div>
      {entry && (
        <div className="lib-actions">
          <button
            className="danger"
            disabled={busy}
            onClick={() => {
              if (window.confirm('删除这条收藏及其全部内容？最近截图和已导出的文件将保留。'))
                void run(async () => {
                  await window.api.libraryRemove(id)
                  removed()
                  close()
                  return ''
                }, '删除未完成，请检查文件权限。')
            }}
          >
            <Trash2 size={15} />
            删除
          </button>
          {entry.kind === 'image' && (
            <button
              className="secondary"
              disabled={busy || !image}
              onClick={() =>
                run(async () => {
                  await window.api.libraryCopy(id)
                  return '图片已复制'
                }, '图片复制失败。')
              }
            >
              <Copy size={14} />
              复制图片
            </button>
          )}
          <button
            className="secondary"
            title={
              dirty
                ? '请先保存修改'
                : entry.status === 'pending'
                  ? '正在识别文字，请稍候'
                  : '导出为 Markdown、HTML 或 PDF'
            }
            disabled={
              busy || dirty || (entry.kind === 'image' && !image) || entry.status === 'pending'
            }
            onClick={() =>
              run(
                async () => ((await window.api.libraryExport(id)) ? '已导出' : ''),
                '导出失败，请检查目标目录。'
              )
            }
          >
            <Download size={14} />
            导出
          </button>
          <button
            className="primary"
            disabled={!valid || !dirty || !currentTitle.trim() || busy}
            onClick={save}
          >
            <Check size={14} />
            保存修改
          </button>
        </div>
      )}
    </dialog>
  )
}
