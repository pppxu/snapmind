import { useState } from 'react'
import type { AssistantInitPayload } from '../../shared/types'
import { dragStyle } from './lib/icons'
import { canvasFrom, exportImage } from './lib/image'
import { displacement } from './lib/stitch'

function sample(image: HTMLCanvasElement) {
  const c = document.createElement('canvas')
  c.width = 48
  c.height = image.height
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, c.width, c.height)
  return ctx.getImageData(0, 0, c.width, c.height).data
}
export function ScrollView({ init }: { init: AssistantInitPayload }) {
  const [frames, setFrames] = useState([{ image: init.image, added: init.height }])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const add = async () => {
    setBusy(true)
    setError('')
    try {
      const url = await window.api.scrollCapture()
      if (!url) throw new Error('无法获取屏幕，请重新框选')
      const [prev, next] = await Promise.all([canvasFrom(frames.at(-1)!.image), canvasFrom(url)])
      if (prev.width !== next.width || prev.height !== next.height)
        throw new Error('画面尺寸已改变，请重新框选')
      const d = displacement(sample(prev), sample(next), 48, next.height)
      if (!d) throw new Error('未匹配到重叠内容，请调整滚动距离')
      const h = frames.slice(1).reduce((n, f) => n + f.added, next.height + d)
      if (h > 30000 || h * next.width > 48000000 || frames.length >= 24)
        throw new Error('已达到拼接上限，请先保存')
      setFrames([...frames, { image: url, added: d }])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const finish = async (action: 'copy' | 'save') => {
    setBusy(true)
    try {
      const first = await canvasFrom(init.image)
      const c = document.createElement('canvas')
      c.width = first.width
      c.height = frames.slice(1).reduce((n, f) => n + f.added, first.height)
      const ctx = c.getContext('2d')!
      ctx.drawImage(first, 0, 0)
      let y = first.height
      for (const frame of frames.slice(1)) {
        const img = await canvasFrom(frame.image)
        ctx.drawImage(img, 0, img.height - frame.added, c.width, frame.added, 0, y, c.width, frame.added)
        y += frame.added
      }
      const png = c.toDataURL()
      if (png === 'data:,') throw new Error()
      exportImage(init, png, action, Math.round((c.height * init.height) / first.height))
    } catch {
      setError('导出失败，请撤销最后一屏再试')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex h-full flex-col text-xs px-4 pb-4 gap-3">
      <div style={dragStyle()} className="pl-16 pt-3 font-medium">
        滚动截图 · {frames.length} 屏
      </div>
      <p className="text-white/65 leading-5">
        将此窗口拖到一旁。向下滚动约半屏，停稳后点「追加」。请避开固定页眉。
      </p>
      <img
        className="object-contain flex-1 min-h-0 rounded-lg bg-black"
        src={frames.at(-1)!.image}
        alt="最后一屏"
      />
      {error && <p className="text-amber-300">{error}</p>}
      <fieldset
        disabled={busy}
        className="flex gap-2 [&>button]:rounded-lg [&>button]:px-3 [&>button]:py-2 [&>button:disabled]:opacity-40"
      >
        <button className="bg-blue-500" onClick={add}>
          {busy ? '处理中' : '追加'}
        </button>
        <button
          className="bg-white/10"
          disabled={frames.length < 2}
          onClick={() => {
            setFrames(frames.slice(0, -1))
            setError('')
          }}
        >
          撤销
        </button>
        <button className="bg-white/10 ml-auto" onClick={() => finish('copy')}>
          复制
        </button>
        <button className="bg-white/10" onClick={() => finish('save')}>
          保存
        </button>
      </fieldset>
    </div>
  )
}
