import { useEffect, useState } from 'react'
import {
  Archive,
  Bookmark,
  ClipboardList,
  Copy,
  Download,
  MessageSquare,
  Search,
  Trash2,
  X,
  Keyboard,
  Plus,
  ShieldCheck,
} from 'lucide-react'
import {
  defaults,
  type WorkspaceStatus,
  type WorkspaceSettings,
  type RecordSummary,
  type RecordKind,
  type RecordAction,
} from '../../shared/workspace'
import { prettyShortcut } from '../../shared/shortcut'
import { acceleratorFromEvent } from './lib/shortcut'
import './workspace.css'

function useStatus() {
  const [status, setStatus] = useState<WorkspaceStatus>()
  useEffect(() => {
    let alive = true
    function read() {
      void window.api.workspaceStatus().then((value) => {
        if (alive) setStatus(value)
      })
    }
    read()
    const off = window.api.onWorkspaceChanged(read)
    return () => {
      alive = false
      off()
    }
  }, [])
  return status
}

function NewChat({ close }: { close: () => void }) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  return (
    <dialog
      ref={(el) => {
        if (el && !el.open) el.showModal()
      }}
      onCancel={close}
      className="shortcut-dialog paste-chat"
      aria-label="文字提问"
    >
      <div className="row">
        <h2>文字提问</h2>
        <button aria-label="关闭" onClick={close}>
          <X size={17} />
        </button>
      </div>
      <label className="field">
        原文
        <textarea
          rows={6}
          autoFocus
          maxLength={100000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="在这里粘贴或输入文字…"
        />
      </label>
      {error && (
        <div role="alert" className="danger">
          {error}
        </div>
      )}
      <div className="shortcut-actions">
        <button className="secondary" onClick={close}>
          取消
        </button>
        <button
          disabled={!text.trim()}
          className="primary"
          onClick={async () => {
            try {
              await window.api.textChat(text)
              close()
            } catch {
              setError('打开会话失败，请重试。')
            }
          }}
        >
          打开会话
        </button>
      </div>
    </dialog>
  )
}

