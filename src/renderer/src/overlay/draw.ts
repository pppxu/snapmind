import type { Shape } from './shapes'

export const ACCENT = '#ff453a'
// 每个马赛克"颗粒"代表的 CSS 像素数
export const MOSAIC_BLOCK = 8

// 在给定 ctx 上绘制一个标注（坐标均为 CSS 像素）
export function drawShape(
  ctx: CanvasRenderingContext2D,
  shape: Shape,
  mosaic: HTMLCanvasElement | null
): void {
  switch (shape.type) {
    case 'redact': {
      ctx.save()
      ctx.fillStyle = '#11141a'
      for (const b of shape.boxes) ctx.fillRect(b.x, b.y, b.w, b.h)
      ctx.restore()
      break
    }
    case 'rect': {
      ctx.save()
      ctx.strokeStyle = ACCENT
      ctx.lineWidth = 2.5
      ctx.strokeRect(shape.x, shape.y, shape.w, shape.h)
      ctx.restore()
      break
    }
    case 'mosaic': {
      if (!mosaic) break
      ctx.save()
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(
        mosaic,
        shape.x / MOSAIC_BLOCK,
        shape.y / MOSAIC_BLOCK,
        shape.w / MOSAIC_BLOCK,
        shape.h / MOSAIC_BLOCK,
        shape.x,
        shape.y,
        shape.w,
        shape.h
      )
      ctx.restore()
      break
    }
    case 'arrow': {
      ctx.save()
      ctx.strokeStyle = ACCENT
      ctx.fillStyle = ACCENT
      ctx.lineWidth = 3
      ctx.lineCap = 'round'
      const angle = Math.atan2(shape.y2 - shape.y1, shape.x2 - shape.x1)
      const head = 14
      ctx.beginPath()
      ctx.moveTo(shape.x1, shape.y1)
      ctx.lineTo(shape.x2, shape.y2)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(shape.x2, shape.y2)
      ctx.lineTo(
        shape.x2 - head * Math.cos(angle - Math.PI / 7),
        shape.y2 - head * Math.sin(angle - Math.PI / 7)
      )
      ctx.lineTo(
        shape.x2 - head * Math.cos(angle + Math.PI / 7),
        shape.y2 - head * Math.sin(angle + Math.PI / 7)
      )
      ctx.closePath()
      ctx.fill()
      ctx.restore()
      break
    }
    case 'pen': {
      if (shape.points.length < 2) break
      ctx.save()
      ctx.strokeStyle = ACCENT
      ctx.lineWidth = 3
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(shape.points[0].x, shape.points[0].y)
      for (let i = 1; i < shape.points.length; i++) {
        ctx.lineTo(shape.points[i].x, shape.points[i].y)
      }
      ctx.stroke()
      ctx.restore()
      break
    }
    case 'text': {
      ctx.save()
      ctx.font = '600 16px -apple-system, "PingFang SC", "Helvetica Neue", sans-serif'
      ctx.textBaseline = 'top'
      ctx.lineWidth = 4
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)'
      ctx.strokeText(shape.text, shape.x, shape.y)
      ctx.fillStyle = ACCENT
      ctx.fillText(shape.text, shape.x, shape.y)
      ctx.restore()
      break
    }
  }
}

// 生成整屏的低采样马赛克素材：每个像素代表 MOSAIC_BLOCK 个 CSS 像素
export function createMosaicSource(
  img: HTMLImageElement,
  cssWidth: number,
  cssHeight: number
): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.ceil(cssWidth / MOSAIC_BLOCK))
  c.height = Math.max(1, Math.ceil(cssHeight / MOSAIC_BLOCK))
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, c.width, c.height)
  }
  return c
}
