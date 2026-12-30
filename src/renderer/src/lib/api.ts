import type {
  AskRequest,
  AskResponse,
  ConfigUpdate,
  ConfigView,
  OcrResult,
  TranslateEngine,
  TranslateResponse,
} from '../../../shared/types'

export class ApiError extends Error {}

async function send(
  path: string,
  body?: unknown,
  method = body ? 'POST' : 'GET',
  signal?: AbortSignal
): Promise<Response> {
  let res
  try {
    res = await fetch('http://127.0.0.1:3789/api/' + path, {
      method,
      signal,
      body: JSON.stringify(body),
      headers: {
        'Content-Type': 'application/json',
        'X-SnapMind-Session': await window.api.session(),
        Accept: path === 'ask' ? 'application/x-ndjson' : 'application/json',
      },
    })
  } catch {
    throw new ApiError('本地服务未连接，请检查 npm run dev:server')
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new ApiError(data.error ?? '请求失败 · HTTP ' + res.status)
  }
  return res
}

async function request<T>(path: string, body?: unknown, method?: string): Promise<T> {
  return (await send(path, body, method)).json()
}
async function ask(
  body: AskRequest,
  signal: AbortSignal,
  onDelta: (s: string) => void
): Promise<AskResponse> {
  const reader = (await send('ask', body, 'POST', signal))
    .body!.pipeThrough(new TextDecoderStream())
    .getReader()
  let pending = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) throw new ApiError('回答中断，请重试')
    pending += value
    const lines = pending.split('\n')
    pending = lines.pop()!
    for (const line of lines) {
      const event = JSON.parse(line)
      if (event.error) throw new ApiError(event.error)
      if (event.result) return event.result
      if (event.delta) onDelta(event.delta)
    }
  }
}
async function test(config: ConfigUpdate): Promise<void> {
  // No user screenshot or expected answer is included in the prompt.
  const code = String(Math.floor(Math.random() * 9000) + 1000)
  const canvas = document.createElement('canvas')
  canvas.width = 288
  canvas.height = 128
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 288, 128)
  ctx.fillStyle = 'black'
  ctx.font = 'bold 72px monospace'
  ctx.textAlign = 'center'
  ctx.fillText(code, 144, 88)
  const { result } = await request<{ result: string }>('test', { config, image: canvas.toDataURL() })
  if (result.replace(/\s/g, '') !== code)
    throw new ApiError('连接成功，但未正确读出测试图数字，请检查视觉能力')
}

export const api = {
  getConfig: (): Promise<ConfigView> => request('config'),
  putConfig: (update: ConfigUpdate): Promise<ConfigView> => request('config', update, 'PUT'),
  ocr: (image: string): Promise<OcrResult> => request('ocr', { image }),
  translate: (
    image: string,
    targetLang?: string,
    engine?: TranslateEngine,
    overlay?: boolean
  ): Promise<TranslateResponse> => request('translate', { image, targetLang, engine, overlay }),
  ask,
  test,
}
