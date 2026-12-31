import { useEffect, useState } from 'react'
import {
  Archive,
  Bookmark,
  Check,
  ChevronDown,
  GripVertical,
  MessageSquare,
  Minus,
  Pin,
  PinOff,
} from 'lucide-react'
import type { FoldedChat } from '../../shared/workspace'
import { dragStyle, noDragStyle } from './lib/icons'

export function Capsule() {
  const [rows, setRows] = useState<FoldedChat[]>([])
  const [expanded, setExpanded] = useState(window.innerWidth > 150)
  useEffect(() => {
    document.body.classList.add('capsule-body')
    const resize = () => setExpanded(window.innerWidth > 150)
    const refresh = () => void window.api.foldedChats().then(setRows)
    window.addEventListener('resize', resize)
    const off = window.api.onWorkspaceChanged(refresh)
    refresh()
    return () => {
      off()
      window.removeEventListener('resize', resize)
      document.body.classList.remove('capsule-body')
    }
  }, [])
  return (
    <div
      className={'capsule' + (expanded ? ' expanded' : '')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') void window.api.floatAction('dismiss')
      }}
    >
      <div className="capsule-bar">
        <span style={dragStyle()}>
          <GripVertical size={15} />
        </span>
        <button
          aria-label={expanded ? '收起会话列表' : '展开会话列表'}
          aria-expanded={expanded}
          onClick={() => window.api.floatAction(expanded ? 'dismiss' : 'expand')}
        >
          <MessageSquare size={15} />
          {rows.length} {expanded ? '个会话' : ''}
          <ChevronDown size={14} />
        </button>
      </div>
      {expanded && (
        <div className="capsule-list">
          {rows.map((row) => (
            <button
              key={row.id}
              title={row.title}
              onClick={() => window.api.floatAction('resume', row.id)}
            >
              {row.title}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function FloatTools({ initialKept }: { initialKept: boolean }) {
  const [pinned, pin] = useState(false)
  const [kept, keep] = useState(initialKept)
  const [error, fail] = useState(false)
  useEffect(
    () => window.api.onWorkspaceChanged(() => void window.api.floatAction('state').then(keep)),
    []
  )
  const tools = [
    { action: 'keep', title: kept ? '取消永久保存' : '永久保存会话', active: kept, Icon: Archive },
    {
      action: 'pin',
      title: pinned ? '取消置顶' : '置顶',
      active: pinned,
      Icon: pinned ? PinOff : Pin,
    },
    { action: 'fold', title: '收进悬浮胶囊', active: undefined, Icon: Minus },
  ] as const
  return (
    <div className="float-tools" style={noDragStyle()}>
      {error && <span role="alert">保存失败</span>}
      {tools.map(({ title, active, Icon, action }) => (
        <button
          key={action}
          title={title}
          aria-label={title}
          aria-pressed={active}
          onClick={async () => {
            fail(false)
            try {
              const value = await window.api.floatAction(action)
              if (action === 'keep') keep(value)
              else if (action === 'pin') pin(value)
              else pin(false)
            } catch {
              fail(true)
            }
          }}
        >
          <Icon size={15} />
        </button>
      ))}
    </div>
  )
}

export function ContextText({ text, origin }: { text: string; origin?: string }) {
  const [saved, setSaved] = useState(false)
  const [failed, fail] = useState(false)
  return (
    <div className="context-text">
      <div>
        <strong>{origin || '选中文字'}</strong>
        <button
          onClick={async () => {
            try {
              setSaved(await window.api.floatAction('collect'))
              fail(false)
            } catch {
              fail(true)
            }
          }}
        >
          {saved ? <Check size={14} /> : <Bookmark size={14} />}
          {failed ? '重试' : saved ? '已收藏' : '收藏原文'}
        </button>
      </div>
      <p>{text}</p>
    </div>
  )
}
