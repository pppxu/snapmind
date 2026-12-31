import { BrowserWindow, nativeImage, screen } from 'electron'
import { join } from 'node:path'
import { IPC } from '../shared/channels'
import type {
  AssistantInitPayload,
  AssistantMode,
  OverlayInitPayload,
  PinInitPayload,
} from '../shared/types'
import { copyPngToClipboard } from './clipboard'

const PRELOAD = join(__dirname, '../preload/index.js')

let mainWindow: BrowserWindow | null = null

function defaultWebPreferences(): Electron.WebPreferences {
  return {
    preload: PRELOAD,
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
  }
}

export function loadRendererPage(
  win: BrowserWindow,
  page: 'index' | 'overlay' | 'pin' | 'assistant'
): void {
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  const file = `${page}.html`
  if (devUrl) {
    void win.loadURL(`${devUrl}/${file}`)
  } else {
    void win.loadFile(join(__dirname, '../renderer', file))
  }
}

// ---------- 主窗口 ----------

export function createMainWindow(): BrowserWindow {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show()
    mainWindow.focus()
    return mainWindow
  }
  const win = new BrowserWindow({
    width: 826,
    height: 658,
    minWidth: 640,
    minHeight: 540,
    title: 'SnapMind',
    backgroundColor: '#0f1115',
    titleBarStyle: 'hiddenInset',
    show: false,
    webPreferences: defaultWebPreferences(),
  })
  win.once('ready-to-show', () => win.show())
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })
  loadRendererPage(win, 'index')
  mainWindow = win
  return win
}

export function getMainWindow(): BrowserWindow | null {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
}

// ---------- 截图覆盖层 ----------

interface OverlayEntry {
  win: BrowserWindow
  payload: OverlayInitPayload
}

const overlays = new Map<number, OverlayEntry>()

export function createOverlayWindows(payloads: OverlayInitPayload[]): BrowserWindow[] {
  const wins: BrowserWindow[] = []
  for (const payload of payloads) {
    const win = new BrowserWindow({
      x: payload.offsetX,
      y: payload.offsetY,
      width: payload.cssWidth,
      height: payload.cssHeight,
      frame: false,
      movable: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      show: false,
      backgroundColor: '#000000',
      webPreferences: defaultWebPreferences(),
    })
    // 覆盖菜单栏 / 程序坞 / 全屏应用
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    const id = win.webContents.id
    overlays.set(id, { win, payload })
    win.on('closed', () => overlays.delete(id))
    // 诊断：转发浮层渲染进程的日志与加载错误
    win.webContents.on('did-finish-load', () =>
      console.log(`[overlay] did-finish-load display=${payload.displayId}`)
    )
    win.webContents.on('did-fail-load', (_e, code, desc, url) => {
      console.error(`[overlay] did-fail-load code=${code} ${desc} url=${url}`)
    })
    win.webContents.on('preload-error', (_e, preloadPath, error) => {
      console.error(`[overlay] preload-error ${preloadPath}`, error)
    })
    win.webContents.on('console-message', ((...args: unknown[]) => {
      const first = args[0] as
        | { message?: string; level?: string; lineNumber?: number; sourceId?: string }
        | undefined
      if (first && typeof first === 'object' && 'message' in first) {
        console.log(
          `[overlay:console:${first.level}] ${first.message} (${first.sourceId}:${first.lineNumber})`
        )
      } else {
        console.log(`[overlay:console] ${String(args[2])} (${String(args[4])}:${String(args[3])})`)
      }
    }) as (...args: unknown[]) => void)
    loadRendererPage(win, 'overlay')
    win.once('ready-to-show', () => {
      const cursor = screen.getCursorScreenPoint()
      const onCursorScreen =
        cursor.x >= payload.offsetX &&
        cursor.x < payload.offsetX + payload.cssWidth &&
        cursor.y >= payload.offsetY &&
        cursor.y < payload.offsetY + payload.cssHeight
      if (onCursorScreen) {
        win.show()
        win.focus()
      } else {
        win.showInactive()
      }
    })
    wins.push(win)
  }
  return wins
}

export function hasOverlays(): boolean {
  return overlays.size > 0
}

export function hasOverlay(senderId: number): boolean {
  return overlays.has(senderId)
}

export function sendOverlayInit(senderId: number): void {
  const entry = overlays.get(senderId)
  if (!entry) return
  entry.win.webContents.send(IPC.OverlayInit, entry.payload)
}

export function focusOverlay(senderId: number): void {
  const entry = overlays.get(senderId)
  if (entry && !entry.win.isDestroyed()) entry.win.focus()
}

export function closeOverlays(): void {
  for (const { win } of overlays.values()) {
    if (!win.isDestroyed()) win.destroy()
  }
  overlays.clear()
}

// ---------- 贴图窗口 ----------

interface PinEntry {
  win: BrowserWindow
  payload: PinInitPayload
}

const pins = new Map<number, PinEntry>()

