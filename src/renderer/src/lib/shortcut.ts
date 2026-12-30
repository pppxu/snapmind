const MOD_SYMBOLS: Record<string, string> = {
  Command: '⌘',
  CommandOrControl: '⌘',
  Control: '⌃',
  Alt: '⌥',
  Shift: '⇧',
}

// Electron accelerator → 展示符号，如 Alt+Command+A → ⌥⌘A
export function prettyShortcut(accelerator: string): string {
  return accelerator
    .split('+')
    .map((p) => MOD_SYMBOLS[p] ?? p)
    .join('')
}

// keydown → Electron accelerator；只接受「至少一个非 Shift 修饰键 + 字母/数字/F1-F12」
export function acceleratorFromEvent(e: KeyboardEvent): string | null {
  const mods: string[] = []
  if (e.metaKey) mods.push('Command')
  if (e.ctrlKey) mods.push('Control')
  if (e.altKey) mods.push('Alt')
  if (e.shiftKey) mods.push('Shift')
  let key: string | null = null
  if (/^[a-z]$/i.test(e.key)) key = e.key.toUpperCase()
  else if (/^[0-9]$/.test(e.key)) key = e.key
  else if (/^F([1-9]|1[0-2])$/.test(e.key)) key = e.key
  if (!key) return null
  if (!e.metaKey && !e.ctrlKey && !e.altKey) return null
  return [...mods, key].join('+')
}
