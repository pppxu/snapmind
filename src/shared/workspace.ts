export interface WorkspaceSettings {
  selectionShortcut: string
  clipboard: boolean
  sessions: boolean
  collapse: boolean
  clipDays: number
  clipLimit: number
  chatDays: number
  chatLimit: number
  blocked: string[]
}

export const defaults: WorkspaceSettings = {
  selectionShortcut: 'Alt+Z',
  clipboard: false,
  sessions: false,
  collapse: true,
  clipDays: 7,
  clipLimit: 100,
  chatDays: 30,
  chatLimit: 100,
  blocked: [
    'com.apple.Passwords',
    'com.1password.1password',
    'com.agilebits.onepassword7',
    'com.bitwarden.desktop',
    'org.keepassxc.keepassxc',
    'com.apple.keychainaccess',
  ],
}

export interface WorkspaceStatus {
  settings: WorkspaceSettings
  selectionActive: boolean
  watching: boolean
  error: string
}
export interface RecordSummary {
  id: string
  title: string
  updated: number
  thumb: string
  origin: string
  kept: boolean
  turns: number
}
export type RecordKind = 'clip' | 'chat'
export type RecordAction = 'open' | 'copy' | 'delete' | 'keep' | 'collect' | 'export'
export type FloatAction =
  | 'state'
  | 'pin'
  | 'fold'
  | 'keep'
  | 'collect'
  | 'expand'
  | 'resume'
  | 'dismiss'
export interface FoldedChat {
  id: string
  title: string
}
export type ExportFormat = 'md' | 'html' | 'pdf'

export function validateSettings(value: WorkspaceSettings): WorkspaceSettings {
  const {
    selectionShortcut,
    clipboard,
    sessions,
    collapse,
    clipDays,
    clipLimit,
    chatDays,
    chatLimit,
    blocked,
  } = value
  if (
    ![clipboard, sessions, collapse].every((v) => typeof v === 'boolean') ||
    ![clipDays, chatDays].every((v) => Number.isInteger(v) && v >= 1 && v <= 3650) ||
    ![clipLimit, chatLimit].every((v) => Number.isInteger(v) && v >= 1 && v <= 2000) ||
    !Array.isArray(blocked) ||
    blocked.length > 200 ||
    !blocked.every((v) => typeof v === 'string' && !!v.trim() && v.length <= 255) ||
    typeof selectionShortcut !== 'string' ||
    (selectionShortcut &&
      (!/(?:Command|Control|Alt)\+/.test(selectionShortcut) ||
        !/^(?:(?:Command|Control|Alt|Shift)\+){1,4}(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4]))$/.test(
          selectionShortcut
        )))
  )
    throw new Error('请检查快捷键、保留期限和排除名单')
  return {
    selectionShortcut,
    clipboard,
    sessions,
    collapse,
    clipDays,
    clipLimit,
    chatDays,
    chatLimit,
    blocked: [...new Set(blocked.map((v) => v.trim()))],
  }
}
