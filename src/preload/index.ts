import type { AppIcon } from '../shared/appIcon'
import type {
  WorkspaceStatus,
  WorkspaceSettings,
  RecordSummary,
  RecordKind,
  RecordAction,
  FloatAction,
  FoldedChat,
} from '../shared/workspace'
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC } from '../shared/channels'
import type {
  AssistantInitPayload,
  ChatTurn,
  RecentItem,
  LibraryQuery,
  LibraryEntry,
  LibraryEdit,
  LibraryPage,
  LibraryDraft,
  LibraryPart,
  LibraryScope,
  LibraryFragment,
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
  workspaceStatus: (): Promise<WorkspaceStatus> => ipcRenderer.invoke(IPC.WorkspaceStatus),
  workspaceSave: (settings: WorkspaceSettings): Promise<WorkspaceStatus> =>
    ipcRenderer.invoke(IPC.WorkspaceSave, settings),
  onWorkspaceChanged: (cb: () => void) => subscribe(IPC.WorkspaceChanged, cb),
  records: (kind: RecordKind, query: string, limit: number): Promise<RecordSummary[]> =>
    ipcRenderer.invoke(IPC.WorkspaceRecords, kind, query, limit),
  recordAction: (kind: RecordKind, id: string, action: RecordAction): Promise<string> =>
    ipcRenderer.invoke(IPC.WorkspaceAction, kind, id, action),
  textChat: (text: string): Promise<void> => ipcRenderer.invoke(IPC.TextChat, text),
  floatAction: (action: FloatAction, id?: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC.FloatAction, action, id),
  foldedChats: (): Promise<FoldedChat[]> => ipcRenderer.invoke(IPC.FoldedChats),
  session: (): Promise<string> => ipcRenderer.invoke(IPC.Session),
  startCapture: (): void => ipcRenderer.send(IPC.CaptureStart),
  setDockIcon: (id: AppIcon): void => ipcRenderer.send(IPC.SetDockIcon, id),
  getCaptureShortcut: (): Promise<string> => ipcRenderer.invoke(IPC.GetShortcut),
  recordCaptureShortcut: (active: boolean): void => ipcRenderer.send(IPC.RecordShortcut, active),
  setCaptureShortcut: (accelerator: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.SetShortcut, accelerator),

  onOverlayInit: (cb: (p: OverlayInitPayload) => void): (() => void) =>
    subscribe(IPC.OverlayInit, cb),
  overlayReady: (): void => ipcRenderer.send(IPC.OverlayReady),
  overlayFocus: (): void => ipcRenderer.send(IPC.OverlayFocus),
  overlaySubmit: (p: OverlaySubmitPayload): void => ipcRenderer.send(IPC.OverlaySubmit, p),
  overlayCancel: (): void => ipcRenderer.send(IPC.OverlayCancel),

  onPinInit: (cb: (p: PinInitPayload) => void): (() => void) => subscribe(IPC.PinInit, cb),
  pinReady: (): void => ipcRenderer.send(IPC.PinReady),
  pinCopy: (image: string): void => ipcRenderer.send(IPC.PinCopy, image),
  pinClose: (): void => ipcRenderer.send(IPC.PinClose),

  libraryCreate: (draft: LibraryDraft): Promise<string> =>
    ipcRenderer.invoke(IPC.LibraryCreate, draft),
  libraryAttach: (source: string, part: LibraryPart): Promise<string> =>
    ipcRenderer.invoke(IPC.LibraryAttach, source, part),
  libraryPreview: (
    scope: LibraryScope,
    question: string
  ): Promise<{ items: LibraryFragment[]; semantic: boolean; total: number }> =>
    ipcRenderer.invoke(IPC.LibraryPreview, scope, question),
  libraryRelated: (id: string): Promise<{ id: string; title: string }[]> =>
    ipcRenderer.invoke(IPC.LibraryRelated, id),
  collect: (source: string): Promise<string> => ipcRenderer.invoke(IPC.LibraryAdd, source),
  libraryList: (query: LibraryQuery): Promise<LibraryPage> =>
    ipcRenderer.invoke(IPC.LibraryList, query),
  libraryGet: (id: string): Promise<LibraryEntry> => ipcRenderer.invoke(IPC.LibraryGet, id),
  libraryImage: (id: string): Promise<string> => ipcRenderer.invoke(IPC.LibraryImage, id),
  libraryCopy: (id: string): Promise<void> => ipcRenderer.invoke(IPC.LibraryCopy, id),
  libraryEdit: (id: string, edit: LibraryEdit): Promise<void> =>
    ipcRenderer.invoke(IPC.LibraryEdit, id, edit),
  libraryRemove: (id: string): Promise<void> => ipcRenderer.invoke(IPC.LibraryRemove, id),
  libraryRetry: (id: string): Promise<void> => ipcRenderer.invoke(IPC.LibraryRetry, id),
  libraryExport: (id: string): Promise<boolean> => ipcRenderer.invoke(IPC.LibraryExport, id),
  onLibraryChanged: (cb: (updatedId?: string) => void): (() => void) =>
    subscribe(IPC.LibraryChanged, cb),

  history: (): Promise<RecentItem[]> => ipcRenderer.invoke(IPC.History),
  clearHistory: (): Promise<void> => ipcRenderer.invoke(IPC.HistoryClear),
  openHistory: (id: string, action: CaptureAction): void =>
    ipcRenderer.send(IPC.HistoryOpen, id, action),
  updateHistory: (id: string, turns: ChatTurn[]): void =>
    ipcRenderer.send(IPC.HistoryUpdate, id, turns),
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
