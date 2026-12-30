import type { OcrResult, TextBlock } from '../src/shared/types'
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

// 本地引擎（macOS）：server/local-engine/translator.swift
// 首次使用或源码变更时自动用 xcrun swiftc 编译到 bin/
const ENGINE_DIR = resolve(process.cwd(), 'server/local-engine')
const SOURCE = join(ENGINE_DIR, 'translator.swift')
const BIN_DIR = join(ENGINE_DIR, 'bin')
const BIN = join(BIN_DIR, 'translator')

export class LocalEngineError extends Error {
  status: number
  constructor(message: string, status = 502) {
    super(message)
    this.status = status
  }
}

const LANG_MAP: Record<string, string> = {
  简体中文: 'zh-Hans',
  繁體中文: 'zh-Hant',
  English: 'en',
  日本語: 'ja',
  한국어: 'ko',
}

function targetToBcp47(lang: string): string {
  return LANG_MAP[lang] ?? 'zh-Hans'
}

let compilePromise: Promise<void> | null = null

async function ensureBinary(): Promise<void> {
  if (existsSync(BIN) && statSync(BIN).mtimeMs >= statSync(SOURCE).mtimeMs) return
  if (!compilePromise) {
    compilePromise = (async () => {
      mkdirSync(BIN_DIR, { recursive: true })
      try {
        await execFileAsync('xcrun', ['swiftc', '-O', '-parse-as-library', SOURCE, '-o', BIN], {
          timeout: 180_000,
        })
      } catch (err) {
        compilePromise = null
        console.error('[local-engine] 编译失败:', err)
        throw new LocalEngineError(
          '本地引擎编译失败：需要可用的 Swift 工具链（安装 Xcode 命令行工具：xcode-select --install）',
          500
        )
      }
    })()
  }
  try {
    await compilePromise
  } finally {
    compilePromise = null
  }
}

interface EngineOutput {
  blocks?: TextBlock[]
  text?: string
  translation?: string
  error?: { code?: string; message?: string } | null
}

export interface LocalTranslateResult extends OcrResult {
  translation: string
}

// 本地离线翻译：Vision OCR 识别文字 + 系统 Translation 框架翻译
// 注意：翻译依赖系统已下载对应语言包（系统设置 → 通用 → 语言与地区 → 翻译语言）
export function localTranslate(
  image: string,
  targetLang: string,
  overlay = false
): Promise<LocalTranslateResult> {
  return run(image, targetToBcp47(targetLang), overlay)
}

export async function localOCR(image: string): Promise<OcrResult> {
  const { text, blocks } = await run(image, 'ocr', false)
  return { text, blocks }
}

async function run(
  imageDataUrl: string,
  target: string,
  overlay: boolean
): Promise<LocalTranslateResult> {
  await ensureBinary()

  const base64 = imageDataUrl.replace(/^data:image\/[a-z+]+;base64,/i, '')
  const tmpFile = join(tmpdir(), `snapmind-${randomBytes(6).toString('hex')}.png`)
  try {
    await writeFile(tmpFile, Buffer.from(base64, 'base64'), { flag: 'wx', mode: 0o600 })
    const { stdout } = await execFileAsync(BIN, [tmpFile, target, ...(overlay ? ['--overlay'] : [])], {
      timeout: 60_000,
      maxBuffer: 10 * 1024 * 1024,
    })
    let data: EngineOutput
    try {
      data = JSON.parse(stdout.trim()) as EngineOutput
    } catch {
      throw new LocalEngineError('本地引擎返回了无法解析的输出', 502)
    }
    const text = data.text ?? ''
    if (data.error) {
      const code = data.error.code ?? 'unknown'
      if (code === 'no_text') return { text: '', blocks: [], translation: '（未识别到文字）' }
      if (code === 'language_pack_missing') {
        throw new LocalEngineError(
          '系统翻译语言包未安装：打开 系统设置 → 通用 → 语言与地区 → 翻译语言，下载所需语言后重试；或切换回「AI 模型」翻译',
          400
        )
      }
      if (code === 'language_pair_unsupported') {
        throw new LocalEngineError('系统翻译不支持该语言对，试试「AI 模型」翻译', 400)
      }
      throw new LocalEngineError(`本地引擎出错：${data.error.message ?? code}`, 502)
    }
    return { text, blocks: data.blocks ?? [], translation: data.translation ?? '' }
  } finally {
    await unlink(tmpFile).catch(() => {})
  }
}