export function createPinWindow(payload: PinInitPayload): void {
  const width = Math.max(20, Math.round(payload.width))
  const height = Math.max(20, Math.round(payload.height))
  // 贴图落在截取时的屏幕位置，clamp 到屏幕工作区内
  const display = screen.getDisplayNearestPoint({ x: payload.x, y: payload.y })
  const area = display.workArea
  const x = Math.min(Math.max(payload.x, area.x), area.x + area.width - width)
  const y = Math.min(Math.max(payload.y, area.y), area.y + area.height - height)

  const win = new BrowserWindow({
    x,
    y,
    width,
    height,
    frame: false,
    transparent: true,
    hasShadow: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: defaultWebPreferences(),
  })
  win.setAlwaysOnTop(true, 'floating')
  const id = win.webContents.id
  pins.set(id, { win, payload: { ...payload, x, y, width, height } })
  win.on('closed', () => pins.delete(id))
  loadRendererPage(win, 'pin')
  win.once('ready-to-show', () => win.show())
}

export function sendPinInit(senderId: number): void {
  const entry = pins.get(senderId)
  if (!entry) return
  entry.win.webContents.send(IPC.PinInit, entry.payload)
}

export function copyPinImage(senderId: number): void {
  const entry = pins.get(senderId)
  if (!entry) return
  const image = nativeImage.createFromDataURL(entry.payload.image)
  void copyPngToClipboard(image.toPNG())
}

export function closePin(senderId: number): void {
  const entry = pins.get(senderId)
  if (entry && !entry.win.isDestroyed()) entry.win.close()
}

// ---------- AI 助手窗口（翻译 / 问答，按模式各复用同一个窗口） ----------

interface AssistantEntry {
  current: AssistantInitPayload
  win: BrowserWindow
  mode: AssistantMode
  scroll?: AssistantInitPayload
  pendingInit: AssistantInitPayload | null
  ready: boolean
}

const assistants = new Map<number, AssistantEntry>()
const assistantByMode = new Map<AssistantMode, BrowserWindow>()

export function createAssistantWindow(payload: AssistantInitPayload): void {
  // 同模式的窗口已存在：复用窗口，刷新截图并重新执行（翻译重译 / 问答开新会话）
  if (payload.mode === 'ask' && payload.historyId && resumeChat(payload.historyId)) return
  const existing = payload.mode === 'ask' ? undefined : assistantByMode.get(payload.mode)
  if (existing && !existing.isDestroyed()) {
    const entry = assistants.get(existing.webContents.id)
    if (entry) entry.current = payload
    if (entry && payload.mode === 'scroll') entry.scroll = payload
    if (entry && entry.ready) {
      existing.webContents.send(IPC.AssistantInit, payload)
    } else if (entry) {
      entry.pendingInit = payload
    }
    if (existing.isMinimized()) existing.restore()
    existing.show()
    existing.focus()
    return
  }

  const floating = payload.mode === 'ask'
  const width = payload.mode === 'scroll' ? 360 : floating ? 484 : 560
  const height = payload.mode === 'scroll' ? 360 : payload.text ? 424 : floating ? 568 : 680
  const cursor = screen.getCursorScreenPoint()
  const anchor =
    floating && payload.x !== undefined && payload.y !== undefined
      ? { x: payload.x, y: payload.y }
      : cursor
  const area = screen.getDisplayNearestPoint(anchor).workArea
  const right = anchor.x + payload.width + 12
  const left = anchor.x - width - 12
  const fitsSide = right + width <= area.x + area.width || left >= area.x
  const side = right + width <= area.x + area.width ? right : left
  const below = anchor.y + payload.height + 12
  const vertical = below + height <= area.y + area.height ? below : anchor.y - height - 12
  const clamp = (v: number, start: number, length: number) =>
    Math.round(Math.max(start, Math.min(v, start + length)))
  const win = new BrowserWindow({
    x: floating
      ? clamp(fitsSide ? side : anchor.x, area.x, area.width - width)
      : Math.round(area.x + (area.width - width) / 2),
    y: floating
      ? clamp(fitsSide ? anchor.y - 32 : vertical, area.y, area.height - height)
      : Math.round(area.y + (area.height - height) / 2),
    width,
    height,
    minWidth: payload.mode === 'scroll' ? 340 : 420,
    minHeight: payload.mode === 'scroll' ? 300 : payload.text ? 360 : 480,
    alwaysOnTop: payload.mode === 'scroll',
    title: {
      capsule: '悬浮会话',
      translate: '截图翻译',
      ask: 'AI 问答',
      ocr: '提取文字',
      scroll: '滚动截图',
    }[payload.mode],
    backgroundColor: '#0f1115',
    titleBarStyle: 'hiddenInset',
    show: false,
    webPreferences: defaultWebPreferences(),
  })
  const id = win.webContents.id
  assistants.set(id, {
    current: payload,
    win,
    mode: payload.mode,
    scroll: payload.mode === 'scroll' ? payload : undefined,
    pendingInit: payload,
    ready: false,
  })
  if (floating) {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    win.on('blur', () => {
      setTimeout(() => {
        if (
          collapseOnBlur &&
          !win.isDestroyed() &&
          !win.isFocused() &&
          win.isVisible() &&
          !win.isMinimized() &&
          !win.isAlwaysOnTop() &&
          !hasOverlays()
        )
          foldChat(id)
      }, 160)
    })
  } else assistantByMode.set(payload.mode, win)
  win.on('closed', () => {
    assistants.delete(id)
    if (folded.delete(id)) refreshCapsule()
    if (assistantByMode.get(payload.mode) === win) assistantByMode.delete(payload.mode)
  })
  loadRendererPage(win, 'assistant')
  win.once('ready-to-show', () => win.show())
}

