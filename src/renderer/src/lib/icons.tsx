import type { CSSProperties, JSX } from 'react'

interface IconProps {
  size?: number
  className?: string
}

function base(size: number | undefined): {
  width: number
  height: number
  viewBox: string
  fill: string
  stroke: string
  strokeWidth: number
  strokeLinecap: 'round'
  strokeLinejoin: 'round'
} {
  return {
    width: size ?? 18,
    height: size ?? 18,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  }
}

export function IconRect({ size, className }: IconProps): JSX.Element {
  return (
    <svg {...base(size)} className={className}>
      <rect x="4" y="6" width="16" height="12" rx="1.5" />
    </svg>
  )
}

export function IconArrow({ size, className }: IconProps): JSX.Element {
  return (
    <svg {...base(size)} className={className}>
      <path d="M5 19 L19 5" />
      <path d="M11 5 H19 V13" />
    </svg>
  )
}

export function IconPen({ size, className }: IconProps): JSX.Element {
  return (
    <svg {...base(size)} className={className}>
      <path d="M4 17c2-5 4-8 5.5-5s1 4 3 2 2.5-5 4.5-6 2 1.5 3 3" />
    </svg>
  )
}

export function IconText({ size, className }: IconProps): JSX.Element {
  return (
    <svg {...base(size)} className={className}>
      <path d="M5 6 H19" />
      <path d="M12 6 V19" />
    </svg>
  )
}

export function IconMosaic({ size, className }: IconProps): JSX.Element {
  return (
    <svg {...base(size)} className={className}>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1" />
    </svg>
  )
}

export function IconUndo({ size, className }: IconProps): JSX.Element {
  return (
    <svg {...base(size)} className={className}>
      <path d="M9 14 L4 9 L9 4" />
      <path d="M4 9 H14 a6 6 0 0 1 0 12 H10" />
    </svg>
  )
}

export function IconCopy({ size, className }: IconProps): JSX.Element {
  return (
    <svg {...base(size)} className={className}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15 V6 a2 2 0 0 1 2-2 H15" />
    </svg>
  )
}

export function IconSave({ size, className }: IconProps): JSX.Element {
  return (
    <svg {...base(size)} className={className}>
      <path d="M12 4 V15" />
      <path d="M7 11 L12 16 L17 11" />
      <path d="M4 20 H20" />
    </svg>
  )
}

export function IconPin({ size, className }: IconProps): JSX.Element {
  return (
    <svg {...base(size)} className={className}>
      <path d="M9 4 H15 L14 10 L17 13 H7 L10 10 Z" />
      <path d="M12 13 V20" />
    </svg>
  )
}

export function IconGlobe({ size, className }: IconProps): JSX.Element {
  return (
    <svg {...base(size)} className={className}>
      <circle cx="12" cy="12" r="8" />
      <path d="M4 12 H20" />
      <path d="M12 4 C8.5 7.5 8.5 16.5 12 20" />
      <path d="M12 4 C15.5 7.5 15.5 16.5 12 20" />
    </svg>
  )
}

export function IconSpark({ size, className }: IconProps): JSX.Element {
  return (
    <svg {...base(size)} className={className}>
      <path d="M12 3 L14 10 L21 12 L14 14 L12 21 L10 14 L3 12 L10 10 Z" />
    </svg>
  )
}

export function IconClose({ size, className }: IconProps): JSX.Element {
  return (
    <svg {...base(size)} className={className}>
      <path d="M6 6 L18 18" />
      <path d="M18 6 L6 18" />
    </svg>
  )
}

export function IconSend({ size, className }: IconProps): JSX.Element {
  return (
    <svg {...base(size)} className={className}>
      <path d="M4 12 L20 4 L14 20 L11.5 13.5 Z" />
    </svg>
  )
}

export function dragStyle(): CSSProperties {
  return { WebkitAppRegion: 'drag' } as CSSProperties
}

export function noDragStyle(): CSSProperties {
  return { WebkitAppRegion: 'no-drag' } as CSSProperties
}
