import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, resolve } from 'node:path'
import { defaultPrompts, providerIds, providers, type Provider } from '../src/shared/providers'
import type {
  AppConfig,
  ConfigUpdate,
  ConfigView,
  MaskedKey,
  ModelProfile,
} from '../src/shared/types'
import { ConfigError, keychain } from './keychain'

const file = resolve('server/data/config.json')
export const DEFAULT_CONFIG: AppConfig = {
  provider: 'openai',
  baseURL: providers.openai.baseURL,
  apiKey: '',
  model: providers.openai.model,
  targetLang: '简体中文',
  prompts: defaultPrompts,
  knowledgeKey: '',
  knowledge: {
    enabled: false,
    provider: 'local-docs',
    docsDir: 'server/data/kb',
    baseURL: '',
    dataset: '',
  },
}

interface Slot extends ModelProfile {
  ref?: string
  suffix?: string
}
interface Stored {
  provider: Provider
  profiles: Partial<Record<Provider, Slot>>
  targetLang: string
  prompts: string[]
  promptNames?: string[]
  knowledge: AppConfig['knowledge']
  knowledgeRef?: string
}
let saved: Stored | undefined
const secrets = new Map<string, string>()
function readKey(ref?: string): string {
  if (!ref) return ''
  if (!secrets.has(ref)) secrets.set(ref, keychain('read', ref))
  return secrets.get(ref)!
}
function persist(
  next: Stored,
  updates: { value: string; old?: string; assign: (ref?: string) => void }[]
): void {
  const created: string[] = []
  function remove(ref: string): void {
    secrets.delete(ref)
    try {
      keychain('delete', ref)
    } catch {
      console.warn('未能清理旧钥匙串条目', ref)
    }
  }
  try {
    for (const { value, assign } of updates) {
      if (!value) {
        assign(undefined)
        continue
      }
      const ref = randomUUID()
      keychain('add', ref, value)
      secrets.set(ref, value)
      created.push(ref)
      assign(ref)
    }
    mkdirSync(dirname(file), { recursive: true })
    const tmp = file + '.' + randomUUID()
    writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600, flag: 'wx' })
    renameSync(tmp, file)
    saved = next
  } catch (e) {
    created.forEach(remove)
    throw e
  }
  for (const { old } of updates) if (old) remove(old)
}
function current(): Stored {
  if (saved) return saved
  const base: Stored = {
    provider: 'openai',
    profiles: {},
    targetLang: DEFAULT_CONFIG.targetLang,
    prompts: defaultPrompts,
    knowledge: DEFAULT_CONFIG.knowledge,
  }
  if (!existsSync(file)) return (saved = base)
  let raw
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    throw new ConfigError('配置文件读取失败，未覆盖原文件。请检查 server/data/config.json')
  }
  if (raw.profiles && providerIds.includes(raw.provider)) return (saved = raw)
  // Legacy flat settings are replaced only after Keychain has accepted the old key.
  const baseURL = raw.baseURL || DEFAULT_CONFIG.baseURL
  base.provider = providerIds.find((id) => providers[id].baseURL === baseURL) ?? 'custom'
  base.targetLang = raw.targetLang || base.targetLang
  base.knowledge = { ...base.knowledge, ...raw.knowledge }
  const slot: Slot = {
    baseURL,
    model: raw.model || DEFAULT_CONFIG.model,
    suffix: suffix(raw.apiKey ?? ''),
  }
  base.profiles[base.provider] = slot
  persist(base, [{ value: raw.apiKey, assign: (ref) => (slot.ref = ref) }])
  return base
}
const suffix = (key: string): string => (key.length > 8 ? key.slice(-4) : '')
export function endpoint(input: string): string {
  let u
  try {
    u = new URL(input.trim())
  } catch {
    throw new ConfigError('请填写有效的接口地址')
  }
  if (
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    (u.protocol !== 'https:' && !(u.protocol === 'http:' && isLocal(u.hostname)))
  ) {
    throw new ConfigError('请使用 HTTPS 或本机 HTTP 地址，不要包含认证信息、参数或片段')
  }
  return u.href.replace(/\/+$/, '')
}
export function isLocal(host: string): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(host)
}

