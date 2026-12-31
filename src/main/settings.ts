import { isAppIcon, type AppIcon } from '../shared/appIcon'
import { DEFAULT_CAPTURE_SHORTCUT } from '../shared/shortcut'
import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export interface ClientSettings {
  captureShortcut: string
  appIcon: AppIcon
}

const defaults: ClientSettings = { captureShortcut: DEFAULT_CAPTURE_SHORTCUT, appIcon: 'cat' }

function settingsPath(): string {
  return join(app.getPath('userData'), 'settings.json')
}

export function getClientSettings(): ClientSettings {
  try {
    const p = settingsPath()
    if (existsSync(p)) {
      const raw = JSON.parse(readFileSync(p, 'utf8')) as Partial<ClientSettings>
      return {
        captureShortcut:
          typeof raw.captureShortcut === 'string' && raw.captureShortcut.trim()
            ? raw.captureShortcut.trim()
            : defaults.captureShortcut,
        appIcon: isAppIcon(raw.appIcon) ? raw.appIcon : defaults.appIcon,
      }
    }
  } catch (err) {
    console.error('[settings] 读取 settings.json 失败，使用默认设置:', err)
  }
  return defaults
}

export function setClientSettings(patch: Partial<ClientSettings>): void {
  const next = { ...getClientSettings(), ...patch }
  const path = settingsPath()
  const temporaryPath = path + '.tmp'
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(temporaryPath, JSON.stringify(next, null, 2), 'utf8')
  renameSync(temporaryPath, path)
}