export function Records({ preferences }: { preferences: () => void }) {
  const status = useStatus()
  const [kind, setKind] = useState<RecordKind>('chat')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(30)
  const [revision, refresh] = useState(0)
  const [rows, setRows] = useState<RecordSummary[]>([])
  const [notice, setNotice] = useState('')
  const [creating, setCreating] = useState(false)
  const clips = kind === 'clip'
  useEffect(() => window.api.onWorkspaceChanged(() => refresh((n) => n + 1)), [])
  useEffect(() => {
    let active = true
    const timer = setTimeout(
      () =>
        void window.api
          .records(kind, query, limit + 1)
          .then((list) => {
            if (active) setRows(list)
          })
          .catch(() => {
            if (active) setNotice('无法读取记录。')
          }),
      query ? 130 : 0
    )
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [kind, query, limit, revision])
  async function act(id: string, action: RecordAction) {
    if (
      action === 'delete' &&
      !window.confirm(
        id
          ? '删除这条本地记录？'
          : clips
            ? '清空剪贴板历史？'
            : '清空普通会话？永久保存的会话会保留。'
      )
    )
      return
    setNotice('')
    try {
      setNotice(await window.api.recordAction(kind, id, action))
    } catch {
      setNotice('操作失败，请刷新记录后重试。')
    }
  }
  const enabled = clips ? status?.settings.clipboard : status?.settings.sessions
  const hint = clips
    ? enabled
      ? status?.watching
        ? '正在本机记录新复制的文字和 PNG 图片'
        : '正在启动剪贴板记录…'
      : '开启后可找回新复制的文字和 PNG 图片。'
    : enabled
      ? '已在本机记录完成的问答。'
      : '自动记录已关闭。可在问答窗口单独永久保存会话。'
  return (
    <>
      <div className="row">
        <h1>会话与剪贴板</h1>
        <button className="primary" onClick={() => setCreating(true)}>
          <Plus size={15} />
          文字提问
        </button>
      </div>
      <p>
        {status?.selectionActive
          ? '在其他应用选中文字，按 ' +
            prettyShortcut(status.settings.selectionShortcut) +
            ' 在原文旁提问。'
          : '可在「快捷键与隐私」设置划词快捷键。'}
      </p>
      <div className="record-tabs">
        <div className="segmented">
          {(['chat', 'clip'] as const).map((value) => (
            <button
              key={value}
              aria-pressed={value === kind}
              onClick={() => {
                if (kind === value) return
                setKind(value)
                setQuery('')
                setNotice('')
                setRows([])
                setLimit(30)
              }}
            >
              {value === 'chat' ? '会话' : '剪贴板'}
            </button>
          ))}
        </div>
        <label className="lib-query">
          <Search size={15} />
          <input
            type="search"
            aria-label="搜索记录"
            placeholder="搜索记录"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setLimit(30)
            }}
          />
        </label>
      </div>
      <div className="record-hint">
        <span>{(clips && status?.error) || hint}</span>
        <button onClick={preferences}>{enabled ? '管理' : '设置'}</button>
      </div>
      {notice && (
        <div role="status" className="record-notice">
          {notice}
        </div>
      )}
      {!rows.length ? (
        <div className="empty">
          {clips ? <ClipboardList size={30} /> : <MessageSquare size={30} />}
          {query ? '没有匹配的记录' : clips ? '暂无剪贴板记录' : '暂无已保存的会话'}
        </div>
      ) : (
        <div className="record-list">
          {rows.slice(0, limit).map((row) => (
            <article key={row.id}>
              <button
                className="record-content"
                onClick={() => act(row.id, 'open')}
                title="打开问答"
              >
                {row.thumb ? (
                  <img src={row.thumb} width={54} height={44} alt="" />
                ) : (
                  <span className="record-symbol">
                    {clips ? <ClipboardList size={18} /> : <MessageSquare size={18} />}
                  </span>
                )}
                <span>
                  <strong>{row.title}</strong>
                  <small>
                    {row.kept ? '永久保存 · ' : ''}
                    {row.origin} ·{' '}
                    {new Date(row.updated).toLocaleString('zh-CN', {
                      month: 'numeric',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                    {row.turns ? ' · ' + row.turns + ' 轮' : ''}
                  </small>
                </span>
              </button>
              <div className="record-buttons">
                {clips ? (
                  <>
                    <button title="复制" aria-label="复制" onClick={() => act(row.id, 'copy')}>
                      <Copy size={15} />
                    </button>
                    <button title="收藏" aria-label="收藏" onClick={() => act(row.id, 'collect')}>
                      <Bookmark size={15} />
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      title={row.kept ? '取消永久保存' : '永久保存'}
                      aria-label={row.kept ? '取消永久保存' : '永久保存'}
                      aria-pressed={row.kept}
                      onClick={() => act(row.id, 'keep')}
                    >
                      <Archive size={15} />
                    </button>
                    <button
                      title="导出会话"
                      aria-label="导出会话"
                      onClick={() => act(row.id, 'export')}
                    >
                      <Download size={15} />
                    </button>
                  </>
                )}
                <button
                  aria-label="删除记录"
                  title="删除记录"
                  onClick={() => act(row.id, 'delete')}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
      <div className="row">
        {rows.length > limit && (
          <button className="minor" onClick={() => setLimit(limit + 30)}>
            加载更多
          </button>
        )}
        {!query && rows.some((r) => !r.kept) && (
          <button className="minor ml-auto" onClick={() => act('', 'delete')}>
            {clips ? '清空剪贴板历史' : '清空普通会话'}
          </button>
        )}
      </div>
      {creating && <NewChat close={() => setCreating(false)} />}
    </>
  )
}

export function Privacy() {
  const status = useStatus()
  const [form, edit] = useState<WorkspaceSettings>()
  const [recording, record] = useState(false)
  const [message, notice] = useState('')
  const [saving, setSaving] = useState(false)
  const config = form ?? status?.settings
  useEffect(() => {
    if (!recording) return
    window.api.recordCaptureShortcut(true)
    return () => window.api.recordCaptureShortcut(false)
  }, [recording])
  if (!config || !status) return <div className="empty">正在加载…</div>
  function update(patch: Partial<WorkspaceSettings>) {
    edit({ ...config!, ...patch })
    notice('')
  }
  async function save() {
    if (!config || !status || saving) return
    const previous = status.settings
    if (
      (['clipDays', 'clipLimit', 'chatDays', 'chatLimit'] as const).some(
        (key) => config[key] < previous[key]
      ) &&
      !window.confirm('缩短保留期限或条数会立即删除超出范围的普通记录。继续保存？')
    )
      return
    setSaving(true)
    try {
      const result = await window.api.workspaceSave({
        ...config,
        blocked: config.blocked.map((v) => v.trim()).filter(Boolean),
      })
      edit(result.settings)
      notice('已保存')
    } catch (e) {
      notice(
        String(e).includes('占用')
          ? '划词快捷键冲突，请换一个组合。'
          : '请检查保留天数（1–3650）、条数（1–2000）和排除名单。'
      )
    } finally {
      setSaving(false)
    }
  }
  function toggle(key: 'collapse' | 'sessions' | 'clipboard', name: string, hint: string) {
    return (
      <label className="switch row">
        <span>
          {name}
          <small>{hint}</small>
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-label={name}
          checked={config![key]}
          onChange={(e) => update({ [key]: e.target.checked })}
        />
      </label>
    )
  }
  function limits(kind: RecordKind) {
    const days = kind === 'chat' ? 'chatDays' : 'clipDays',
      count = kind === 'chat' ? 'chatLimit' : 'clipLimit'
    return (
      <div className="retention">
        <label>
          最多保留{' '}
          <input
            type="number"
            min={1}
            max={3650}
            value={config![days] || ''}
            onChange={(e) => update({ [days]: Number(e.target.value) })}
          />{' '}
          天
        </label>
        <label>
          最多{' '}
          <input
            type="number"
            min={1}
            max={2000}
            value={config![count] || ''}
            onChange={(e) => update({ [count]: Number(e.target.value) })}
          />{' '}
          条
        </label>
      </div>
    )
  }
  return (
    <div className="privacy">
      <h1>快捷键与隐私</h1>
      <p>选中文字后按快捷键打开会话。执行指令或发送问题时，原文才会发给所选模型。</p>
      <div className="row keyline">
        <strong>划词提问</strong>
        <button
          type="button"
          className="secondary ml-auto"
          onClick={() => record(true)}
          onBlur={() => record(false)}
          onKeyDown={(e) => {
            if (!recording || e.key === 'Tab') return
            e.preventDefault()
            if (e.key === 'Escape') return record(false)
            const key = acceleratorFromEvent(e.nativeEvent)
            if (key) {
              update({ selectionShortcut: key })
              record(false)
            }
          }}
        >
          <Keyboard size={15} />
          {recording
            ? '按下组合键…'
            : config.selectionShortcut
              ? prettyShortcut(config.selectionShortcut)
              : '录制快捷键'}
        </button>
        <button
          className="minor"
          onClick={() =>
            update({
              selectionShortcut: config.selectionShortcut ? '' : defaults.selectionShortcut,
            })
          }
        >
          {config.selectionShortcut ? '停用' : '恢复默认'}
        </button>
      </div>
      {status.settings.selectionShortcut && !status.selectionActive && (
        <div className="danger">划词快捷键注册失败，请更换组合。</div>
      )}
      {toggle('collapse', '自动收起悬浮会话', '切换到其他窗口时收进胶囊，置顶时保持展开。')}
      <h2>本地记录</h2>
      {toggle('sessions', '自动保存会话', '保存已完成的问答及其原文或截图。')}
      {limits('chat')}
      {toggle('clipboard', '记录剪贴板', '开启后记录新复制的文本和 PNG，保存在本机。')}
      {limits('clip')}
      {status.error && (
        <div role="alert" className="danger">
          {status.error}
        </div>
      )}
      <div className="hint">
        <ShieldCheck size={16} />
        天数或条数任一超限即自动清理。永久保存的会话和收藏会保留。关闭记录后，可在「会话与剪贴板」清空已有记录。
      </div>
      <label className="field">
        跳过以下应用的划词和剪贴板记录
        <textarea
          rows={4}
          placeholder="每行一个应用名称或 Bundle ID"
          spellCheck={false}
          value={config.blocked.join('\n')}
          onChange={(e) => update({ blocked: e.target.value.split('\n') })}
        />
      </label>
      <button className="minor" onClick={() => update({ blocked: [...defaults.blocked] })}>
        恢复默认排除名单
      </button>
      <div className="row privacy-save">
        <span role="status">{message}</span>
        <button className="primary" disabled={saving} onClick={save}>
          保存设置
        </button>
      </div>
    </div>
  )
}
