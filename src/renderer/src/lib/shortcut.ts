// keydown → Electron accelerator；只接受「至少一个非 Shift 修饰键 + 字母、数字或功能键」
export function acceleratorFromEvent(e: KeyboardEvent): string | null {
  const mods: string[] = []
  if (e.metaKey) mods.push('Command')
  if (e.ctrlKey) mods.push('Control')
  if (e.altKey) mods.push('Alt')
  if (e.shiftKey) mods.push('Shift')
  let key: string | null = null
  if (/^[a-z]$/i.test(e.key)) key = e.key.toUpperCase()
  else if (/^[0-9]$/.test(e.key)) key = e.key
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(e.key)) key = e.key
  // Option can produce a symbol or a dead key instead of the underlying letter or digit.
  else if (e.altKey && /^Key[A-Z]$/.test(e.code)) key = e.code.slice(-1)
  else if ((e.altKey || e.shiftKey) && /^Digit[0-9]$/.test(e.code)) key = e.code.slice(-1)
  if (!key) return null
  if (!e.metaKey && !e.ctrlKey && !e.altKey) return null
  return [...mods, key].join('+')
}
