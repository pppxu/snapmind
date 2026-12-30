import type { AssistantInitPayload, CaptureAction, TextBlock } from '../../../shared/types'

export async function canvasFrom(url: string): Promise<HTMLCanvasElement> {
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  canvas.getContext('2d', { willReadFrequently: true })!.drawImage(image, 0, 0)
  return canvas
}

export function exportImage(
  init: AssistantInitPayload,
  pngDataUrl: string,
  action: CaptureAction,
  height = init.height
) {
  window.api.assistantAction({
    action,
    pngDataUrl,
    logicalWidth: init.width,
    logicalHeight: height,
    screenX: init.x ?? 0,
    screenY: init.y ?? 0,
  })
}

export async function translatedImage(url: string, blocks: TextBlock[]): Promise<string> {
  const canvas = await canvasFrom(url)
  const { width, height } = canvas
  const ctx = canvas.getContext('2d')!
  for (const block of blocks) {
    const x = block.x * width,
      y = block.y * height,
      w = block.w * width,
      h = block.h * height
    if (w < 1 || h < 1) continue
    const [r, g, b] = ctx.getImageData(Math.max(0, x - 2), Math.max(0, y - 2), 1, 1).data
    const dark = r * 0.3 + g * 0.6 + b * 0.1 < 128
    ctx.fillStyle = dark ? '#171b24' : '#f8faff'
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2)
    ctx.fillStyle = dark ? '#fff' : '#101729'
    ctx.font = '500 ' + h * 0.84 + 'px -apple-system, "PingFang SC", sans-serif'
    ctx.textBaseline = 'middle'
    ctx.fillText(block.translation || block.text, x, y + h / 2, w)
  }
  return canvas.toDataURL()
}
