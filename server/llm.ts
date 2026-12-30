import { getConfig, isLocal } from './config'
import type { AnswerStats, AppConfig } from '../src/shared/types'

export class LLMError extends Error {
  status: number
  constructor(message: string, status = 502) {
    super(message)
    this.status = status
  }
}

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

export interface LLMMessage {
  role: 'system' | 'user' | 'assistant'
  content: string | ContentPart[]
}

export interface ChatOptions {
  maxTokens?: number
  temperature?: number
  timeoutMs?: number
  signal?: AbortSignal
  onDelta?: (delta: string) => void
  config?: AppConfig
  onMetadata?: (meta: Pick<AnswerStats, 'reportedModel' | 'usage'>) => void
}

export function imagePart(dataUrl: string): ContentPart {
  return { type: 'image_url', image_url: { url: dataUrl } }
}

function contentText(value: unknown): string {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return ''
  return value.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('')
}

interface CompletionMetadata {
  model?: unknown
  usage?: Record<string, unknown> | null
}

// Some providers send usage separately, after finish_reason with choices: [].
function collectMetadata(data: CompletionMetadata, report: ChatOptions['onMetadata']): void {
  if (!report) return
  if (typeof data.model === 'string' && data.model.trim()) report({ reportedModel: data.model.trim() })
  if (!data.usage) return
  const count = (n: unknown) =>
    typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : undefined
  const input = count(data.usage.prompt_tokens) ?? count(data.usage.input_tokens)
  const output = count(data.usage.completion_tokens) ?? count(data.usage.output_tokens)
  const total =
    count(data.usage.total_tokens) ??
    (input !== undefined && output !== undefined ? input + output : undefined)
  if (input !== undefined || output !== undefined || total !== undefined)
    report({ usage: { input, output, total } })
}

async function streamText(
  res: Response,
  delta: (text: string) => void,
  report: ChatOptions['onMetadata']
): Promise<string> {
  if (!res.body) throw new LLMError('没有收到数据流')
  const decoder = new TextDecoder()
  let pending = '',
    output = '',
    finished = false
  function parse(line: string): boolean {
    if (!line.startsWith('data:')) return false
    const raw = line.slice(5).trim()
    if (raw === '[DONE]') return true
    if (!raw) return false
    const data = JSON.parse(raw)
    if (data.error) throw new LLMError('模型生成中断，请重试')
    collectMetadata(data, report)
    const choice = data.choices?.[0]
    if (choice?.finish_reason) finished = true
    const text = contentText(choice?.delta?.content)
    if (text) {
      output += text
      delta(text)
    }
    return false
  }
  for await (const bytes of res.body) {
    pending += decoder.decode(bytes, { stream: true })
    const lines = pending.split('\n')
    pending = lines.pop()!
    for (const line of lines) if (parse(line)) return output
  }
  if (!parse(pending + decoder.decode()) && !finished) throw new LLMError('模型数据流意外中断，请重试')
  return output
}

export async function chat(messages: LLMMessage[], opts: ChatOptions = {}): Promise<string> {
  const config = opts.config ?? getConfig()
  const { apiKey, model, baseURL } = config
  if (!apiKey && !isLocal(new URL(baseURL).hostname)) throw new LLMError('请先在主窗口设置 API Key', 400)
  if (apiKey.startsWith('sk-sp-') || new URL(baseURL).hostname.startsWith('token-plan.')) {
    throw new LLMError('百炼 Token Plan 不支持自建后端，请使用普通模型 API Key 和对应地址', 400)
  }
  const timeout = AbortSignal.timeout(opts.timeoutMs ?? 90000)
  try {
    const res = await fetch(baseURL + '/chat/completions', {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: 'Bearer ' + apiKey } : {}),
      },
      body: JSON.stringify({
        model,
        messages,
        max_tokens: opts.maxTokens,
        temperature: opts.temperature,
        stream: opts.onDelta ? true : undefined,
        // Only opt in on endpoints known to support the OpenAI extension.
        stream_options:
          opts.onDelta &&
          opts.onMetadata &&
          ['api.openai.com', 'api.siliconflow.cn', 'dashscope.aliyuncs.com'].includes(
            new URL(baseURL).hostname
          )
            ? { include_usage: true }
            : undefined,
      }),
      signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
    })
    if (!res.ok) {
      await res.body?.cancel()
      const reasons: Record<number, string> = {
        400: '请检查模型是否支持图片输入及请求参数',
        401: 'API Key 无效或与地址不匹配',
        403: '无访问权限',
        404: '请检查 Base URL 和模型名',
        413: '图片过大，请缩小选区',
        429: '请求频繁或额度不足',
      }
      throw new LLMError(
        '模型服务 ' + res.status + ' · ' + (reasons[res.status] ?? '请求失败'),
        res.status
      )
    }
    let result: string
    if (opts.onDelta && res.headers.get('content-type')?.includes('text/event-stream')) {
      result = await streamText(res, opts.onDelta, opts.onMetadata)
    } else {
      const data = (await res.json()) as CompletionMetadata & {
        choices?: Array<{ message?: { content?: unknown } }>
      }
      collectMetadata(data, opts.onMetadata)
      result = contentText(data.choices?.[0]?.message?.content)
      if (result) opts.onDelta?.(result)
    }
    if (!result.trim()) throw new LLMError('模型没有返回文本，请更换模型或重试')
    return result.trim()
  } catch (err) {
    if (err instanceof LLMError) throw err
    if (timeout.aborted) throw new LLMError('模型请求超时', 504)
    if (err instanceof SyntaxError) throw new LLMError('无法解析模型返回的数据')
    throw new LLMError('无法连接模型服务，请检查接口地址和网络')
  }
}
