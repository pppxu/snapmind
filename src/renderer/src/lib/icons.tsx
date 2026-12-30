import type { CSSProperties } from 'react'
export {
  Square as IconRect,
  MoveUpRight as IconArrow,
  Pencil as IconPen,
  Type as IconText,
  Grid2x2 as IconMosaic,
  Undo2 as IconUndo,
  Copy as IconCopy,
  Download as IconSave,
  Pin as IconPin,
  Languages as IconGlobe,
  Sparkles as IconSpark,
  X as IconClose,
} from 'lucide-react'

export function dragStyle(): CSSProperties {
  return { WebkitAppRegion: 'drag' } as CSSProperties
}

export function noDragStyle(): CSSProperties {
  return { WebkitAppRegion: 'no-drag' } as CSSProperties
}
