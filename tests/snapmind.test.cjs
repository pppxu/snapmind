const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const express = require('express')
const { once } = require('node:events')

// Isolate config, secrets and network. Only the loopback Express test server is real.
const root = process.cwd()
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'snapmind-test-'))
const dir = path.join(temp, 'server/data')
const file = path.join(dir, 'config.json')
fs.mkdirSync(dir, { recursive: true })
fs.writeFileSync(
  file,
  JSON.stringify({
    baseURL: 'https://api.openai.com/v1',
    apiKey: 'example-sensitive-key',
    model: 'old',
  })
)
const fetchReal = global.fetch
const secrets = new Map()
const calls = []
require('../server/keychain.ts')
require('../server/localEngine.ts')
const { displacement } = require('../src/renderer/src/lib/stitch.ts')
let server, base
test.before(async () => {
  process.chdir(temp)
  // Replace native boundaries before the handlers are loaded.
  const fake = (module, patch) => {
    const cached = require.cache[require.resolve(module)]
    cached.exports = { ...cached.exports, ...patch }
  }
  fake('../server/keychain.ts', {
    keychain(action, id, value) {
      if (action === 'add') secrets.set(id, value)
      if (action === 'delete') secrets.delete(id)
      return secrets.get(id)
    },
  })
  fake('../server/localEngine.ts', {
    localOCR: async () => ({
      text: '采购订单',
      blocks: [{ text: '采购订单', x: 0, y: 0, w: 1, h: 1 }],
    }),
  })
  global.fetch = async (url, opts) => {
    const body = JSON.parse(opts.body)
    calls.push({ url, body, auth: opts.headers.Authorization })
    if (url.endsWith('/retrieve'))
      return Response.json({
        records: [{ segment: { id: '1', document: { name: '合同' }, content: '条款' }, score: 1 }],
      })
    if (url.endsWith('/retrieval'))
      return Response.json({
        data: { chunks: [{ id: '2', document_keyword: '制度', content: '规范', similarity: 0.9 }] },
      })
    if (body.model === 'snapshot') {
      return Response.json({
        model: 'snapshot-rev-7',
        choices: [{ message: { content: 'ok' } }],
        usage: { prompt_tokens: 120, completion_tokens: 0 },
      })
    }
    if (body.model === 'bad')
      return Response.json({ error: { message: 'example-sensitive-key' } }, { status: 401 })
    if (body.stream && body.model !== 'legacy') {
      const encoder = new TextEncoder()
      const bytes = encoder.encode(
        'data: {"choices":[{"delta":{"content":"你"}}]}\r\n\r\ndata: {"choices":[{"delta":{"content":"好"},"finish_reason":"stop"}]}\n\n' +
          (body.model === 'old'
            ? 'data: {"choices":[],"model":"old-v2","usage":{"prompt_tokens":121,"completion_tokens":2,"total_tokens":123}}\n\n'
            : '') +
          'data: [DONE]\n\n'
      )
      const stream = new ReadableStream({
        start(c) {
          for (const byte of bytes) c.enqueue(Uint8Array.of(byte))
          c.close()
        },
      })
      return new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } })
    }
    return Response.json({
      choices: [{ message: { content: body.model === 'overlay' ? '["Order"]' : '1234' } }],
    })
  }
  const app = express()
  app.use(express.json())
  app.use('/api', require('../server/routes.ts').default)
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = 'http://127.0.0.1:' + server.address().port + '/api/'
})
test.after(() => {
  global.fetch = fetchReal
  server?.close()
  process.chdir(root)
  fs.rmSync(temp, { recursive: true, force: true })
})
async function request(route, body, stream = false) {
  const res = await fetchReal(base + route, {
    method: !body ? 'GET' : route === 'config' ? 'PUT' : 'POST',
    body: JSON.stringify(body),
    headers: {
      'Content-Type': 'application/json',
      Accept: stream ? 'application/x-ndjson' : 'application/json',
    },
  })
  const data = await res.text()
  assert.ok(!data.includes('example-sensitive-key'))
  if (stream && res.ok)
    return data
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
  return JSON.parse(data)
}
const image = 'data:image/png;base64,TEST'
test('legacy migration, isolated profiles and no stored plaintext', async () => {
  const first = await request('config')
  assert.equal(first.apiKeySet, true)
  assert.equal(secrets.size, 1)
  assert.ok(!fs.readFileSync(file, 'utf8').includes('example-sensitive-key'))
  assert.equal((await request('config', { provider: 'ollama' })).apiKeySet, false)
  assert.equal((await request('config', { provider: 'openai' })).model, 'old')
})
test('unsaved vision test uses only the selected endpoint and key', async () => {
  assert.equal((await request('test', { config: { model: 'new' }, image })).result, '1234')
  assert.equal(calls.at(-1).auth, 'Bearer example-sensitive-key')
  assert.equal(calls.at(-1).body.messages[0].content[1].image_url.url, image)
  const n = calls.length
  assert.match(
    (await request('test', { config: { baseURL: 'https://other.example/v1' }, image })).error,
    /API Key/
  )
  assert.match(
    (await request('test', { config: { apiKey: 'sk-sp-placeholder' }, image })).error,
    /Token Plan/
  )
  assert.equal(calls.length, n)
  assert.equal((await request('config')).model, 'old')
  assert.match((await request('test', { config: { model: 'bad' }, image })).error, /401/)
})
test('per-turn model override uses the saved credential and preserves defaults and history', async () => {
  const view = await request('config')
  const selection = { provider: view.provider, baseURL: view.baseURL, model: 'snapshot' }
  const first = await request('ask', { image, question: 'model?', selection }, true)
  const { stats } = first.at(-1).result
  assert.equal(stats.requestedModel, 'snapshot')
  assert.equal(stats.reportedModel, 'snapshot-rev-7')
  assert.deepEqual(stats.usage, { input: 120, output: 0, total: 120 })
  assert.equal(calls.at(-1).body.model, 'snapshot')
  assert.equal(calls.at(-1).auth, 'Bearer example-sensitive-key')
  assert.equal((await request('config')).model, view.model)
  const local = await request(
    'ask',
    {
      image,
      question: 'again',
      selection: {
        provider: 'ollama',
        baseURL: view.profiles.ollama.baseURL,
        model: 'local-model',
      },
      history: [{ role: 'assistant', content: 'ok', stats }],
    },
    true
  )
  assert.equal(local.at(-1).result.stats.provider, 'ollama')
  assert.equal(local.at(-1).result.stats.usage, undefined)
  assert.equal(local.at(-1).result.stats.reportedModel, undefined)
  assert.equal(calls.at(-1).auth, undefined)
  assert.deepEqual(calls.at(-1).body.messages[1], { role: 'assistant', content: 'ok' })
  assert.equal((await request('config')).provider, view.provider)
})
test('rejected stale or unknown model targets never receive a screenshot', async () => {
  const n = calls.length
  for (const selection of [
    { provider: 'openai', model: 'changed', baseURL: 'https://other.example/v1' },
    { provider: 'custom', model: 'x', baseURL: 'https://not.saved.example' },
    { provider: 'openai', model: '  ', baseURL: 'https://api.openai.com/v1' },
  ]) {
    assert.ok((await request('ask', { image, selection, question: 'what?' }, true)).error)
  }
  assert.equal(calls.length, n)
})
test('knowledge retrieval uses OCR and sends exactly one image across fragmented SSE', async () => {
  await request('config', {
    knowledge: { enabled: true, docsDir: path.join(root, 'server/data/kb') },
  })
  calls.length = 0
  const data = await request('ask', { image, question: 'what?' }, true)
  assert.deepEqual(data.slice(0, -1), [{ delta: '你' }, { delta: '好' }])
  assert.equal(data.at(-1).result.answer, '你好')
  const stats = data.at(-1).result.stats
  assert.equal(stats.reportedModel, 'old-v2')
  assert.equal(stats.requestedModel, 'old')
  assert.deepEqual(stats.usage, { input: 121, output: 2, total: 123 })
  assert.ok(stats.elapsedMs >= stats.firstTextMs && stats.firstTextMs >= 0)
  assert.equal(calls[0].body.stream_options.include_usage, true)
  assert.ok(data.at(-1).result.sources.length)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].body.messages.at(-1).content[1].image_url.url, image)
})
test('Dify and RAGFlow receive OCR text with their own credential, JSON fallback works', async () => {
  for (const provider of ['dify', 'ragflow']) {
    await request('config', {
      model: 'legacy',
      knowledge: { enabled: true, provider, baseURL: 'https://kb.example/v1', dataset: 'test' },
      knowledgeKey: 'separate-key',
    })
    calls.length = 0
    const data = await request('ask', { image, question: 'read' }, true)
    assert.equal(calls.length, 2)
    assert.equal(calls[0].auth, 'Bearer separate-key')
    assert.match(JSON.stringify(calls[0].body), /采购订单/)
    assert.ok(!JSON.stringify(calls[0].body).includes('base64'))
    assert.equal(data.at(-1).result.sources[0].source, provider)
    assert.equal(data.at(-1).result.answer, '1234')
  }
})
test('personal questions send only reviewed text and skip configured remote knowledge', async () => {
  await request('config', {
    knowledge: {
      enabled: true,
      provider: 'dify',
      baseURL: 'https://kb.example/v1',
      dataset: 'test',
    },
    knowledgeKey: 'separate-key',
  })
  const view = await request('config')
  const selection = { provider: view.provider, baseURL: view.baseURL, model: 'snapshot' }
  const library = [
    { label: '摘录', content: '预览确认的摘录', title: 'private title', url: 'private link' },
  ]
  const body = { question: '内容是什么', selection, library }
  calls.length = 0
  const result = await request('ask', body, true)
  assert.equal(result.at(-1).result.usedKnowledge, true)
  assert.equal(calls.length, 1)
  assert.ok(calls[0].url.endsWith('/chat/completions'))
  const messages = calls[0].body.messages
  assert.equal(messages.length, 2)
  assert.equal(messages[0].role, 'system')
  assert.ok(!messages[0].content.includes('预览确认'))
  assert.deepEqual(JSON.parse(messages[1].content), {
    question: body.question,
    materials: [{ number: 1, label: '摘录', content: '预览确认的摘录' }],
  })
  for (const patch of [
    { image },
    { history: [] },
    { library: [] },
    { library: null },
    { library: [{ label: 'a', content: ' ' }] },
  ]) {
    assert.ok((await request('ask', { ...body, ...patch })).error)
  }
  assert.equal(calls.length, 1)
})
test('overlay sends only OCR lines, clearing removes secrets', async () => {
  await request('config', {
    model: 'overlay',
    knowledge: { enabled: false, provider: 'local-docs' },
  })
  const result = await request('translate', { image, overlay: true })
  assert.equal(result.blocks[0].translation, 'Order')
  assert.ok(!JSON.stringify(calls.at(-1).body).includes('base64'))
  await request('config', { clearApiKey: true })
  assert.equal(secrets.size, 0)
})
test('stitch rejects duplicate and blank screens and finds accurate overlap', () => {
  const w = 48,
    h = 400
  const rows = new Uint8ClampedArray(w * h * 8)
  for (let i = 0; i < rows.length; i++) rows[i] = ((i * 7) ^ Math.floor(i / 277)) % 251
  const sample = (start) => rows.slice(start * w * 4, (start + h) * w * 4)
  assert.equal(displacement(sample(0), sample(173), w, h), 173)
  assert.equal(displacement(sample(0), sample(0), w, h), 0)
  rows.fill(0)
  assert.equal(displacement(sample(0), sample(173), w, h), 0)
})

