import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC } from '../shared/channels'
import type {
  AssistantInitPayload,
  ChatTurn,
  RecentItem,
  CaptureAction,
  OverlayInitPayload,
  OverlaySubmitPayload,
  PinInitPayload,
} from '../shared/types'

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, payload: T): void => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const api = {
  session: (): Promise<string> => ipcRenderer.invoke(IPC.Session),
  startCapture: (): void => ipcRenderer.send(IPC.CaptureStart),
  getCaptureShortcut: (): Promise<string> => ipcRenderer.invoke(IPC.GetShortcut),
  recordCaptureShortcut: (active: boolean): void => ipcRenderer.send(IPC.RecordShortcut, active),
  setCaptureShortcut: (accelerator: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.SetShortcut, accelerator),

  onOverlayInit: (cb: (p: OverlayInitPayload) => void): (() => void) => subscribe(IPC.OverlayInit, cb),
  overlayReady: (): void => ipcRenderer.send(IPC.OverlayReady),
  overlayFocus: (): void => ipcRenderer.send(IPC.OverlayFocus),
  overlaySubmit: (p: OverlaySubmitPayload): void => ipcRenderer.send(IPC.OverlaySubmit, p),
  overlayCancel: (): void => ipcRenderer.send(IPC.OverlayCancel),

  onPinInit: (cb: (p: PinInitPayload) => void): (() => void) => subscribe(IPC.PinInit, cb),
  pinReady: (): void => ipcRenderer.send(IPC.PinReady),
  pinCopy: (image: string): void => ipcRenderer.send(IPC.PinCopy, image),
  pinClose: (): void => ipcRenderer.send(IPC.PinClose),

  history: (): Promise<RecentItem[]> => ipcRenderer.invoke(IPC.History),
  clearHistory: (): Promise<void> => ipcRenderer.invoke(IPC.HistoryClear),
  openHistory: (id: string, action: CaptureAction): void =>
    ipcRenderer.send(IPC.HistoryOpen, id, action),
  updateHistory: (id: string, turns: ChatTurn[]): void => ipcRenderer.send(IPC.HistoryUpdate, id, turns),
  assistantAction: (payload: OverlaySubmitPayload): void =>
    ipcRenderer.send(IPC.AssistantAction, payload),
  scrollCapture: (): Promise<string> => ipcRenderer.invoke(IPC.ScrollCapture),
  onAssistantInit: (cb: (p: AssistantInitPayload) => void): (() => void) =>
    subscribe(IPC.AssistantInit, cb),
  assistantReady: (): void => ipcRenderer.send(IPC.AssistantReady),
  assistantClose: (): void => ipcRenderer.send(IPC.AssistantClose),
}

contextBridge.exposeInMainWorld('api', api)

export type PreloadApi = typeof api
