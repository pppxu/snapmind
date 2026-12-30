import { clipboard, ClipboardItem } from 'electron'

// Electron 45 起 clipboard 为 W3C 风格异步 API：通过 ClipboardItem 写入 image/png
export async function copyPngToClipboard(png: Buffer): Promise<void> {
  await clipboard.write([
    new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) }),
  ])
}
