import './lib/theme'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { JSX, MouseEvent as ReactMouseEvent, ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { CaptureAction, OverlayInitPayload, Rect } from '../../shared/types'
import { createMosaicSource, drawShape } from './overlay/draw'
import type { Pointer, Shape, Tool } from './overlay/shapes'
import {
  IconArrow,
  IconClose,
  IconCopy,
  IconGlobe,
  IconMosaic,
  IconPen,
  IconPin,
  IconRect,
  IconSave,
  IconSpark,
  IconText,
  IconUndo,
} from './lib/icons'
import { api } from './lib/api'
import { ScanText, ShieldCheck, GalleryVerticalEnd, SquareTerminal } from 'lucide-react'
import './overlay/toolbar.css'
import './styles.css'

type Phase = 'idle' | 'selecting' | 'selected'

interface Scene {
  phase: Phase
  sel: Rect | null
  dragStart: Pointer | null
  mode: null | 'new' | 'draw'
  tool: Tool | null
  shapes: Shape[]
  draft: Shape | null
}

function normRect(a: Pointer, b: Pointer, maxW: number, maxH: number): Rect {
  const x1 = Math.max(0, Math.min(a.x, b.x))
  const y1 = Math.max(0, Math.min(a.y, b.y))
  const x2 = Math.min(maxW, Math.max(a.x, b.x))
  const y2 = Math.min(maxH, Math.max(a.y, b.y))
  return { x: x1, y: y1, w: Math.max(0, x2 - x1), h: Math.max(0, y2 - y1) }
}

function pointInRect(p: Pointer, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h
}

function createDraft(tool: Exclude<Tool, 'text'>, pt: Pointer): Shape {
  if (tool === 'arrow') return { type: 'arrow', x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y }
  if (tool === 'pen') return { type: 'pen', points: [pt] }
  return { type: tool, x: pt.x, y: pt.y, w: 0, h: 0 }
}

function updateDraft(draft: Shape, origin: Pointer, pt: Pointer, maxW: number, maxH: number): void {
  if (draft.type === 'rect' || draft.type === 'mosaic') {
    const r = normRect(origin, pt, maxW, maxH)
    draft.x = r.x
    draft.y = r.y
    draft.w = r.w
    draft.h = r.h
  } else if (draft.type === 'arrow') {
    draft.x2 = pt.x
    draft.y2 = pt.y
  } else if (draft.type === 'pen') {
    const last = draft.points[draft.points.length - 1]
    if (Math.hypot(pt.x - last.x, pt.y - last.y) >= 2) draft.points.push(pt)
  }
}

function isMeaningful(shape: Shape): boolean {
  switch (shape.type) {
    case 'rect':
    case 'mosaic':
      return shape.w >= 4 && shape.h >= 4
    case 'arrow':
      return Math.hypot(shape.x2 - shape.x1, shape.y2 - shape.y1) >= 8
    case 'pen':
      return shape.points.length >= 2
    case 'redact':
      return shape.boxes.length > 0
    case 'text':
      return shape.text.trim().length > 0
  }
}

function cornerPoints(sel: Rect): Array<[number, number]> {
  return [
    [sel.x, sel.y],
    [sel.x + sel.w, sel.y],
    [sel.x, sel.y + sel.h],
    [sel.x + sel.w, sel.y + sel.h],
  ]
}

export default function Overlay(): JSX.Element {
  const hover = useRef<Rect | null>(null)
  const [hint, setHint] = useState('')
  const checking = useRef(false)
  const [init, setInit] = useState<OverlayInitPayload | null>(null)
  const initRef = useRef<OverlayInitPayload | null>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const mosaicRef = useRef<HTMLCanvasElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const rafRef = useRef(0)
  const sceneRef = useRef<Scene>({
    phase: 'idle',
    sel: null,
    dragStart: null,
    mode: null,
    tool: null,
    shapes: [],
    draft: null,
  })
  const [, setTick] = useState(0)
  const [textEdit, setTextEdit] = useState<Pointer | null>(null)
  const textEditRef = useRef<Pointer | null>(null)
  const textInputRef = useRef<HTMLInputElement | null>(null)

  const bounce = useCallback((): void => setTick((t) => t + 1), [])

  // ---------- 接收主进程发来的截图 ----------
  useEffect(() => {
    const off = window.api.onOverlayInit((p) => {
      const img = new Image()
      img.onload = () => {
        imgRef.current = img
        mosaicRef.current = createMosaicSource(img, p.cssWidth, p.cssHeight)
        initRef.current = p
        setInit(p)
      }
      img.onerror = () => window.api.overlayCancel()
      img.src = p.imageDataUrl
    })
    window.api.overlayReady()
    // 兜底：6 秒内收不到截图数据就自动退出，避免停留在黑屏
    const timer = window.setTimeout(() => {
      if (!initRef.current) window.api.overlayCancel()
    }, 6000)
    return () => {
      off()
      window.clearTimeout(timer)
    }
  }, [])

  // ---------- 绘制 ----------
  const drawScene = useCallback((): void => {
    const canvas = canvasRef.current
    const p = initRef.current
    if (!canvas || !p) return
    const dpr = window.devicePixelRatio || 1
    const wPx = Math.round(p.cssWidth * dpr)
    const hPx = Math.round(p.cssHeight * dpr)
    if (canvas.width !== wPx || canvas.height !== hPx) {
      canvas.width = wPx
      canvas.height = hPx
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const s = sceneRef.current
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, p.cssWidth, p.cssHeight)

    const sel = s.phase === 'idle' ? hover.current : s.sel
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)'
    if (sel && sel.w > 0 && sel.h > 0) {
      ctx.fillRect(0, 0, p.cssWidth, sel.y)
      ctx.fillRect(0, sel.y + sel.h, p.cssWidth, p.cssHeight - sel.y - sel.h)
      ctx.fillRect(0, sel.y, sel.x, sel.h)
      ctx.fillRect(sel.x + sel.w, sel.y, p.cssWidth - sel.x - sel.w, sel.h)

      ctx.save()
      ctx.beginPath()
      ctx.rect(sel.x, sel.y, sel.w, sel.h)
      ctx.clip()
      for (const sh of s.shapes) if (sh.type !== 'redact') drawShape(ctx, sh, mosaicRef.current)
      if (s.draft) drawShape(ctx, s.draft, mosaicRef.current)
      for (const sh of s.shapes) if (sh.type === 'redact') drawShape(ctx, sh, null)
      ctx.restore()

      // 选区边框 + 四角小方块
      ctx.save()
      ctx.strokeStyle = '#3b82f6'
      ctx.lineWidth = 1.5
      ctx.strokeRect(sel.x + 0.75, sel.y + 0.75, sel.w - 1.5, sel.h - 1.5)
      ctx.fillStyle = '#ffffff'
      for (const [hx, hy] of cornerPoints(sel)) {
        ctx.fillRect(hx - 3, hy - 3, 6, 6)
        ctx.strokeRect(hx - 3, hy - 3, 6, 6)
      }
      ctx.restore()
    } else {
      ctx.fillRect(0, 0, p.cssWidth, p.cssHeight)
    }
  }, [])

  const scheduleDraw = useCallback((): void => {
    if (rafRef.current) return
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0
      drawScene()
    })
  }, [drawScene])

  useEffect(() => {
    if (init) drawScene()
  }, [init, drawScene])

  // ---------- 文字输入 ----------
  const commitText = useCallback((): void => {
    const pos = textEditRef.current
    const value = textInputRef.current?.value.trim() ?? ''
    textEditRef.current = null
    setTextEdit(null)
    if (pos && value) {
      sceneRef.current.shapes.push({ type: 'text', x: pos.x, y: pos.y, text: value })
      scheduleDraw()
    }
  }, [scheduleDraw])

  // ---------- 确认导出 ----------
  const snapshot = useCallback(() => {
    const s = sceneRef.current
    const p = initRef.current
    const img = imgRef.current
    if (!p || !img || !s.sel || s.sel.w < 1 || s.sel.h < 1) return

    const scaleX = p.pixelWidth / p.cssWidth
    const scaleY = p.pixelHeight / p.cssHeight
    const outW = Math.max(1, Math.round(s.sel.w * scaleX))
    const outH = Math.max(1, Math.round(s.sel.h * scaleY))
    const c = document.createElement('canvas')
    c.width = outW
    c.height = outH
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.scale(scaleX, scaleY)
    ctx.translate(-s.sel.x, -s.sel.y)
    ctx.drawImage(img, 0, 0, p.cssWidth, p.cssHeight)
    for (const sh of s.shapes) if (sh.type !== 'redact') drawShape(ctx, sh, mosaicRef.current)

    for (const sh of s.shapes) if (sh.type === 'redact') drawShape(ctx, sh, null)
    return {
      pngDataUrl: c.toDataURL('image/png'),
      logicalWidth: Math.round(s.sel.w),
      logicalHeight: Math.round(s.sel.h),
      screenX: Math.round(p.offsetX + s.sel.x),
      screenY: Math.round(p.offsetY + s.sel.y),
    }
  }, [])

  const confirm = useCallback(
    (action: CaptureAction): void => {
      if (checking.current || sceneRef.current.phase !== 'selected') return
      if (action === 'scroll' && sceneRef.current.shapes.length) {
        setHint('请先撤销标注再开始长图，避免后续画面覆盖遮挡区域')
        return
      }
      const payload = snapshot()
      if (payload) window.api.overlaySubmit({ action, ...payload })
    },
    [snapshot]
  )

  const redact = async () => {
    const sel = sceneRef.current.sel,
      payload = snapshot()
    if (!sel || !payload || checking.current) return
    checking.current = true
    setHint('正在本地识别手机号、邮箱和密钥…')
    try {
      const { blocks } = await api.ocr(payload.pngDataUrl)
      const sensitive =
        /(?:1[3-9]\d{9}|[\w.+-]+@[\w.-]+\.\w+|(?:sk-|ghp_|AKIA|Bearer)[A-Za-z0-9_-]{8,}|\d{15,19}[xX]?|(?:api[_-]?key|password|密码|密钥)[:：=])/i
      const boxes = blocks
        .filter((b) => sensitive.test(b.text.replace(/\s/g, '')))
        .map((b) => ({
          x: sel.x + b.x * sel.w - 4,
          y: sel.y + b.y * sel.h - 2,
          w: b.w * sel.w + 8,
          h: b.h * sel.h + 4,
        }))
      if (boxes.length) sceneRef.current.shapes.push({ type: 'redact', boxes })
      setHint(
        boxes.length
          ? '已遮挡 ' + boxes.length + ' 行 · 请核对后再发送，⌘Z 撤销'
          : '未匹配敏感行 · 仍需手动核对'
      )
      scheduleDraw()
    } catch {
      setHint('识别失败，请使用马赛克手动遮挡')
    } finally {
      checking.current = false
    }
  }

  // ---------- 键盘 ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (textEditRef.current || (checking.current && e.key !== 'Escape')) return
      if (e.key === 'Escape') {
        e.preventDefault()
        window.api.overlayCancel()
      } else if (e.key === 'Enter') {
        if (sceneRef.current.phase === 'selected') {
          e.preventDefault()
          confirm('copy')
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        const s = sceneRef.current
        if (s.phase === 'selected' && s.shapes.length > 0) {
          e.preventDefault()
          s.shapes.pop()
          setHint('')
          bounce()
          scheduleDraw()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirm, bounce, scheduleDraw])

  // ---------- 鼠标 ----------
  const getPos = (e: ReactMouseEvent): Pointer => ({ x: e.clientX, y: e.clientY })

  const handleMouseDown = (e: ReactMouseEvent<HTMLDivElement>): void => {
    if (e.button !== 0 || checking.current) return
    setHint('')
    const p = initRef.current
    if (!p) return
    const s = sceneRef.current
    const pt = getPos(e)

    if (textEditRef.current) {
      commitText()
      return
    }

    if (s.phase === 'idle' || !s.sel) {
      s.phase = 'selecting'
      s.mode = 'new'
      s.dragStart = pt
      s.sel = { x: pt.x, y: pt.y, w: 0, h: 0 }
      s.shapes = []
      s.draft = null
      bounce()
      scheduleDraw()
      return
    }

    if (!pointInRect(pt, s.sel)) {
      // 选区外点击：重新开始选区
      s.phase = 'selecting'
      s.mode = 'new'
      s.dragStart = pt
      s.sel = { x: pt.x, y: pt.y, w: 0, h: 0 }
      s.shapes = []
      s.draft = null
      s.tool = null
      bounce()
      scheduleDraw()
      return
    }

    if (s.tool === 'text') {
      textEditRef.current = pt
      setTextEdit(pt)
      return
    }
    if (s.tool) {
      s.mode = 'draw'
      s.dragStart = pt
      s.draft = createDraft(s.tool, pt)
      scheduleDraw()
    }
  }

  const handleMouseMove = (e: ReactMouseEvent<HTMLDivElement>): void => {
    const s = sceneRef.current
    const p = initRef.current
    if (!p) return
    const pt = getPos(e)
    if (!s.mode) {
      if (s.phase === 'idle') {
        const target = p.windows?.find((r) => pointInRect(pt, r)) ?? null
        if (target !== hover.current) {
          hover.current = target
          scheduleDraw()
        }
      }
      return
    }
    if (s.mode === 'new' && s.dragStart) {
      s.sel = normRect(s.dragStart, pt, p.cssWidth, p.cssHeight)
      bounce()
      scheduleDraw()
    } else if (s.mode === 'draw' && s.draft && s.dragStart) {
      updateDraft(s.draft, s.dragStart, pt, p.cssWidth, p.cssHeight)
      scheduleDraw()
    }
  }

  const handleMouseUp = (): void => {
    const s = sceneRef.current
    if (s.mode === 'new') {
      if (s.sel && s.sel.w < 4 && s.sel.h < 4 && s.dragStart) {
        const pt = s.dragStart
        s.sel = initRef.current?.windows?.find((r) => pointInRect(pt, r)) ?? s.sel
      }
      s.mode = null
      s.dragStart = null
      if (s.sel && s.sel.w >= 4 && s.sel.h >= 4) {
        s.phase = 'selected'
      } else {
        s.phase = 'idle'
        s.sel = null
      }
      bounce()
      scheduleDraw()
    } else if (s.mode === 'draw') {
      const d = s.draft
      s.mode = null
      s.draft = null
      s.dragStart = null
      if (d && isMeaningful(d)) s.shapes.push(d)
      bounce()
      scheduleDraw()
    }
  }

  const selectTool = (t: Tool): void => {
    const s = sceneRef.current
    s.tool = s.tool === t ? null : t
    bounce()
  }

  const undo = (): void => {
    const s = sceneRef.current
    if (s.shapes.length === 0) return
    s.shapes.pop()
    setHint('')
    bounce()
    scheduleDraw()
  }

  // ---------- 渲染 ----------
  const s = sceneRef.current
  const sel = s.sel
  const showToolbar = s.phase === 'selected' && !!sel && !!init
  const pxScaleX = init ? init.pixelWidth / init.cssWidth : 1
  const pxScaleY = init ? init.pixelHeight / init.cssHeight : 1

  const bar = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = bar.current
    if (!el || !sel || !showToolbar) return
    const position = () => {
      const { offsetWidth: w, offsetHeight: h } = el
      const x = Math.min(window.innerWidth - w - 8, Math.max(8, sel.x + (sel.w - w) / 2))
      const below = sel.y + sel.h + 10
      const above = sel.y - h - 10
      const y =
        below + h + 8 <= window.innerHeight ? below : above >= 8 ? above : window.innerHeight - h - 10
      el.style.left = Math.round(Math.max(8, x)) + 'px'
      el.style.top = Math.round(Math.max(8, y)) + 'px'
      el.dataset.hint = y < 52 ? 'bottom' : 'top'
    }
    position()
    const watcher = new ResizeObserver(position)
    watcher.observe(el)
    return () => watcher.disconnect()
  }, [sel, showToolbar])

  return (
    <div
      className="fixed inset-0 select-none overflow-hidden bg-black"
      style={{ cursor: s.tool === 'text' ? 'text' : 'crosshair' }}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onContextMenu={(e) => {
        e.preventDefault()
        window.api.overlayCancel()
      }}
      onMouseEnter={() => window.api.overlayFocus()}
    >
      {!init && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-white/50">
          正在截取屏幕…
        </div>
      )}
      {init && (
        <img
          src={init.imageDataUrl}
          alt=""
          draggable={false}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
      )}
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />

      {sel && sel.w > 0 && sel.h > 0 && init && (
        <div
          className="pointer-events-none absolute z-10 rounded bg-black/70 px-1.5 py-0.5 text-xs text-white/90"
          style={{
            left: Math.max(4, Math.min(sel.x, init.cssWidth - 110)),
            top: sel.y > 28 ? sel.y - 24 : sel.y + 6,
          }}
        >
          {Math.round(sel.w * pxScaleX)} × {Math.round(sel.h * pxScaleY)}
        </div>
      )}

      {showToolbar && (
        <div
          ref={bar}
          className="capture-bar glass reveal"
          role="toolbar"
          aria-label="截图工具"
          onMouseDown={(e) => e.stopPropagation()}
        >
          {hint && (
            <div role="status" className="tool-hint glass">
              {hint}
            </div>
          )}
          <ToolBtn active={s.tool === 'rect'} onClick={() => selectTool('rect')} title="矩形">
            <IconRect />
          </ToolBtn>
          <ToolBtn active={s.tool === 'arrow'} onClick={() => selectTool('arrow')} title="箭头">
            <IconArrow />
          </ToolBtn>
          <ToolBtn active={s.tool === 'pen'} onClick={() => selectTool('pen')} title="画笔">
            <IconPen />
          </ToolBtn>
          <ToolBtn active={s.tool === 'text'} onClick={() => selectTool('text')} title="文字">
            <IconText />
          </ToolBtn>
          <ToolBtn active={s.tool === 'mosaic'} onClick={() => selectTool('mosaic')} title="马赛克">
            <IconMosaic />
          </ToolBtn>
          <Divider />
          <ToolBtn onClick={undo} disabled={s.shapes.length === 0} title="撤销 (⌘Z)">
            <IconUndo />
          </ToolBtn>
          <Divider />
          <ToolBtn onClick={() => confirm('copy')} title="复制 (Enter)">
            <IconCopy />
          </ToolBtn>
          <ToolBtn onClick={() => confirm('save')} title="保存为 PNG">
            <IconSave />
          </ToolBtn>
          <ToolBtn onClick={() => confirm('pin')} title="贴图置顶">
            <IconPin />
          </ToolBtn>
          <ToolBtn onClick={() => confirm('scroll')} title="长图 · 向下滚动，手动追加">
            <GalleryVerticalEnd />
          </ToolBtn>
          <Divider />
          <ToolBtn onClick={() => void redact()} title="本地检测并遮挡敏感行，发送前请核对">
            <ShieldCheck />
            <span>脱敏</span>
          </ToolBtn>
          <ToolBtn onClick={() => confirm('ocr')} title="本地 OCR 提取文字">
            <ScanText />
            <span>提取</span>
          </ToolBtn>
          <ToolBtn onClick={() => confirm('translate')} title="翻译图中文字">
            <IconGlobe />
            <span>翻译</span>
          </ToolBtn>
          <ToolBtn onClick={() => confirm('qoder')} title="复制截图并打开 Qoder，手动粘贴提问">
            <SquareTerminal />
            <span>Qoder</span>
          </ToolBtn>
          <ToolBtn onClick={() => confirm('ask')} title="向 AI 提问" primary>
            <IconSpark />
            <span>问 AI</span>
          </ToolBtn>
          <Divider />
          <ToolBtn onClick={() => window.api.overlayCancel()} title="取消 (Esc)">
            <IconClose />
          </ToolBtn>
        </div>
      )}

      {textEdit && (
        <input
          ref={textInputRef}
          autoFocus
          className="absolute z-20 min-w-24 rounded border border-[#ff453a] bg-black/50 px-1 py-0.5 text-base text-[#ff453a] outline-none"
          style={{ left: textEdit.x, top: textEdit.y }}
          onMouseDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') commitText()
            else if (e.key === 'Escape') {
              textEditRef.current = null
              setTextEdit(null)
            }
          }}
          onBlur={() => commitText()}
        />
      )}
    </div>
  )
}

function Divider(): JSX.Element {
  return <div className="tool-divider" />
}

interface ToolBtnProps {
  primary?: boolean
  active?: boolean
  disabled?: boolean
  onClick: () => void
  title: string
  children: ReactNode
}

function ToolBtn({ primary, active, disabled, onClick, title, children }: ToolBtnProps): JSX.Element {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      aria-label={title}
      aria-pressed={active}
      className={primary ? 'tool-primary' : ''}
    >
      {children}
    </button>
  )
}

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(<Overlay />)
}
