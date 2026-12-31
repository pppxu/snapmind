import { app, clipboard, dialog, globalShortcut, ipcMain, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { createInterface } from 'node:readline'
import { IPC } from '../shared/channels'
import {
  validateSettings,
  type WorkspaceSettings,
  type RecordKind,
  type RecordAction,
  type FloatAction,
} from '../shared/workspace'
import type { AssistantInitPayload, ChatTurn } from '../shared/types'
import { WorkspaceStore } from './workspaceStore'
import {
  assistantCapture,
  chatBySource,
  createAssistantWindow,
  foldChat,
  foldedList,
  getMainWindow,
  hasOverlays,
  resumeChat,
  setCapsuleExpanded,
  setCollapseOnBlur,
  stopCapsule,
  togglePin,
} from './windows'
import { collectContext } from './library'
import { thumbnail } from './history'
import { copyPngToClipboard } from './clipboard'
import { chatDocument, exportDocument } from './documents'

const exec = promisify(execFile)
let compiling: Promise<unknown> | undefined
async function nativeContext() {
  const dir = resolve('server/local-engine')
  const src = join(dir, 'context.swift'),
    binary = join(dir, 'bin/context')
  if (!existsSync(binary) || statSync(src).mtimeMs > statSync(binary).mtimeMs) {
    mkdirSync(join(dir, 'bin'), { recursive: true })
    compiling ??= exec('xcrun', ['swiftc', src, '-o', binary], { timeout: 90000 }).finally(() => {
      compiling = undefined
    })
    await compiling
  }
  return binary
}

function openText(text: string, origin: string, bounds?: Record<string, string>) {
  if (!text.trim() || text.length > 100000) throw new Error('请填写 1 到 100000 字符的文字')
  const rect =
    bounds?.x && bounds.y
      ? {
          x: Math.round(Number(bounds.x)),
          y: Math.round(Number(bounds.y)),
          width: Math.round(Number(bounds.width)),
          height: Math.round(Number(bounds.height)),
        }
      : { width: 0, height: 0 }
  createAssistantWindow({ mode: 'ask', text, origin, historyId: randomUUID(), image: '', ...rect })
}

export function registerWorkspace(recording: () => boolean) {
  const store = new WorkspaceStore(join(app.getPath('userData'), 'workspace.sqlite'))
  let shortcut = ''
  let selecting = false
  let watcher: ChildProcess | undefined
  let generation = 0
  let watching = false
  let error = ''
  const status = () => ({ settings: store.settings, selectionActive: !!shortcut, watching, error })
  const changed = () => getMainWindow()?.webContents.send(IPC.WorkspaceChanged)
  const main = (e: Electron.IpcMainInvokeEvent) => {
    if (e.sender !== getMainWindow()?.webContents || e.senderFrame !== e.sender.mainFrame)
      throw new Error('请在主窗口操作')
  }
  async function select() {
    if (selecting || recording() || hasOverlays()) return
    selecting = true
    try {
      const binary = await nativeContext()
      const { stdout } = await exec(binary, ['selection', JSON.stringify(store.settings.blocked)], {
        timeout: 4500,
        maxBuffer: 1024 * 1024,
      })
      const result = JSON.parse(stdout)
      if (result.text) return openText(result.text, result.origin, result)
      if (result.error === 'permission') {
        const choice = await dialog.showMessageBox({
          message: '划词需要 macOS 辅助功能权限',
          detail:
            '在“隐私与安全性 → 辅助功能”中允许 SnapMind（开发模式为 Electron），再回到原应用重新选中文字。也可以在「会话」里粘贴文字。',
          buttons: ['打开系统设置', '取消'],
          cancelId: 1,
        })
        if (choice.response === 0)
          await shell.openExternal(
            'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
          )
      } else {
        await dialog.showMessageBox({
          message:
            result.error === 'blocked'
              ? '已跳过受保护的应用或输入框'
              : result.error === 'long'
                ? '请将选区缩短至 10 万字符以内'
                : '未能读取选区，请选中文字再试，或在「会话」里粘贴文字。',
        })
      }
    } catch {
      void dialog.showMessageBox({
        message: '划词读取失败，请检查辅助功能权限和 Xcode 命令行工具。',
      })
    } finally {
      selecting = false
    }
  }
  function tryShortcut(key: string) {
    try {
      return globalShortcut.register(key, () => void select())
    } catch {
      return false
    }
  }
  function stopWatcher() {
    generation++
    watcher?.kill()
    watcher = undefined
    watching = false
    error = ''
  }
  async function startWatcher() {
    stopWatcher()
    if (!store.settings.clipboard) return
    const token = generation
    function failed() {
      if (token !== generation) return
      stopWatcher()
      error = '记录已暂停。请检查 Xcode 命令行工具，保存设置后重试。'
      changed()
    }
    try {
      const binary = await nativeContext()
      if (token !== generation) return
      const child = spawn(binary, ['watch', JSON.stringify(store.settings.blocked)], {
        stdio: ['ignore', 'pipe', 'ignore'],
      })
      watcher = child
      child.once('error', failed)
      child.once('exit', failed)
      createInterface({ input: child.stdout }).on('line', (line) => {
        if (token !== generation) return
        try {
          const item = JSON.parse(line)
          if (item.status === 'ready') {
            watching = true
            changed()
            return
          }
          const thumb = item.image ? thumbnail(item.image).thumb : ''
          if (store.addClip(item.text || '', item.image || '', thumb, item.origin)) changed()
        } catch {
          failed()
        }
      })
    } catch {
      failed()
    }
  }

  const initial = store.settings.selectionShortcut
  if (initial && tryShortcut(initial)) shortcut = initial
  console.log('[workspace] selection shortcut:', shortcut || 'inactive')
  setCollapseOnBlur(store.settings.collapse)
  void startWatcher()
  const timer = setInterval(() => {
    if (store.prune()) changed()
  }, 3600000)
  app.once('before-quit', () => {
    stopCapsule()
    stopWatcher()
    clearInterval(timer)
  })
  app.once('will-quit', () => store.close())
  ipcMain.handle(IPC.WorkspaceStatus, (e) => {
    main(e)
    return status()
  })
  ipcMain.handle(IPC.WorkspaceSave, (e, value: WorkspaceSettings) => {
    main(e)
    const settings = validateSettings(value)
    const key = settings.selectionShortcut
    const different = key !== shortcut
    if (different && key && (globalShortcut.isRegistered(key) || !tryShortcut(key)))
      throw new Error('划词快捷键已被占用，请换一个组合')
    try {
      store.save(settings)
    } catch (err) {
      if (different && key) globalShortcut.unregister(key)
      throw err
    }
    if (different && shortcut) globalShortcut.unregister(shortcut)
    shortcut = key
    setCollapseOnBlur(settings.collapse)
    void startWatcher()
    changed()
    return status()
  })
  ipcMain.handle(IPC.TextChat, (e, text: string) => {
    main(e)
    openText(text, '粘贴文字')
  })
  ipcMain.handle(IPC.WorkspaceRecords, (e, kind: RecordKind, query: string, limit: number) => {
    main(e)
    return store.list(kind, query, limit)
  })
  ipcMain.handle(
    IPC.WorkspaceAction,
    async (e, kind: RecordKind, id: string, action: RecordAction) => {
      main(e)
      if (!['clip', 'chat'].includes(kind) || typeof id !== 'string') throw new Error('无效记录')
      if (action === 'delete') {
        store.remove(kind, id)
        if (kind === 'chat' && id) {
          const active = chatBySource(id)
          if (active) {
            active.current.kept = false
            active.win.webContents.send(IPC.WorkspaceChanged)
          }
        }
        changed()
        return '已删除'
      }
      const item = store.get(kind, id)
      if (!item) throw new Error('记录已过期')
      if (action === 'open') {
        if (kind === 'clip') {
          const saved = store.get('chat', id)
          if (saved) {
            createAssistantWindow(saved)
            return ''
          }
        }
        createAssistantWindow(item)
      } else if (action === 'copy') {
        if (item.text) await clipboard.writeText(item.text)
        else await copyPngToClipboard(Buffer.from(item.image.split(',')[1], 'base64'))
        return '已复制'
      } else if (action === 'collect') {
        await collectContext(item)
        return '已加入我的收藏'
      } else if (action === 'keep' && kind === 'chat') {
        store.keep(id, !item.kept)
        const active = chatBySource(id)
        if (active) {
          active.current.kept = !item.kept
          active.win.webContents.send(IPC.WorkspaceChanged)
        }
        changed()
        return item.kept ? '已恢复自动清理' : '已永久保存'
      } else if (action === 'export') {
        return (await exportDocument(getMainWindow()!, async () => chatDocument(item)))
          ? '已导出'
          : ''
      }
      return ''
    }
  )

  ipcMain.handle(IPC.FoldedChats, (e) => {
    if (assistantCapture(e.sender.id)?.mode !== 'capsule' || e.senderFrame !== e.sender.mainFrame)
      throw new Error('仅悬浮窗可访问')
    return foldedList()
  })
  function saveChat(chat: AssistantInitPayload) {
    if (!store.settings.sessions && !chat.kept) return
    store.saveChat(chat, chat.image ? thumbnail(chat.image).thumb : '')
    changed()
  }
  ipcMain.on(IPC.HistoryUpdate, (e, source: string, messages: ChatTurn[]) => {
    const chat = assistantCapture(e.sender.id)
    if (chat?.mode !== 'ask' || chat.historyId !== source || e.senderFrame !== e.sender.mainFrame)
      return
    chat.messages = messages
    try {
      saveChat(chat)
    } catch {
      void dialog.showMessageBox({ type: 'warning', message: '会话保存失败，请检查磁盘空间。' })
    }
  })
  ipcMain.handle(IPC.FloatAction, async (e, action: FloatAction, source?: string) => {
    const id = e.sender.id
    const chat = assistantCapture(id)
    if (!chat || e.senderFrame !== e.sender.mainFrame) throw new Error('无效会话')
    if (chat.mode === 'capsule') {
      if (action === 'expand' || action === 'dismiss') setCapsuleExpanded(action === 'expand')
      if (action === 'resume' && source && foldedList().some((s) => s.id === source))
        return resumeChat(source)
      return true
    }
    if (chat.mode !== 'ask' || !chat.historyId) throw new Error('无效会话')
    if (action === 'state') return !!chat.kept
    if (action === 'pin') return togglePin(id)
    if (action === 'fold') foldChat(id)
    if (action === 'collect') await collectContext(chat)
    if (action === 'keep') {
      const updated = { ...chat, kept: !chat.kept }
      if (updated.kept) saveChat(updated)
      else {
        store.keep(chat.historyId, false)
        changed()
      }
      chat.kept = updated.kept
      return !!chat.kept
    }
    return true
  })

  return (id: string) => {
    const saved = store.get('chat', id)
    if (!saved) return false
    createAssistantWindow(saved)
    return true
  }
}
