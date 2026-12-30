import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import type { Rect, AssistantInitPayload } from '../shared/types'
import {
  BrowserWindow,
  desktopCapturer,
  dialog,
  globalShortcut,
  screen,
  shell,
  systemPreferences,
} from 'electron'
import type { NativeImage } from 'electron'
import type { OverlayInitPayload } from '../shared/types'
import { getClientSettings } from './settings'
import { prettyShortcut } from '../shared/shortcut'
import { closeOverlays, createOverlayWindows, hasOverlays } from './windows'

let capturing = false
let scrolling = false
let hiddenWindows: BrowserWindow[] = []

export function isCapturing(): boolean {
  return capturing
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function startCapture(): Promise<void> {
  if (capturing || scrolling) return

  const status = systemPreferences.getMediaAccessStatus('screen')
  console.log(`[capture] start: screen access = ${status}`)
  if (status !== 'granted') {
    await explainScreenPermission(status)
    return
  }

  capturing = true
  try {
    // 隐藏自身窗口，避免出现在截图里
    hiddenWindows = BrowserWindow.getAllWindows().filter((w) => w.isVisible())
    for (const w of hiddenWindows) w.hide()
    await delay(250)

    const windows = await listWindows()
    const displays = screen.getAllDisplays()
    const payloads: OverlayInitPayload[] = []
    for (const display of displays) {
      const thumbnailSize = {
        width: Math.round(display.size.width * display.scaleFactor),
        height: Math.round(display.size.height * display.scaleFactor),
      }
      // 每块屏单独请求物理像素尺寸的缩略图，保证比例与清晰度
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize })
      const source =
        sources.find((s) => s.display_id === String(display.id)) ??
        sources.find((s) => s.display_id === '') ??
        sources[0]
      if (!source || source.thumbnail.isEmpty()) {
        console.log(`[capture] display=${display.id} 没有可用的屏幕截图源`)
        continue
      }
      const size = source.thumbnail.getSize()
      const bright = countBrightSamples(source.thumbnail)
      console.log(
        `[capture] display=${display.id} thumb=${size.width}x${size.height} brightSamples=${bright}/4000`
      )
      // 权限未生效时 macOS 返回全黑缩略图：拦截掉，避免浮层显示成黑屏
      if (bright < 2) continue
      payloads.push({
        windows: windows
          .map((rect) => {
            const left = rect.x - display.bounds.x,
              top = rect.y - display.bounds.y
            const x = Math.max(0, left),
              y = Math.max(0, top)
            return {
              x,
              y,
              w: Math.min(display.size.width, left + rect.w) - x,
              h: Math.min(display.size.height, top + rect.h) - y,
            }
          })
          .filter((r) => r.w > 20 && r.h > 20),
        displayId: display.id,
        imageDataUrl: source.thumbnail.toDataURL(),
        pixelWidth: size.width,
        pixelHeight: size.height,
        cssWidth: display.bounds.width,
        cssHeight: display.bounds.height,
        offsetX: display.bounds.x,
        offsetY: display.bounds.y,
      })
    }

    console.log(`[capture] payloads=${payloads.length}`)
    if (payloads.length === 0) {
      restoreAfterCapture()
      showCaptureFailedDialog()
      return
    }

    // 截图期间注册全局 Esc 兜底：浮层万一失焦或渲染异常，也能退出
    globalShortcut.register('Escape', () => restoreAfterCapture())
    const overlayWins = createOverlayWindows(payloads)
    for (const win of overlayWins) {
      win.webContents.on('render-process-gone', () => restoreAfterCapture())
      win.on('closed', () => {
        // 浮层被异常关闭且已无任何浮层时，结束本次截图
        if (!hasOverlays()) restoreAfterCapture()
      })
    }
  } catch (err) {
    console.error('[capture] startCapture failed:', err)
    restoreAfterCapture()
  }
}

