import './lib/theme'
import { useEffect, useState } from 'react'
import type { CSSProperties, JSX } from 'react'
import { createRoot } from 'react-dom/client'
import type { PinInitPayload } from '../../shared/types'
import { IconClose, IconCopy, noDragStyle } from './lib/icons'
import './styles.css'

function Pin(): JSX.Element {
  const [init, setInit] = useState<PinInitPayload | null>(null)

  useEffect(() => {
    const off = window.api.onPinInit((p) => setInit(p))
    window.api.pinReady()
    return off
  }, [])

  return (
    <div
      className="group relative h-screen w-screen overflow-hidden"
      style={{ WebkitAppRegion: 'drag' } as CSSProperties}
    >
      {init && <img src={init.image} alt="" draggable={false} className="h-full w-full select-none" />}
      <div
        className="glass pointer-events-none absolute top-1.5 right-1.5 flex items-center gap-1 rounded-xl p-1 opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100"
        style={noDragStyle()}
      >
        <button
          onClick={() => init && window.api.pinCopy(init.image)}
          aria-label="复制图片"
          title="复制图片"
          className="flex h-6 w-6 items-center justify-center rounded-lg hover:bg-[var(--hover)]"
        >
          <IconCopy size={13} />
        </button>
        <button
          onClick={() => window.api.pinClose()}
          aria-label="关闭贴图"
          title="关闭贴图"
          className="flex h-6 w-6 items-center justify-center rounded-lg hover:bg-red-500 hover:text-white"
        >
          <IconClose size={13} />
        </button>
      </div>
    </div>
  )
}

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(<Pin />)
}
