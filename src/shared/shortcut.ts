// Avoid the common ⌘⇧A shortcut used by other screenshot apps.
export const DEFAULT_CAPTURE_SHORTCUT = 'Alt+Command+A'

const MOD_SYMBOLS: Record<string, string> = {
  Command: '⌘',
  CommandOrControl: '⌘',
  Control: '⌃',
  Alt: '⌥',
  Shift: '⇧',
}

// Electron accelerator → 展示符号，如 Alt+Command+A → ⌥⌘A
export function prettyShortcut(accelerator: string): string {
  if (!accelerator) return '未注册'
  return accelerator
    .split('+')
    .map((p) => MOD_SYMBOLS[p] ?? p)
    .join('')
}
