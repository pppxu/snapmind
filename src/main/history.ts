import { ipcMain, nativeImage } from 'electron'
import { randomUUID } from 'node:crypto'
import type { CaptureAction, ChatTurn, OverlaySubmitPayload, RecentItem } from '../shared/types'
import { IPC } from '../shared/channels'
import { assistantCapture, getMainWindow } from './windows'

interface Entry {
  item: RecentItem
  capture: OverlaySubmitPayload
  messages?: ChatTurn[]
}
const entries: Entry[] = []

export function thumbnail(url: string) {
  const image = nativeImage.createFromDataURL(url)
  const { width, height } = image.getSize()
  const scale = Math.min(1, 220 / width, 160 / height)
  const thumb = image
    .resize({
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
    })
    .toDataURL()
  return { width, height, thumb }
}

export function remember(capture: OverlaySubmitPayload): string {
  const { width, height, thumb } = thumbnail(capture.pngDataUrl)
  const item = {
    id: randomUUID(),
    time: Date.now(),
    width,
    height,
    thumb,
    action: capture.action,
    turns: 0,
  }
  entries.unshift({ item, capture })
  let bytes = 0
  const limit = entries.findIndex(({ capture }, i) => {
    bytes += capture.pngDataUrl.length
    return i >= 20 || (i > 0 && bytes > 64 * 1024 * 1024)
  })
  if (limit >= 0) entries.splice(limit)
  return item.id
}

export function getHistoryEntry(id: string) {
  return entries.find((v) => v.item.id === id)
}

export function registerHistory(
  open: (p: OverlaySubmitPayload, id: string, messages?: ChatTurn[]) => void,
  libraryId: (source: string) => string | undefined,
  resumeSaved: (source: string) => boolean
): void {
  ipcMain.handle(IPC.History, (e) =>
    e.sender === getMainWindow()?.webContents
      ? entries.map(({ item }) => ({ ...item, libraryId: libraryId(item.id) }))
      : []
  )
  ipcMain.handle(IPC.HistoryClear, (e) => {
    if (e.sender === getMainWindow()?.webContents) entries.length = 0
  })
  ipcMain.on(IPC.HistoryOpen, (e, id: string, action: CaptureAction) => {
    const entry = getHistoryEntry(id)
    if (!entry || e.sender !== getMainWindow()?.webContents) return
    if (action === 'ask' && resumeSaved(id)) return
    open({ ...entry.capture, action }, id, entry.messages)
  })
  ipcMain.on(IPC.HistoryUpdate, (_e, id: string, messages: ChatTurn[]) => {
    if (assistantCapture(_e.sender.id)?.historyId !== id) return
    const entry = getHistoryEntry(id)
    if (entry) {
      entry.messages = messages.slice(-40)
      entry.item.turns = entry.messages.length / 2
    }
  })
}
