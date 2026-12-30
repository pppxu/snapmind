import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

export class ConfigError extends Error {}

export function keychain(action: 'read' | 'add' | 'delete', id: string, input = ''): string {
  const dir = resolve('server/local-engine')
  const source = resolve(dir, 'keychain.swift')
  const bin = resolve(dir, 'bin/keychain')
  try {
    if (!existsSync(bin) || statSync(bin).mtimeMs < statSync(source).mtimeMs) {
      mkdirSync(resolve(dir, 'bin'), { recursive: true })
      execFileSync('xcrun', ['swiftc', source, '-o', bin], { timeout: 120000 })
    }
    return execFileSync(bin, [action, id], { input, encoding: 'utf8', timeout: 30000, stdio: 'pipe' })
  } catch {
    throw new ConfigError('无法访问 macOS 钥匙串，请检查系统授权及 Swift 工具链。')
  }
}
