import { app, dialog, nativeImage, Notification } from 'electron'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { remember } from './history'
import { collect } from './library'
import type { ChatTurn, OverlaySubmitPayload } from '../shared/types'
import { restoreAfterCapture } from './capture'
import { copyPngToClipboard } from './clipboard'
import { createAssistantWindow, createPinWindow } from './windows'

export async function handleOverlaySubmit(
  payload: OverlaySubmitPayload,
  historyId?: string,
  messages?: ChatTurn[]
): Promise<void> {
  if (!historyId) restoreAfterCapture()

  const image = nativeImage.createFromDataURL(payload.pngDataUrl)
  if (image.isEmpty()) return

  if (payload.action !== 'scroll') historyId ??= remember(payload)
  switch (payload.action) {
    case 'collect': {
      try {
        await collect(historyId!)
        notify('已保存到「我的收藏」')
      } catch {
        void dialog.showMessageBox({
          type: 'warning',
          message: '收藏失败',
          detail: '请检查磁盘空间和写入权限，可以在「最近截图」中重新收藏。',
        })
      }
      break
    }
    case 'copy': {
      await copyPngToClipboard(image.toPNG())
      notify('已复制到剪贴板')
      break
    }
    case 'save': {
      const { canceled, filePath } = await dialog.showSaveDialog({
        title: '保存截图',
        defaultPath: join(app.getPath('pictures'), `SnapMind-${timestamp()}.png`),
        filters: [{ name: 'PNG 图片', extensions: ['png'] }],
      })
      if (!canceled && filePath) {
        await writeFile(filePath, image.toPNG())
        notify(`已保存到 ${filePath}`)
      }
      break
    }
    case 'pin':
      createPinWindow({
        image: payload.pngDataUrl,
        width: payload.logicalWidth,
        height: payload.logicalHeight,
        x: payload.screenX,
        y: payload.screenY,
      })
      break
    case 'scroll':
    case 'ocr':
    case 'translate':
    case 'ask':
      createAssistantWindow({
        mode: payload.action,
        historyId,
        messages,
        x: payload.screenX,
        y: payload.screenY,
        image: payload.pngDataUrl,
        width: payload.logicalWidth,
        height: payload.logicalHeight,
      })
      break
  }
}

function notify(body: string): void {
  try {
    new Notification({ title: 'SnapMind', body }).show()
  } catch {
    // 通知不可用时忽略
  }
}

function timestamp(): string {
  const d = new Date()
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`
}
