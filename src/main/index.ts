import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { registerWorkspace } from './workspace'
import { registerHistory } from './history'
import { libraryId, registerLibrary } from './library'
import { app, globalShortcut, ipcMain, Menu, nativeImage, Tray } from 'electron'
import type { NativeImage } from 'electron'
import { isAppIcon, type AppIcon } from '../shared/appIcon'
import { IPC } from '../shared/channels'
import type { OverlaySubmitPayload } from '../shared/types'
import { handleOverlaySubmit } from './actions'
import { captureNext, restoreAfterCapture, startCapture } from './capture'
import { getClientSettings, setClientSettings } from './settings'
import { DEFAULT_CAPTURE_SHORTCUT } from '../shared/shortcut'
import {
  closeAssistant,
  closePin,
  copyPinImage,
  createMainWindow,
  focusOverlay,
  getMainWindow,
  hasOverlays,
  hasOverlay,
  scrollRegion,
  sendAssistantInit,
  sendOverlayInit,
  sendPinInit,
} from './windows'

// 统一 userData 目录（dev 模式默认落在 Electron 目录），settings.json 存于此
app.setPath('userData', join(app.getPath('appData'), 'SnapMind'))

let captureShortcut = ''
let shortcutRecorder: Electron.WebContents | undefined

function onCaptureHotkey(): void {
  const main = getMainWindow()
  if (main?.isFocused() && main.webContents === shortcutRecorder) return
  void startCapture()
}

function applyCaptureShortcut(
  accelerator: string,
  persist = false
): { ok: boolean; error?: string } {
  const prev = captureShortcut
  const changed = accelerator !== prev
  if (changed) {
    try {
      if (!globalShortcut.register(accelerator, onCaptureHotkey)) {
        return { ok: false, error: '这个组合键已被占用，请试试其他组合' }
      }
    } catch {
      return { ok: false, error: '系统无法注册这个组合键，请试试其他组合' }
    }
  }
  if (persist) {
    try {
      setClientSettings({ captureShortcut: accelerator })
    } catch (error) {
      if (changed) globalShortcut.unregister(accelerator)
      console.error('[settings] 保存截图快捷键失败:', error)
      return { ok: false, error: '无法保存快捷键，请检查应用配置目录的写入权限' }
    }
  }
  if (changed && prev) globalShortcut.unregister(prev)
  captureShortcut = accelerator
  return { ok: true }
}

// ---------- 菜单栏图标 ----------

let tray: Tray | undefined

function appIconImage(id: AppIcon): NativeImage {
  return nativeImage.createFromPath(join(__dirname, '../../resources/icons', id + '.png'))
}

function trayIcon(id: AppIcon): NativeImage {
  const source = appIconImage(id)
  if (source.isEmpty()) return source
  // 图标四周留有 Dock 用的透明边，菜单栏里裁掉后只留圆角方块主体
  const { width } = source.getSize()
  const inset = Math.round((width * 21) / 256)
  const content = source.crop({
    x: inset,
    y: inset,
    width: width - inset * 2,
    height: width - inset * 2,
  })
  const image = nativeImage.createEmpty()
  for (const scale of [1, 2]) {
    image.addRepresentation({
      scaleFactor: scale,
      buffer: content
        .resize({ width: 18 * scale, height: 18 * scale, quality: 'best' })
        .toPNG(),
    })
  }
  return image
}

function applyAppIcon(id: AppIcon): void {
  const image = appIconImage(id)
  if (!image.isEmpty()) app.dock?.setIcon(image)
  tray?.setImage(trayIcon(id))
}

function createTray(id: AppIcon): void {
  if (tray) return
  tray = new Tray(trayIcon(id))
  tray.setToolTip('SnapMind')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '打开主窗口', click: () => createMainWindow() },
      { label: '开始截图', click: () => void startCapture() },
      { type: 'separator' },
      { label: '退出 SnapMind', click: () => app.quit() },
    ])
  )
}

