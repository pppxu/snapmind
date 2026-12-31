import { entryDocument, exportDocument } from './documents'
import { app, ipcMain } from 'electron'
import { join } from 'node:path'
import { localOCR } from '../../server/localEngine'
import { IPC } from '../shared/channels'
import type {
  AssistantInitPayload,
  LibraryEdit,
  LibraryQuery,
  LibraryDraft,
  LibraryScope,
  LibraryPart,
} from '../shared/types'
import { LibraryStore } from './libraryStore'
import { preview } from './librarySearch'
import { assistantCapture, getMainWindow } from './windows'
import { copyPngToClipboard } from './clipboard'
import { getHistoryEntry, thumbnail } from './history'

let store: LibraryStore | undefined
function library() {
  return (store ??= new LibraryStore(
    join(app.getPath('userData'), 'Library'),
    localOCR,
    (updatedId) => {
      getMainWindow()?.webContents.send(IPC.LibraryChanged, updatedId)
    }
  ))
}

export function libraryId(source: string) {
  return store?.find(source)
}

export async function collect(source: string): Promise<string> {
  const entry = getHistoryEntry(source)
  if (!entry) throw new Error('截图已过期')
  const url = entry.capture.pngDataUrl
  const png = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
  return library().add(source, png, entry.item.thumb)
}

export async function collectContext(context: AssistantInitPayload) {
  const source = context.historyId
  if (!source) throw new Error('缺少来源')
  const store = library()
  if (context.text)
    return store.create({ text: context.text, title: '', url: '', tags: [] }, source)
  return (
    store.find(source) ??
    store.add(
      source,
      Buffer.from(context.image.slice(context.image.indexOf(',') + 1), 'base64'),
      getHistoryEntry(source)?.item.thumb ?? thumbnail(context.image).thumb
    )
  )
}

export function registerLibrary() {
  try {
    library()
  } catch (error) {
    console.error('[library] 初始化失败', error)
  }

  function handle<T extends unknown[]>(channel: string, fn: (...args: T) => unknown) {
    ipcMain.handle(channel, (e, ...args) => {
      if (e.sender !== getMainWindow()?.webContents || e.senderFrame !== e.sender.mainFrame)
        throw new Error('仅主窗口可访问收藏')
      return fn(...(args as T))
    })
  }
  ipcMain.handle(IPC.LibraryAttach, async (e, source: string, part: LibraryPart) => {
    const capture = assistantCapture(e.sender.id)
    if (
      !capture ||
      !source ||
      capture.historyId !== source ||
      capture.mode !== part.kind ||
      e.senderFrame !== e.sender.mainFrame
    )
      throw new Error('截图已切换')
    const id = await collectContext(capture)
    library().attach(id, part)
    return id
  })
  handle(IPC.LibraryCreate, (draft: LibraryDraft) => library().create(draft))
  handle(IPC.LibraryPreview, (scope: LibraryScope, question: string) =>
    preview(library().scoped(scope), question)
  )
  handle(IPC.LibraryRelated, (id: string) => library().related(id))
  handle(IPC.LibraryAdd, collect)
  handle(IPC.LibraryList, (q: LibraryQuery) =>
    q.semantic && q.query.trim() ? library().semanticList(q) : library().list(q)
  )
  handle(IPC.LibraryGet, (id: string) => library().get(id))
  handle(
    IPC.LibraryImage,
    async (id: string) => 'data:image/png;base64,' + (await library().png(id)).toString('base64')
  )
  handle(IPC.LibraryCopy, async (id: string) => copyPngToClipboard(await library().png(id)))
  handle(IPC.LibraryEdit, (id: string, edit: LibraryEdit) => library().edit(id, edit))
  handle(IPC.LibraryRemove, (id: string) => library().remove(id))
  handle(IPC.LibraryRetry, (id: string) => library().retry(id))
  handle(IPC.LibraryExport, (id: string) =>
    exportDocument(
      getMainWindow()!,
      async () => {
        const entry = library().get(id)
        return entryDocument(entry, entry.kind === 'image' ? await library().png(id) : undefined)
      },
      (dir) => library().exportTo(id, dir)
    )
  )
}
