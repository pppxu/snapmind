import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { appIcons, isAppIcon, type AppIcon } from '../../shared/appIcon'
import { noDragStyle } from './lib/icons'

const key = 'snapmind.appIcon'
const names = { cat: '奶糖猫', bunny: '蜜桃兔', dog: '焦糖犬' }
const images = {
  cat: new URL('../../../resources/icons/cat.png', import.meta.url).href,
  bunny: new URL('../../../resources/icons/bunny.png', import.meta.url).href,
  dog: new URL('../../../resources/icons/dog.png', import.meta.url).href,
}

export function Brand() {
  const menu = useRef<HTMLDivElement>(null)
  const [choice, choose] = useState<AppIcon>(() => {
    const saved = localStorage.getItem(key)
    return isAppIcon(saved) ? saved : 'cat'
  })
  useEffect(() => {
    window.api.setDockIcon?.(choice)
  }, [choice])

  return (
    <>
      <button
        className="brand-trigger"
        style={noDragStyle()}
        popoverTarget="icon-picker"
        aria-label={`更换应用图标，当前为${names[choice]}`}
        title="更换应用图标"
      >
        <img src={images[choice]} alt="" width="36" height="36" draggable={false} />
        SnapMind
        <ChevronDown size={13} />
      </button>
      <div
        popover="auto"
        ref={menu}
        id="icon-picker"
        style={noDragStyle()}
        role="group"
        aria-label="选择应用图标"
      >
        <h2>应用图标</h2>
        <div className="icon-options">
          {appIcons.map((id) => (
            <button
              key={id}
              aria-pressed={choice === id}
              onClick={() => {
                localStorage.setItem(key, id)
                choose(id)
                menu.current?.hidePopover()
              }}
            >
              <img src={images[id]} alt="" width="70" height="70" draggable={false} />
              {names[id]}
              {choice === id && <Check size={15} strokeWidth={3} />}
            </button>
          ))}
        </div>
      </div>
    </>
  )
}
