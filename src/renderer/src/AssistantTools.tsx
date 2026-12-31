import './screenshot.css'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUpRight,
  FileText,
  Table2,
  Bug,
  Zap,
  Search,
  X,
  ZoomIn,
  ZoomOut,
  Maximize2,
} from 'lucide-react'
import { defaultPrompts } from '../../shared/providers'

export function Screenshot({
  image,
  className = '',
  children,
}: {
  image: string
  className?: string
  children?: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [zoom, setZoom] = useState(false)
  return (
    <>
      <button
        type="button"
        className={'shot ' + className}
        aria-label="放大查看截图"
        title="放大查看截图"
        onClick={() => {
          setZoom(false)
          dialog.current?.showModal()
        }}
      >
        <img src={image} alt="截图" draggable={false} />
        {children ?? (
          <span>
            <Maximize2 size={14} />
          </span>
        )}
      </button>
      <dialog
        ref={dialog}
        aria-label="截图预览"
        className="lightbox"
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close()
        }}
      >
        <div className="lightbox-actions">
          <button
            onClick={() => setZoom(!zoom)}
            aria-label={zoom ? '适应窗口' : '原始大小'}
            title={zoom ? '适应窗口' : '原始大小'}
          >
            {zoom ? <ZoomOut size={18} /> : <ZoomIn size={18} />}
          </button>
          <button
            onClick={() => dialog.current?.close()}
            aria-label="关闭预览"
            title="关闭预览 (Esc)"
          >
            <X size={18} />
          </button>
        </div>
        <div
          className={'lightbox-stage ' + (zoom ? 'actual' : '')}
          onClick={(e) => {
            if (e.target === e.currentTarget) dialog.current?.close()
          }}
        >
          <img src={image} alt="截图原图" onClick={() => setZoom(!zoom)} />
        </div>
      </dialog>
    </>
  )
}

const shortcuts = [
  { title: '总结内容', Icon: FileText },
  { title: '提取表格', Icon: Table2 },
  { title: '分析报错', Icon: Bug },
]
function info(text: string) {
  return shortcuts[defaultPrompts.indexOf(text)] ?? { title: text, Icon: Zap }
}

interface PromptProps {
  prompts: string[]
  names?: string[]
  textLanguage?: string
  disabled: boolean
  send: (text: string) => void
}
export function PromptActions({ prompts, names, textLanguage, disabled, send }: PromptProps) {
  const palette = useRef<HTMLDialogElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const commands = prompts.map((text, i) => {
    const { title, Icon } = info(text)
    const prompt = textLanguage && text === defaultPrompts[0] ? '总结这段文字的要点' : text
    return { title: names?.[i] || title, Icon, prompt }
  })
  if (textLanguage)
    commands.unshift({
      title: '翻译',
      Icon: FileText,
      prompt: '请将原文翻译为' + textLanguage + '，只输出译文。',
    })
  const matches = commands.filter(({ title, prompt }) =>
    (title + prompt).toLowerCase().includes(query.trim().toLowerCase())
  )
  const source = textLanguage ? '原文' : '截图'
  const open = () => {
    setQuery('')
    setSelected(0)
    palette.current?.showModal()
    search.current?.focus()
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && !disabled && palette.current) {
        e.preventDefault()
        if (palette.current?.open) palette.current.close()
        else if (!document.querySelector('dialog[open], .model-menu')) open()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [disabled])
  useEffect(() => {
    palette.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  const run = (text: string) => {
    if (!text || disabled) return
    palette.current?.close()
    send(text)
  }
  if (!commands.length) return null
  return (
    <>
      <div className="quick-actions">
        {commands.slice(0, 3).map(({ title, Icon, prompt }, i) => {
          return (
            <button
              type="button"
              key={i}
              disabled={disabled}
              onClick={() => run(prompt)}
              title={'发送' + source + '和指令 · ' + prompt}
            >
              <Icon size={14} />
              <span>{title}</span>
            </button>
          )
        })}
        <button
          type="button"
          disabled={disabled}
          onClick={open}
          aria-label="搜索快捷指令"
          title="搜索快捷指令 (⌘K)"
          className="command-toggle"
        >
          <Zap size={14} />
          <span>指令</span>
          <kbd>⌘K</kbd>
        </button>
      </div>
      <dialog
        ref={palette}
        className="command-dialog"
        aria-label="快捷指令"
        onClick={(e) => {
          if (e.target === e.currentTarget) palette.current?.close()
        }}
      >
        <div>
          <div className="command-search">
            <Search size={17} />
            <input
              ref={search}
              placeholder="搜索快捷指令"
              aria-label="搜索快捷指令"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setSelected(0)
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || !matches.length) return
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  setSelected(
                    (selected + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length
                  )
                }
                if (e.key === 'Enter') {
                  e.preventDefault()
                  run(matches[selected]?.prompt)
                }
              }}
            />
            <button onClick={() => palette.current?.close()}>Esc</button>
          </div>
          <div className="command-list" role="listbox" aria-label="选择并发送指令">
            {!matches.length && <p>没有匹配的指令</p>}
            {matches.map(({ title, Icon, prompt }, i) => {
              return (
                <button
                  type="button"
                  key={i}
                  role="option"
                  aria-selected={selected === i}
                  onMouseMove={() => setSelected(i)}
                  onClick={() => run(prompt)}
                >
                  <Icon size={16} />
                  <span>
                    <strong>{title}</strong>
                    {title !== prompt && <small>{prompt}</small>}
                  </span>
                  <ArrowUpRight size={15} />
                </button>
              )
            })}
          </div>
          <div className="command-help">↑ ↓ 选择　↵ 发送{source}和指令</div>
        </div>
      </dialog>
    </>
  )
}
