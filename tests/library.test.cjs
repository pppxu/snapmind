const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { randomUUID } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const { LibraryStore } = require('../src/main/libraryStore.ts')

const png = Buffer.from('final pixels')
const search = (store, query = '', opts = {}) =>
  store.list({ query, page: 0, tag: '', untagged: false, ...opts })

function fixture(t, recognize = async () => ({ text: '' })) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'snapmind-collection-'))
  const open = () => new LibraryStore(dir, recognize, () => {})
  let store = open()
  t.after(async () => {
    await store.idle()
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  return {
    dir,
    store,
    async restart(beforeOpen) {
      await store.idle()
      store.close()
      beforeOpen?.(dir)
      store = open()
      return store
    },
  }
}

test('same capture is saved once, independent of transient history and later screenshots', async (t) => {
  let calls = 0
  const f = fixture(t, async (image) => {
    assert.equal(image, 'data:image/png;base64,' + png.toString('base64'))
    calls++
    return { text: '收货异常处理\n数量差异超过 ±2%\nWMS PO-1048' }
  })
  const [a, b] = await Promise.all([
    f.store.add('one', png, 'thumb'),
    f.store.add('one', png, 'thumb'),
  ])
  assert.equal(a, b)
  await f.store.idle()
  assert.equal(calls, 1)
  assert.equal(f.store.get(a).title, '收货异常处理')
  f.store.edit(a, { title: '验收', note: '月底对账', tags: ['仓储', '采购', '仓储'] })
  assert.equal(await f.store.add('one', png, 'thumb'), a)
  assert.notEqual(await f.store.add('two', png, 'thumb'), a)
  const db = await f.restart()
  assert.equal(db.find('one'), a)
  assert.deepEqual(await db.png(a), png)
  assert.equal(search(db).total, 2)
  assert.equal(search(db, '', { untagged: true }).total, 1)
  assert.deepEqual(search(db).tags, ['仓储', '采购'])
  for (const term of ['验收', '差', '差异', '月底', '采购', 'po-1048', '%', 'wMs']) {
    const hit = search(db, term, { tag: '仓储' })
    assert.equal(hit.total, 1)
    assert.equal(hit.items[0].id, a)
  }
  assert.equal(search(db, '_').total, 0)
  const output = await db.exportTo(a, f.dir)
  await db.remove(a)
  assert.equal(search(db, '月底').total, 0)
  assert.equal(db.find('one'), undefined)
  await assert.rejects(db.png(a))
  await assert.rejects(db.png('../library.sqlite'))
  assert.equal(fs.existsSync(join(f.dir, a + '.png')), false)
  assert.deepEqual(fs.readFileSync(join(output, 'image.png')), png)
  const md = fs.readFileSync(join(output, 'index.md'), 'utf8')
  for (const term of ['验收', '月底对账', '仓储', 'PO-1048', './image.png'])
    assert.ok(md.includes(term))
})

test('failed OCR can be retried, manual edits survive pending work and deletion wins', async (t) => {
  let tries = 0
  const { store } = fixture(t, async () => {
    if (++tries === 1) throw Error('offline')
    return { text: '自动标题' }
  })
  const id = await store.add('one', png, 'thumb')
  await store.idle()
  assert.equal(store.get(id).status, 'failed')
  store.retry(id)
  store.edit(id, { title: '手动标题', note: '备注', tags: [] })
  await store.idle()
  assert.equal(store.get(id).title, '手动标题')
  assert.equal(store.get(id).text, '自动标题')
  assert.equal(store.get(id).note, '备注')
  store.retry(id)
  await store.remove(id)
  await store.idle()
  assert.equal(search(store).total, 0)
})

test('restart resumes pending recognition and cleans interrupted file operations', async (t) => {
  let runs = 0
  const f = fixture(t, async () => ({ text: ++runs === 1 ? '' : '已恢复' }))
  const id = await f.store.add('one', png, 'thumb')
  await f.store.idle()
  assert.match(f.store.get(id).title, /截图/)
  const orphan = randomUUID()
  const db = await f.restart((dir) => {
    const raw = new DatabaseSync(join(dir, 'library.sqlite'))
    raw.exec("UPDATE entries SET status='pending'")
    raw.prepare('INSERT INTO pending_files(id) VALUES(?)').run(orphan)
    raw.close()
    for (const ext of ['.tmp', '.png']) fs.writeFileSync(join(dir, orphan + ext), png)
  })
  await db.idle()
  assert.equal(db.get(id).text, '已恢复')
  assert.equal(
    fs.readdirSync(f.dir).some((name) => name.includes(orphan)),
    false
  )
})

test('search orders title, tag, note and OCR matches ahead of pagination', async (t) => {
  const { store } = fixture(t, async () => ({ text: '示例\n匹配' }))
  for (let i = 0; i < 23; i++) {
    const id = await store.add(String(i), png, 'thumb')
    if (i === 0) store.edit(id, { title: '匹配', tags: [], note: '' })
    if (i === 1) store.edit(id, { tags: ['匹配'], note: '' })
    if (i === 2) store.edit(id, { tags: [], note: '匹配' })
  }
  await store.idle()
  const page = search(store, '匹配')
  assert.equal(page.total, 23)
  assert.equal(page.items.length, 20)
  assert.deepEqual(
    page.items.slice(0, 3).map((v) => v.id),
    ['0', '1', '2'].map((k) => store.find(k))
  )
  assert.equal(search(store, '匹配', { page: 1 }).items.length, 3)
  store.edit(store.find('2'), { tags: [], note: '新备注' })
  assert.equal(search(store, '新备注').total, 1)
  assert.equal(search(store, '匹配').items[2].snippet, '示例 匹配')
})

test('a failed save is retryable and does not leave an incomplete item', async (t) => {
  const { dir, store } = fixture(t)
  const db = new DatabaseSync(join(dir, 'library.sqlite'))
  db.exec(
    "CREATE TRIGGER simulate_full BEFORE INSERT ON entries BEGIN SELECT RAISE(ABORT,'write failed'); END;"
  )
  await assert.rejects(store.add('one', png, 'thumb'), /write failed/)
  assert.equal(search(store).total, 0)
  assert.equal(
    fs.readdirSync(dir).some((name) => /\.(tmp|png)$/.test(name)),
    false
  )
  db.exec('DROP TRIGGER simulate_full')
  db.close()
  await store.add('one', png, 'thumb')
  assert.equal(search(store).total, 1)
})

const { preview, fragments } = require('../src/main/librarySearch.ts')

test('notes, bookmarks and excerpts persist, search by URL, edit, export without image', async (t) => {
  const f = fixture(t)
  const id = f.store.create({
    title: '',
    tags: ['设计'],
    url: 'https://example.org/reading',
    text: '',
  })
  assert.equal(search(f.store, 'reading').items[0].onlyLink, true)
  assert.equal(fragments(f.store.get(id)).length, 0)
  assert.throws(() =>
    f.store.create({ title: '', tags: [], url: 'javascript:alert(1)', text: '标题' })
  )
  f.store.edit(id, {
    note: '',
    tags: ['设计'],
    body: { text: '打开下拉框检查边界', url: 'https://example.org/reading' },
  })
  const db = await f.restart()
  assert.equal(search(db, '下拉框').items[0].id, id)
  const dir = await db.exportTo(id, f.dir)
  assert.deepEqual(fs.readdirSync(dir), ['index.md'])
  assert.match(fs.readFileSync(join(dir, 'index.md'), 'utf8'), /example.org\/reading/)
  await db.remove(id)
  assert.equal(search(db).total, 0)
})

test('same screenshot holds corrections, translations and individual answers, retrieval excludes AI and unrelated items', async (t) => {
  const f = fixture(t, async () => ({ text: 'wrong-ocr' }))
  const id = await f.store.add('one', png, 'thumb')
  await f.store.idle()
  f.store.attach(id, { kind: 'ocr', text: 'old correction' })
  f.store.attach(id, { kind: 'ocr', text: 'corrected text' })
  f.store.attach(id, {
    kind: 'translate',
    text: '翻译结果',
    original: 'wrong-ocr',
    engine: 'local',
    language: '简体中文',
  })
  const part = {
    kind: 'ask',
    question: '问题甲',
    text: 'AI-only',
    model: 'demo',
    sources: ['本地文件'],
  }
  f.store.attach(id, part)
  f.store.attach(id, part)
  f.store.edit(id, { tags: ['归档'], note: '个人说明' })
  const other = f.store.create({
    text: 'secret-unselected',
    tags: ['其他'],
    url: '',
    title: '秘密',
  })
  const db = await f.restart()
  assert.equal(db.get(id).parts.length, 3)
  assert.equal(search(db, 'old correction').total, 0)
  for (const word of ['问题甲', 'AI-only', '本地文件', '翻译结果', 'corrected'])
    assert.equal(search(db, word).items[0].id, id)
  const scope = db.scoped({ tag: '归档' })
  assert.deepEqual(
    scope.map((r) => r.id),
    [id]
  )
  assert.deepEqual(
    db.scoped({ ids: [other] }).map((r) => r.id),
    [other]
  )
  const result = await preview(scope, '翻译', async () => {
    throw Error('model unavailable')
  })
  assert.equal(result.semantic, false)
  assert.equal(result.items[0].content, '翻译结果')
  assert.doesNotMatch(JSON.stringify(result), /wrong-ocr|secret-unselected|AI-only/)
  assert.ok(result.items.some((p) => p.label === '个人备注'))
  const output = await db.exportTo(id, f.dir)
  const md = fs.readFileSync(join(output, 'index.md'), 'utf8')
  for (const term of ['corrected text', '翻译结果', '本地文件', 'AI-only', '问题甲'])
    assert.ok(md.includes(term))
})

test('semantic ordering, long excerpt boundaries and stable references', async (t) => {
  const { store } = fixture(t)
  const text = '甲'.repeat(799) + '🌻' + '乙'.repeat(12000)
  const id = store.create({ title: '文档', text, url: '', tags: [] })
  const pieces = fragments(store.get(id))
  assert.equal(pieces.map((p) => p.content).join(''), text)
  const result = await preview([store.get(id)], '向日葵', async (_, parts) =>
    parts.map((s) => (s.includes('🌻') ? 1 : 0))
  )
  assert.equal(result.items.length, 12)
  assert.equal(result.items[0].id, pieces[1].id)
  assert.equal(result.semantic, true)
})

test('upgrade keeps first-release screenshot, tags and manual title across background OCR', async (t) => {
  const f = fixture(t, async () => ({ text: 'automatic OCR' }))
  const id = randomUUID()
  const db = await f.restart((dir) => {
    const raw = new DatabaseSync(join(dir, 'library.sqlite'))
    raw.exec(`DROP TABLE entries;
      CREATE TABLE entries(id TEXT PRIMARY KEY,source TEXT UNIQUE,created INTEGER,title TEXT,
        customTitle INTEGER,tags TEXT,note TEXT,thumb TEXT,text TEXT,status TEXT);`)
    raw
      .prepare('INSERT INTO entries VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(id, 'legacy', 100, '手改标题', 1, '["旧标签"]', '旧备注', 'old thumb', '', 'pending')
    raw.close()
    fs.writeFileSync(join(dir, id + '.png'), png)
  })
  db.attach(id, { kind: 'ocr', text: '用户校对' })
  await db.idle()
  const entry = db.get(id)
  assert.equal(entry.kind, 'image')
  assert.equal(entry.title, '手改标题')
  assert.equal(entry.note, '旧备注')
  assert.deepEqual(entry.tags, ['旧标签'])
  assert.equal(fragments(entry)[0].content, '用户校对')
  assert.deepEqual(await db.png(id), png)
})

test('text sources retain selected answers separately from their original passages', async (t) => {
  const { store } = fixture(t)
  const draft = { text: '选中的段落', title: '', url: '', tags: [] }
  const id = store.create(draft, 'selection')
  store.attach(id, { kind: 'ask', question: '概括', text: '摘要内容', model: 'test', sources: [] })
  assert.equal(store.create(draft, 'selection'), id)
  assert.equal(store.get(id).parts[0].text, '摘要内容')
  assert.equal(search(store, '摘要内容').total, 1)
  assert.deepEqual(
    require('../src/main/librarySearch.ts')
      .fragments(store.get(id))
      .map((f) => f.content),
    ['选中的段落']
  )
})

test('opt-in clip and session storage, independent expiry, count and permanent exclusions', (t) => {
  const { WorkspaceStore } = require('../src/main/workspaceStore.ts')
  const dir = fs.mkdtempSync(join(tmpdir(), 'snapmind-records-'))
  const path = join(dir, 'workspace.sqlite')
  let store = new WorkspaceStore(path)
  t.after(() => {
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const clip = (text) => store.addClip(text, '', '', 'Notes')
  const chat = (id, kept = false) =>
    store.saveChat(
      {
        mode: 'ask',
        historyId: id,
        text: '原文',
        image: '',
        kept,
        messages: [
          { role: 'user', content: '问' },
          { role: 'assistant', content: '答' },
        ],
      },
      ''
    )
  assert.equal(clip('off'), undefined)
  chat('off')
  assert.equal(store.get('chat', 'off'), undefined)
  chat('permanent', true)
  store.save({
    ...store.settings,
    sessions: true,
    clipboard: true,
    clipLimit: 2,
    chatLimit: 1,
    clipDays: 1,
    chatDays: 3,
  })
  clip('one')
  clip('two')
  const id = clip('three')
  assert.equal(clip('three'), undefined)
  chat('first')
  chat('last')
  store.close()
  store = new WorkspaceStore(path)
  assert.equal(store.get('clip', id).text, 'three')
  assert.equal(store.list('clip', '', 10).length, 2)
  assert.equal(store.list('clip', 'one', 10).length, 0)
  assert.equal(store.list('chat', '答', 10).length, 2)
  assert.equal(store.get('chat', 'first'), undefined)
  assert.equal(store.get('chat', 'last').messages.length, 2)
  assert.throws(() => store.save({ ...store.settings, clipDays: 0 }))
  store.prune(store.settings, Date.now() + 86400000 * 2)
  assert.equal(store.list('clip', '', 10).length, 0)
  assert.ok(store.get('chat', 'last'))
  store.prune(store.settings, Date.now() + 86400000 * 4)
  assert.equal(store.get('chat', 'last'), undefined)
  store.remove('chat', '')
  assert.ok(store.get('chat', 'permanent').kept)
  store.keep('permanent', false)
  store.remove('chat', '')
  assert.equal(store.list('chat', '', 10).length, 0)
})