// 采样统计缩略图的亮点数（最多 4000 个采样点）；亮点 < 2 视为全黑
// （macOS 未授权/授权未生效时返回全黑图）
function countBrightSamples(image: NativeImage): number {
  const { width, height } = image.getSize()
  if (width === 0 || height === 0) return 0
  const bitmap = image.toBitmap()
  const pixels = width * height
  const stride = Math.max(1, Math.floor(pixels / 4000))
  let bright = 0
  for (let p = 0; p < pixels; p += stride) {
    const i = p * 4
    const b = bitmap[i] ?? 0
    const g = bitmap[i + 1] ?? 0
    const r = bitmap[i + 2] ?? 0
    if (r > 10 || g > 10 || b > 10) bright++
  }
  return bright
}

async function explainScreenPermission(status: string): Promise<void> {
  if (status === 'not-determined') {
    // 首次使用：调一次屏幕捕获以触发系统授权弹窗
    try {
      await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } })
    } catch {
      // 忽略：以系统权限状态和引导为准
    }
  }
  const detail =
    status === 'not-determined'
      ? `系统应已弹出（或即将弹出）“屏幕录制”授权提示：点“允许”后重新按 ${prettyShortcut(getClientSettings().captureShortcut)} 截图。若没有弹窗或仍失败：打开 系统设置 → 隐私与安全性 → 屏幕录制，勾选 Electron，必要时重启应用。`
      : '请打开 系统设置 → 隐私与安全性 → 屏幕录制，勾选 Electron（开发模式），然后重新截图；必要时重启应用。'
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    title: '需要屏幕录制权限',
    message: 'SnapMind 需要“屏幕录制”权限才能截图',
    detail,
    buttons: ['打开系统设置', '知道了'],
    defaultId: 0,
    cancelId: 1,
  })
  if (response === 0) {
    void shell.openExternal(
      'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
    )
  }
}

function showCaptureFailedDialog(): void {
  void dialog.showMessageBox({
    type: 'warning',
    title: '截图失败',
    message: '没有获取到屏幕画面',
    detail:
      '可能是“屏幕录制”权限未生效：请到 系统设置 → 隐私与安全性 → 屏幕录制 确认已勾选 Electron，然后重启应用再试。',
    buttons: ['好'],
  })
}

// 结束一次截图流程：关闭覆盖窗并恢复被隐藏的窗口（幂等）
export function restoreAfterCapture(): void {
  capturing = false
  globalShortcut.unregister('Escape')
  closeOverlays()
  const toShow = hiddenWindows
  hiddenWindows = []
  for (const w of toShow) {
    if (!w.isDestroyed()) w.showInactive()
  }
}

async function listWindows(): Promise<Rect[]> {
  const dir = resolve('server/local-engine')
  const src = resolve(dir, 'windows.swift'),
    bin = resolve(dir, 'bin/windows')
  const run = promisify(execFile)
  try {
    if (!existsSync(bin) || statSync(bin).mtimeMs < statSync(src).mtimeMs) {
      mkdirSync(resolve(dir, 'bin'), { recursive: true })
      void run('xcrun', ['swiftc', src, '-o', bin]).catch(() => {})
      return []
    }
    const { stdout } = await run(bin, [], { timeout: 1000 })
    return JSON.parse(stdout)
  } catch {
    return []
  }
}

// Only the region chosen in the original overlay can be requested again.
export async function captureNext(p: AssistantInitPayload): Promise<string> {
  if (capturing || scrolling || p.x === undefined || p.y === undefined) return ''
  scrolling = true
  const visible = BrowserWindow.getAllWindows().filter((w) => w.isVisible())
  try {
    for (const w of visible) w.hide()
    await delay(220)
    const display = screen.getDisplayNearestPoint({ x: p.x, y: p.y })
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: {
        width: Math.round(display.size.width * display.scaleFactor),
        height: Math.round(display.size.height * display.scaleFactor),
      },
    })
    const image = (
      sources.find((s) => s.display_id === String(display.id)) ??
      (sources.length === 1 ? sources[0] : undefined)
    )?.thumbnail
    if (!image || image.isEmpty()) return ''
    const sx = image.getSize().width / display.size.width,
      sy = image.getSize().height / display.size.height
    return image
      .crop({
        x: Math.round((p.x - display.bounds.x) * sx),
        y: Math.round((p.y - display.bounds.y) * sy),
        width: Math.round(p.width * sx),
        height: Math.round(p.height * sy),
      })
      .toDataURL()
  } finally {
    scrolling = false
    for (const w of visible) if (!w.isDestroyed()) w.showInactive()
  }
}
