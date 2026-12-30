import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export interface ClientSettings {
  captureShortcut: string
}

// 默认 ⌥⌘A：⌘⇧A 与飞书 / 微信等应用的截图快捷键冲突
export const DEFAULT_CAPTURE_SHORTCUT = 'Alt+Command+A'

function settingsPath(): string {
  return join(app.getPath('userData'), 'settings.json')
}

export function getClientSettings(): ClientSettings {
  try {
    const p = settingsPath()
    if (existsSync(p)) {
      const raw = JSON.parse(readFileSync(p, 'utf8')) as Partial<ClientSettings>
      if (typeof raw.captureShortcut === 'string' && raw.captureShortcut.trim()) {
        return { captureShortcut: raw.captureShortcut.trim() }
      }
    }
  } catch (err) {
    console.error('[settings] 读取 settings.json 失败，使用默认设置:', err)
  }
  return { captureShortcut: DEFAULT_CAPTURE_SHORTCUT }
}

export function setClientSettings(patch: Partial<ClientSettings>): void {
  const next = { ...getClientSettings(), ...patch }
  try {
    const p = settingsPath()
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, JSON.stringify(next, null, 2), 'utf8')
  } catch (err) {
    console.error('[settings] 保存 settings.json 失败:', err)
  }
}

const MOD_SYMBOLS: Record<string, string> = {
  Command: '⌘',
  CommandOrControl: '⌘',
  Control: '⌃',
  Alt: '⌥',
  Shift: '⇧',
}

// accelerator → 展示用符号串，如 Alt+Command+A → ⌥⌘A
export function prettyShortcut(accelerator: string): string {
  return accelerator
    .split('+')
    .map((p) => MOD_SYMBOLS[p] ?? p)
    .join('')
}