export function sendAssistantInit(senderId: number): void {
  const entry = assistants.get(senderId)
  if (!entry) return
  entry.ready = true
  if (entry.pendingInit || entry.mode === 'ask' || entry.mode === 'capsule') {
    entry.win.webContents.send(IPC.AssistantInit, entry.pendingInit ?? entry.current)
    entry.pendingInit = null
  }
}

export function closeAssistant(senderId: number): void {
  const entry = assistants.get(senderId)
  if (entry && !entry.win.isDestroyed()) entry.win.close()
}

export function scrollRegion(id: number) {
  return assistants.get(id)?.scroll
}

export function assistantCapture(senderId: number) {
  return assistants.get(senderId)?.current
}

const folded = new Set<number>()
let capsule: BrowserWindow | undefined
let collapseOnBlur = true

export function setCollapseOnBlur(value: boolean) {
  collapseOnBlur = value
}

export function chatBySource(source: string) {
  return [...assistants.values()].find((e) => e.mode === 'ask' && e.current.historyId === source)
}

export function resumeChat(source: string) {
  const entry = chatBySource(source)
  if (!entry || entry.win.isDestroyed()) return false
  const win = entry.win
  if (folded.delete(win.webContents.id)) {
    setCapsuleExpanded(false)
    refreshCapsule()
  }
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  return true
}

export function togglePin(id: number) {
  const win = assistants.get(id)?.win
  if (!win) return false
  win.setAlwaysOnTop(!win.isAlwaysOnTop(), 'floating')
  return win.isAlwaysOnTop()
}

export function foldedList() {
  return [...folded].reverse().flatMap((id) => {
    const entry = assistants.get(id)?.current
    if (!entry?.historyId) return []
    return [
      {
        id: entry.historyId,
        title: (entry.text || entry.messages?.[0]?.content || '截图问答').trim().slice(0, 70),
      },
    ]
  })
}

export function setCapsuleExpanded(expanded: boolean) {
  if (!capsule || capsule.isDestroyed()) return
  const bounds = capsule.getBounds()
  const area = screen.getDisplayMatching(bounds).workArea
  const width = expanded ? 270 : 110
  const height = expanded ? 54 + Math.min(6, folded.size) * 42 : 40
  capsule.setBounds({
    width,
    height,
    x: Math.max(area.x, Math.min(bounds.x + bounds.width - width, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(bounds.y + bounds.height - height, area.y + area.height - height)),
  })
  capsule.webContents.send(IPC.WorkspaceChanged)
}

export function foldChat(id: number) {
  const entry = assistants.get(id)
  if (!entry || entry.mode !== 'ask' || entry.win.isDestroyed()) return
  entry.win.setAlwaysOnTop(false)
  entry.win.hide()
  folded.add(id)
  refreshCapsule()
}

function refreshCapsule() {
  if (!folded.size) {
    capsule?.destroy()
    capsule = undefined
    return
  }
  if (capsule && !capsule.isDestroyed()) {
    capsule.webContents.send(IPC.WorkspaceChanged)
    return
  }
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  const win = new BrowserWindow({
    width: 110,
    height: 40,
    x: area.x + area.width - 132,
    y: area.y + area.height - 74,
    frame: false,
    resizable: false,
    transparent: true,
    alwaysOnTop: true,
    show: false,
    skipTaskbar: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: defaultWebPreferences(),
  })
  capsule = win
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  const id = win.webContents.id
  const current: AssistantInitPayload = { mode: 'capsule', image: '', width: 0, height: 0 }
  assistants.set(id, { win, mode: 'capsule', current, pendingInit: current, ready: false })
  win.on('blur', () => setCapsuleExpanded(false))
  win.on('closed', () => {
    assistants.delete(id)
    if (capsule === win) capsule = undefined
  })
  win.on('close', (e) => {
    if (folded.size && !quitting) {
      e.preventDefault()
      setCapsuleExpanded(false)
    }
  })
  loadRendererPage(win, 'assistant')
  win.once('ready-to-show', () => win.showInactive())
}

let quitting = false
export function stopCapsule() {
  quitting = true
}
