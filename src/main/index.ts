import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { registerHistory } from './history'
import { app, globalShortcut, ipcMain } from 'electron'
import { IPC } from '../shared/channels'
import type { OverlaySubmitPayload } from '../shared/types'
import { handleOverlaySubmit } from './actions'
import { captureNext, restoreAfterCapture, startCapture } from './capture'
import { DEFAULT_CAPTURE_SHORTCUT, getClientSettings, setClientSettings } from './settings'
import {
  closeAssistant,
  closePin,
  copyPinImage,
  createMainWindow,
  focusOverlay,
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

function onCaptureHotkey(): void {
  void startCapture()
}

// 注册（或切换）截图快捷键；被占用/无效时恢复原快捷键并返回错误
function applyCaptureShortcut(accelerator: string): { ok: boolean; error?: string } {
  const prev = captureShortcut
  if (prev) globalShortcut.unregister(prev)
  let ok = false
  try {
    ok = globalShortcut.register(accelerator, onCaptureHotkey)
  } catch {
    ok = false
  }
  if (ok) {
    captureShortcut = accelerator
    return { ok: true }
  }
  if (prev) {
    try {
      globalShortcut.register(prev, onCaptureHotkey)
    } catch {
      // 旧快捷键恢复失败时保持现状
    }
    captureShortcut = prev
  }
  return { ok: false, error: '该快捷键可能已被系统或其他应用占用，换一个组合试试' }
}

function registerIpc(): void {
  ipcMain.handle(IPC.Session, async (e) => {
    if (!e.senderFrame || e.senderFrame !== e.sender.mainFrame) throw new Error('无效的请求来源')
    return readFile(resolve('server/data/.session-3789'), 'utf8')
  })
  registerHistory(handleOverlaySubmit)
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

  ipcMain.handle(IPC.GetShortcut, () => captureShortcut || DEFAULT_CAPTURE_SHORTCUT)
  ipcMain.handle(IPC.SetShortcut, (_e, accelerator: unknown) => {
    if (typeof accelerator !== 'string' || !accelerator.trim()) {
      return { ok: false, error: '无效的快捷键' }
    }
    const res = applyCaptureShortcut(accelerator.trim())
    if (res.ok) setClientSettings({ captureShortcut: accelerator.trim() })
    return res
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
    createMainWindow()

    // 注册截图快捷键（默认 ⌥⌘A，避开 ⌘⇧A 与飞书/微信的截图快捷键冲突）；
    // 保存的快捷键注册失败时回退到默认值
    const saved = getClientSettings().captureShortcut
    let res = applyCaptureShortcut(saved)
    if (!res.ok && saved !== DEFAULT_CAPTURE_SHORTCUT) {
      res = applyCaptureShortcut(DEFAULT_CAPTURE_SHORTCUT)
    }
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
    globalShortcut.unregisterAll()
  })
}