function registerIpc(): void {
  app.on('web-contents-created', (_event, contents) => {
    const stopRecording = () => {
      if (shortcutRecorder === contents) {
        shortcutRecorder = undefined
        if (!contents.isDestroyed()) contents.setIgnoreMenuShortcuts(false)
      }
    }
    contents.on('did-start-loading', stopRecording)
    contents.once('destroyed', stopRecording)
  })

  ipcMain.handle(IPC.Session, async (e) => {
    if (!e.senderFrame || e.senderFrame !== e.sender.mainFrame) throw new Error('无效的请求来源')
    return readFile(resolve('server/data/.session-3789'), 'utf8')
  })
  registerLibrary()
  ipcMain.handle(IPC.ScrollCapture, (e) => {
    const p = scrollRegion(e.sender.id)
    return p ? captureNext(p) : ''
  })
  ipcMain.on(IPC.AssistantAction, (_e, payload: OverlaySubmitPayload) => {
    if (!hasOverlays()) void handleOverlaySubmit(payload)
  })
  ipcMain.on(IPC.CaptureStart, () => {
    console.log('[ipc] capture:start')
    void startCapture()
  })

  ipcMain.on(IPC.SetDockIcon, (e, id: unknown) => {
    if (
      !app.dock ||
      !isAppIcon(id) ||
      e.sender !== getMainWindow()?.webContents ||
      e.senderFrame !== e.sender.mainFrame
    )
      return
    try {
      setClientSettings({ appIcon: id })
    } catch (error) {
      console.error('[settings] 保存应用图标失败:', error)
    }
    applyAppIcon(id)
  })
  ipcMain.handle(IPC.GetShortcut, () => captureShortcut)
  ipcMain.on(IPC.RecordShortcut, (e, active: boolean) => {
    if (e.sender !== getMainWindow()?.webContents || e.senderFrame !== e.sender.mainFrame) return
    shortcutRecorder = active ? e.sender : undefined
    e.sender.setIgnoreMenuShortcuts(active)
  })
  ipcMain.handle(IPC.SetShortcut, (e, accelerator: unknown) => {
    if (e.sender !== getMainWindow()?.webContents || e.senderFrame !== e.sender.mainFrame) {
      return { ok: false, error: '请在设置窗口修改快捷键' }
    }
    if (typeof accelerator !== 'string' || !accelerator.trim()) {
      return { ok: false, error: '无效的快捷键' }
    }
    // Accelerator modifier order does not change the combination.
    const parts = accelerator.trim().split('+')
    const previous = captureShortcut.split('+')
    const same =
      parts.length === previous.length &&
      parts.at(-1) === previous.at(-1) &&
      parts.slice(0, -1).sort().join('+') === previous.slice(0, -1).sort().join('+')
    return applyCaptureShortcut(same ? captureShortcut : accelerator.trim(), true)
  })

  ipcMain.on(IPC.OverlayReady, (e) => {
    console.log('[ipc] overlay:ready')
    sendOverlayInit(e.sender.id)
  })
  ipcMain.on(IPC.OverlayFocus, (e) => focusOverlay(e.sender.id))
  ipcMain.on(IPC.OverlaySubmit, (e, payload: OverlaySubmitPayload) => {
    console.log(`[ipc] overlay:submit action=${payload.action}`)
    if (hasOverlay(e.sender.id)) void handleOverlaySubmit(payload)
  })
  ipcMain.on(IPC.OverlayCancel, (e) => {
    console.log('[ipc] overlay:cancel')
    if (hasOverlay(e.sender.id)) restoreAfterCapture()
  })

  ipcMain.on(IPC.PinReady, (e) => sendPinInit(e.sender.id))
  ipcMain.on(IPC.PinCopy, (e) => copyPinImage(e.sender.id))
  ipcMain.on(IPC.PinClose, (e) => closePin(e.sender.id))

  ipcMain.on(IPC.AssistantReady, (e) => sendAssistantInit(e.sender.id))
  ipcMain.on(IPC.AssistantClose, (e) => closeAssistant(e.sender.id))
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    createMainWindow()
  })

  void app.whenReady().then(() => {
    registerIpc()
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: 'SnapMind',
          submenu: [
            { role: 'about' },
            { type: 'separator' },
            {
              label: '设置…',
              accelerator: 'CommandOrControl+,',
              click: () => {
                createMainWindow()
              },
            },
            { type: 'separator' },
            { role: 'services' },
            { type: 'separator' },
            { role: 'hide' },
            { role: 'hideOthers' },
            { role: 'unhide' },
            { type: 'separator' },
            { role: 'quit' },
          ],
        },
        { role: 'editMenu' },
        { role: 'viewMenu' },
        { role: 'windowMenu' },
      ])
    )
    createMainWindow()
    const settings = getClientSettings()
    createTray(settings.appIcon)
    applyAppIcon(settings.appIcon)

    // 注册截图快捷键（默认 ⌥⌘A，避开 ⌘⇧A 与飞书/微信的截图快捷键冲突）；
    // 保存的快捷键注册失败时回退到默认值
    const saved = settings.captureShortcut
    let res = applyCaptureShortcut(saved)
    if (!res.ok && saved !== DEFAULT_CAPTURE_SHORTCUT) {
      res = applyCaptureShortcut(DEFAULT_CAPTURE_SHORTCUT)
    }
    const resumeSaved = registerWorkspace(
      () => !!shortcutRecorder && !!getMainWindow()?.isFocused()
    )
    registerHistory(handleOverlaySubmit, libraryId, resumeSaved)
    if (!res.ok) {
      console.warn(`[shortcut] 截图快捷键注册失败（${saved}）：${res.error}`)
    }
  })

  app.on('activate', () => {
    createMainWindow()
  })

  // macOS 惯例：关闭所有窗口后应用保持常驻（快捷键仍可触发截图）
  app.on('window-all-closed', () => {
    // 不退出
  })

  app.on('will-quit', () => {
    tray?.destroy()
    tray = undefined
    globalShortcut.unregisterAll()
  })
}