export function getConfig(update: ConfigUpdate = {}, skipKnowledge = false): AppConfig {
  const c = current()
  const provider = update.provider ?? c.provider
  if (!providerIds.includes(provider)) throw new ConfigError('未知模型服务')
  const slot = c.profiles[provider]
  const prior = slot ?? providers[provider]
  const baseURL = endpoint(update.baseURL ?? prior.baseURL)
  if (baseURL.endsWith('/chat/completions'))
    throw new ConfigError('Base URL 无需包含 /chat/completions')
  const model = (update.model ?? prior.model).trim()
  if (!model) throw new ConfigError('请填写模型名称')
  const apiKey = update.clearApiKey
    ? ''
    : update.apiKey?.trim() ||
      (baseURL === prior.baseURL.replace(/\/+$/, '') ? readKey(slot?.ref) : '')
  const k = skipKnowledge ? DEFAULT_CONFIG.knowledge : { ...c.knowledge, ...update.knowledge }
  const knowledge = {
    enabled: !!k.enabled,
    provider: k.provider,
    docsDir: k.docsDir.trim() || DEFAULT_CONFIG.knowledge.docsDir,
    dataset: k.dataset.trim(),
    baseURL: k.baseURL.trim(),
  }
  if (!['local-docs', 'dify', 'ragflow'].includes(k.provider))
    throw new ConfigError('未知知识库类型')
  if (k.provider === 'local-docs') {
    knowledge.baseURL = ''
    knowledge.dataset = ''
  } else if (knowledge.baseURL || k.enabled) knowledge.baseURL = endpoint(knowledge.baseURL)
  const knowledgeKey =
    skipKnowledge || update.clearKnowledgeKey || k.provider === 'local-docs'
      ? ''
      : update.knowledgeKey?.trim() ||
        (knowledge.baseURL === c.knowledge.baseURL && k.provider === c.knowledge.provider
          ? readKey(c.knowledgeRef)
          : '')
  if (k.enabled && k.provider !== 'local-docs' && (!knowledgeKey || !knowledge.dataset)) {
    throw new ConfigError('请填写知识库 ID 和独立的检索密钥')
  }
  const prompts =
    update.prompts
      ?.map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 8) ?? c.prompts
  return {
    provider,
    baseURL,
    model,
    apiKey,
    knowledgeKey,
    knowledge,
    prompts: prompts.length ? prompts : defaultPrompts,
    promptNames: update.prompts
      ? update.prompts
          .flatMap((value, i) =>
            value.trim() ? [update.promptNames?.[i]?.trim().slice(0, 32) || ''] : []
          )
          .slice(0, 8)
      : c.promptNames,
    targetLang: update.targetLang?.trim() || c.targetLang,
  }
}

export function updateConfig(update: ConfigUpdate): AppConfig {
  const config = getConfig(update)
  const next = structuredClone(current())
  const { provider, model, baseURL, apiKey, knowledgeKey, knowledge, prompts, targetLang } = config
  const prev = next.profiles[provider]
  const slot: Slot = { model, baseURL, ref: prev?.ref, suffix: suffix(apiKey) }
  next.profiles[provider] = slot
  Object.assign(next, { provider, knowledge, prompts, promptNames: config.promptNames, targetLang })
  const changes: Parameters<typeof persist>[1] = []
  if (apiKey !== readKey(slot.ref))
    changes.push({ value: apiKey, old: slot.ref, assign: (ref) => (slot.ref = ref) })
  if (knowledgeKey !== readKey(next.knowledgeRef))
    changes.push({
      value: knowledgeKey,
      old: next.knowledgeRef,
      assign: (ref) => (next.knowledgeRef = ref),
    })
  persist(next, changes)
  return config
}

function mask(slot?: Slot): MaskedKey {
  return { apiKeySet: !!slot?.ref, apiKeyMasked: slot?.ref ? '••••' + slot.suffix : '' }
}
export function toView(): ConfigView {
  const c = current()
  const profiles: ConfigView['profiles'] = {}
  for (const id of providerIds) {
    const slot = c.profiles[id]
    if (slot) profiles[id] = { model: slot.model, baseURL: slot.baseURL, ...mask(slot) }
  }
  const active = c.profiles[c.provider] ?? providers[c.provider]
  return {
    provider: c.provider,
    baseURL: active.baseURL,
    model: active.model,
    ...mask(c.profiles[c.provider]),
    profiles,
    targetLang: c.targetLang,
    prompts: c.prompts,
    promptNames: c.promptNames,
    knowledge: c.knowledge,
    knowledgeKeySet: !!c.knowledgeRef,
  }
}