test('selection and command generation are text-only and isolated from external retrieval', async () => {
  const view = await request('config', {
    model: 'snapshot',
    apiKey: 'test-model-key',
    prompts: ['翻译', '总结'],
    promptNames: ['我的翻译', '我的总结'],
    knowledge: {
      enabled: true,
      provider: 'dify',
      baseURL: 'https://kb.example/v1',
      dataset: 'test',
    },
    knowledgeKey: 'independent-key',
  })
  assert.deepEqual(view.promptNames, ['我的翻译', '我的总结'])
  const selection = { provider: view.provider, baseURL: view.baseURL, model: view.model }
  const body = { contextText: '选中的客户邮件', question: '总结', selection }
  calls.length = 0
  const result = await request('ask', body)
  assert.equal(result.usedKnowledge, false)
  assert.equal(calls.length, 1)
  assert.deepEqual(JSON.parse(calls[0].body.messages.at(-1).content), {
    original: body.contextText,
    question: body.question,
  })
  for (const extra of [{ image }, { library: [] }, { contextText: '' }, { composeCommand: true }]) {
    assert.ok((await request('ask', { ...body, ...extra })).error)
  }
  await request('ask', { composeCommand: true, question: '生成测试指令', selection })
  assert.equal(calls.length, 2)
  assert.equal(calls[1].body.messages.at(-1).content, '生成测试指令')
})
