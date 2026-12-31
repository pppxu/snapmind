import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, rmSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  LIBRARY_PAGE_SIZE,
  type LibraryEdit,
  type LibraryDraft,
  type LibraryPart,
  type LibraryScope,
  type LibraryEntry,
  type LibraryPage,
  type LibraryQuery,
} from '../shared/types'

import { semanticHits } from './librarySearch'
import { partLabel, partText, validSource } from '../shared/library'

function validateBody(text: string, url: string) {
  if ((!text.trim() && !url) || text.length > 200000 || !validSource(url))
    throw new Error('请检查正文和来源网址')
}
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const imageUrl = (png: Buffer) => 'data:image/png;base64,' + png.toString('base64')

function snippet(text: string, query: string): string {
  const start = Math.max(0, text.toLowerCase().indexOf(query) - 18)
  return (start ? '…' : '') + text.slice(start, start + 100).replace(/\s+/g, ' ')
}

// Store only the final flattened selection. History IDs deduplicate clicks, never supply file names.
export class LibraryStore {
  private db: DatabaseSync
  private writing = new Map<string, Promise<string>>()
  private running?: Promise<void>

  constructor(
    private dir: string,
    private recognize: (image: string) => Promise<{ text: string }>,
    private changed: (updatedId?: string) => void
  ) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(join(dir, 'library.sqlite'))
    this.db.exec(`
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS entries (
        id TEXT PRIMARY KEY, source TEXT UNIQUE NOT NULL, created INTEGER NOT NULL,
        title TEXT NOT NULL, customTitle INTEGER NOT NULL DEFAULT 0,
        tags TEXT NOT NULL DEFAULT '[]', note TEXT NOT NULL DEFAULT '',
        thumb TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending'
      );
      CREATE INDEX IF NOT EXISTS created_idx ON entries(created DESC);
      CREATE TABLE IF NOT EXISTS pending_files (id TEXT PRIMARY KEY);
      CREATE TRIGGER IF NOT EXISTS finish_insert AFTER INSERT ON entries BEGIN
        DELETE FROM pending_files WHERE id=NEW.id;
      END;
      CREATE TRIGGER IF NOT EXISTS begin_delete AFTER DELETE ON entries BEGIN
        INSERT INTO pending_files(id) VALUES(OLD.id);
      END;
    `)
    // Upgrade first-release databases atomically. Existing rows are screenshots.
    if (!this.db.prepare("SELECT 1 FROM pragma_table_info('entries') WHERE name='kind'").get()) {
      this.db.exec(`BEGIN;
        ALTER TABLE entries ADD COLUMN kind TEXT NOT NULL DEFAULT 'image';
        ALTER TABLE entries ADD COLUMN url TEXT NOT NULL DEFAULT '';
        ALTER TABLE entries ADD COLUMN parts TEXT NOT NULL DEFAULT '[]';
        ALTER TABLE entries ADD COLUMN extra TEXT NOT NULL DEFAULT '';
        COMMIT;`)
    }
    // Only clean files known to be part of an interrupted operation. A missing
    // or restored database must never cause a scan that removes unrelated PNGs.
    for (const row of this.db
      .prepare('SELECT id FROM pending_files EXCEPT SELECT id FROM entries')
      .all()) {
      const id = String(row.id)
      if (!uuid.test(id)) continue
      try {
        for (const ext of ['.tmp', '.png']) rmSync(join(dir, id + ext), { force: true })
        this.db.prepare('DELETE FROM pending_files WHERE id=?').run(id)
      } catch {
        console.warn('[library] 未能清理残留文件，下次启动后重试')
      }
    }
    this.startQueue()
  }

  find(source: string): string | undefined {
    return this.db.prepare('SELECT id FROM entries WHERE source=?').get(source)?.id as
      | string
      | undefined
  }

  add(source: string, png: Buffer, thumb: string): Promise<string> {
    const id = this.find(source)
    if (id) return Promise.resolve(id)
    const existing = this.writing.get(source)
    if (existing) return existing
    const job = this.insert(source, png, thumb).finally(() => this.writing.delete(source))
    this.writing.set(source, job)
    return job
  }

  private async insert(source: string, png: Buffer, thumb: string): Promise<string> {
    const id = randomUUID()
    const tmp = join(this.dir, id + '.tmp')
    const file = join(this.dir, id + '.png')
    const now = new Date()
    this.db.prepare('INSERT INTO pending_files(id) VALUES(?)').run(id)
    try {
      await writeFile(tmp, png, { flag: 'wx', mode: 0o600 })
      await rename(tmp, file)
      this.db
        .prepare('INSERT INTO entries(id,source,created,title,thumb) VALUES(?,?,?,?,?)')
        .run(
          id,
          source,
          now.getTime(),
          '截图 ' + now.toLocaleString('zh-CN', { hour12: false }),
          thumb
        )
    } catch (error) {
      await Promise.all([tmp, file].map((f) => rm(f, { force: true })))
      this.db.prepare('DELETE FROM pending_files WHERE id=?').run(id)
      throw error
    }
    this.changed()
    this.startQueue()
    return id
  }

  // The rows themselves are the durable queue. Process one image at a time.
  private startQueue() {
    if (this.running) return
    this.running = this.processQueue()
      .catch((error) => console.error('[library] OCR queue:', error))
      .finally(() => {
        this.running = undefined
      })
  }

  async idle() {
    await this.running
  }

  private async processQueue() {
    const next = this.db.prepare(
      "SELECT id FROM entries WHERE status='pending' ORDER BY rowid LIMIT 1"
    )
    for (let row = next.get(); row; row = next.get()) {
      const id = String(row.id)
      try {
        const { text } = await this.recognize(imageUrl(await this.png(id)))
        const title = text.trim().split(/\r?\n/, 1)[0].slice(0, 60)
        this.db
          .prepare(
            `UPDATE entries SET text=?,status='ready',
          title=CASE WHEN customTitle=0 AND ?<>'' AND NOT EXISTS
            (SELECT 1 FROM json_each(parts) WHERE json_extract(value,'$.kind')='ocr')
            THEN ? ELSE title END WHERE id=?`
          )
          .run(text, title, title, id)
      } catch {
        this.db.prepare("UPDATE entries SET status='failed' WHERE id=?").run(id)
      }
      if (this.db.prepare('SELECT 1 FROM entries WHERE id=?').get(id)) this.changed(id)
    }
  }

  retry(id: string) {
    this.db
      .prepare(
        "UPDATE entries SET status='pending' WHERE id=? AND kind='image' AND status<>'pending'"
      )
      .run(id)
    this.changed(id)
    this.startQueue()
  }

  create(draft: LibraryDraft, source?: string) {
    if (source) {
      const existing = this.find(source)
      if (existing) return existing
    }
    const { tags } = draft
    const url = draft.url.trim(),
      text = draft.text.trim()
    validateBody(text, url)
    if (tags.join(',').length > 500 || draft.title.trim().length > 120)
      throw new Error('标题或标签过长')
    const title =
      draft.title.trim() || text.split(/\r?\n/, 1)[0].slice(0, 60) || new URL(url).hostname
    const id = randomUUID()
    this.db
      .prepare(
        `INSERT INTO entries(id,source,created,title,tags,kind,thumb,text,url,status)
      VALUES(?,?,?,?,?,'text','',?,?,'ready')`
      )
      .run(id, source ?? id, Date.now(), title, JSON.stringify([...new Set(tags)]), text, url)
    this.changed()
    return id
  }

  attach(id: string, part: LibraryPart) {
    if (!part.text.trim() || JSON.stringify(part).length > 2000000)
      throw new Error('内容为空或过长')
    const entry = this.get(id)
    const parts = entry.parts
    if (entry.kind !== 'image' && part.kind !== 'ask') throw new Error('截图不存在')
    if (part.kind === 'ocr') {
      const index = parts.findIndex((p) => p.kind === 'ocr')
      if (index < 0) parts.push(part)
      else parts[index] = part
    } else if (!parts.some((p) => JSON.stringify(p) === JSON.stringify(part))) parts.push(part)
    const extra = parts.map((p) => partLabel(p) + '\n' + partText(p)).join('\n')
    // A correction supersedes the OCR title, but never overwrites a title the user chose.
    const correctedTitle =
      part.kind === 'ocr' ? part.text.trim().split(/\r?\n/, 1)[0].slice(0, 60) : ''
    this.db
      .prepare(
        `UPDATE entries SET parts=?,extra=?,
      title=CASE WHEN customTitle=0 AND ?<>'' THEN ? ELSE title END WHERE id=?`
      )
      .run(JSON.stringify(parts), extra, correctedTitle, correctedTitle, id)
    this.changed(id)
  }

  related(id: string) {
    const current = this.get(id)
    const terms = new Set(
      current.title.toLowerCase().match(/[a-z0-9]{2,}|[\u4e00-\u9fff]{2}/g) ?? []
    )
    return this.db
      .prepare('SELECT id,title,tags FROM entries WHERE id<>? ORDER BY created DESC')
      .all(id)
      .map((r) => {
        const title = String(r.title)
        const common = (JSON.parse(String(r.tags)) as string[]).filter((tag) =>
          current.tags.includes(tag)
        )
        const score =
          common.length * 3 + [...terms].filter((t) => title.toLowerCase().includes(t)).length
        return { id: String(r.id), title, score }
      })
      .filter((r) => r.score)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
  }

  scoped(scope: LibraryScope) {
    const ids =
      'tag' in scope
        ? this.db
            .prepare(
              `SELECT id FROM entries
       WHERE EXISTS (SELECT 1 FROM json_each(tags) WHERE value=?) ORDER BY created DESC`
            )
            .all(scope.tag)
            .map((r) => String(r.id))
        : [...new Set(scope.ids)]
    return ids.map((id) => this.get(id))
  }

  get(id: string): LibraryEntry {
    const row = this.db
      .prepare(
        'SELECT id,created,title,tags,note,text,status,parts,url,kind FROM entries WHERE id=?'
      )
      .get(id)
    if (!row) throw new Error('收藏不存在')
    return {
      ...row,
      parts: JSON.parse(String(row.parts)),
      tags: JSON.parse(String(row.tags)),
    } as LibraryEntry
  }

  async png(id: string): Promise<Buffer> {
    if (!uuid.test(id) || !this.db.prepare('SELECT 1 FROM entries WHERE id=?').get(id))
      throw new Error('收藏不存在')
    return readFile(join(this.dir, id + '.png'))
  }

  private tags() {
    return this.db
      .prepare('SELECT DISTINCT value FROM entries,json_each(tags) ORDER BY value')
      .all()
      .map((r) => String(r.value))
  }

  async semanticList({ query, tag, untagged }: LibraryQuery): Promise<LibraryPage> {
    const rows = this.db
      .prepare(
        `SELECT id FROM entries WHERE
      (?=0 OR tags='[]') AND (?='' OR EXISTS(SELECT 1 FROM json_each(tags) WHERE value=?))
      ORDER BY created DESC`
      )
      .all(untagged ? 1 : 0, tag, tag)
    const entries = rows.map((r) => this.get(String(r.id)))
    const { hits, semantic } = await semanticHits(entries, query)
    const read = this.db.prepare(
      'SELECT id,kind,title,tags,thumb,status,url,created FROM entries WHERE id=?'
    )
    const items: LibraryPage['items'] = []
    for (const [id, body] of hits) {
      const row = read.get(id)
      if (row)
        items.push({
          ...row,
          tags: JSON.parse(String(row.tags)),
          snippet: snippet(body, query.toLowerCase()),
        } as LibraryPage['items'][number])
    }
    return { items, tags: this.tags(), total: items.length, semantic }
  }

  list({ query, tag, untagged, page }: LibraryQuery): LibraryPage {
    if (!Number.isSafeInteger(page) || page < 0) throw new Error('页码无效')
    const q = query.trim().toLowerCase()
    // instr treats %, _, and codes like PO-01 as literal substrings.
    const filter = `FROM entries WHERE
      ($untagged=0 OR tags='[]') AND ($tag='' OR EXISTS (SELECT 1 FROM json_each(tags) WHERE value=$tag))`
    const ranked = `WITH ranked AS (SELECT rowid AS seq, CASE
      WHEN $q='' OR instr(lower(title),$q) THEN 0
      WHEN EXISTS (SELECT 1 FROM json_each(tags) WHERE instr(lower(value),$q)) THEN 1
      WHEN instr(lower(note),$q) THEN 2
      WHEN instr(lower(text),$q) THEN 3
      WHEN instr(lower(extra),$q) THEN 4
      WHEN instr(lower(url),$q) THEN 5 END AS priority ${filter})`
    const params = { $q: q, $tag: tag, $untagged: untagged ? 1 : 0 }
    const total = Number(
      this.db
        .prepare(ranked + ' SELECT count(*) AS n FROM ranked WHERE priority IS NOT NULL')
        .get(params)?.n
    )
    const rows = this.db
      .prepare(
        ranked +
          `
      SELECT id,created,title,tags,thumb,status,priority,note,text,kind,url,extra FROM ranked
      JOIN entries ON entries.rowid=seq WHERE priority IS NOT NULL
      ORDER BY priority, created DESC, seq DESC LIMIT ? OFFSET ?`
      )
      .all(params, LIBRARY_PAGE_SIZE, page * LIBRARY_PAGE_SIZE)
    const tags = this.tags()
    const items = rows.map((row) => {
      const { note, text, priority, extra, ...rest } = row
      const body = String(
        priority === 2
          ? note
          : priority === 3
            ? text
            : priority === 4
              ? extra
              : priority === 5
                ? row.url
                : note || text || extra || row.url
      )
      return {
        ...rest,
        onlyLink: row.kind === 'text' && !text,
        tags: JSON.parse(String(row.tags)),
        snippet: snippet(body, q),
      }
    }) as LibraryPage['items']
    return { total, tags, items }
  }

  edit(id: string, edit: LibraryEdit) {
    const current = this.get(id)
    const title = edit.title?.trim() ?? current.title
    if (edit.body) {
      if (current.kind !== 'text') throw new Error('不能替换截图原文')
      validateBody(edit.body.text, edit.body.url)
    }
    const tags = [...new Set(edit.tags.map((tag) => tag.trim()).filter(Boolean))]
    if (!title || title.length > 120 || edit.note.length > 10000 || tags.join(',').length > 500)
      throw new Error('请检查标题、标签和备注长度')
    const result = this.db
      .prepare(
        `UPDATE entries SET customTitle=CASE WHEN title<>? THEN 1 ELSE customTitle END,
      title=?,tags=?,note=?,text=?,url=? WHERE id=?`
      )
      .run(
        title,
        title,
        JSON.stringify(tags),
        edit.note,
        edit.body?.text ?? current.text,
        edit.body?.url ?? current.url,
        id
      )
    if (!result.changes) throw new Error('收藏不存在')
    this.changed(id)
  }

  async remove(id: string) {
    if (!uuid.test(id)) throw new Error('无效的收藏')
    const result = this.db.prepare('DELETE FROM entries WHERE id=?').run(id)
    if (result.changes) this.changed()
    if (result.changes || this.db.prepare('SELECT 1 FROM pending_files WHERE id=?').get(id)) {
      await rm(join(this.dir, id + '.png'), { force: true })
      this.db.prepare('DELETE FROM pending_files WHERE id=?').run(id)
    }
  }

  async exportTo(id: string, parent: string): Promise<string> {
    const entry = this.get(id)
    const data = entry.kind === 'image' ? await this.png(id) : null
    const dir = join(parent, 'SnapMind-' + id.slice(0, 8) + '-' + Date.now())
    await mkdir(dir, { mode: 0o700 })
    // Keep arbitrary OCR and notes literal, including Markdown image references.
    const literal = (s: string) =>
      s
        .split(/\r\n?|\n/)
        .map((line) => '    ' + line)
        .join('\n')
    const md = [
      '# ' + entry.title.replace(/[\r\n]+/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, '\\$&'),
      new Date(entry.created).toLocaleString('zh-CN'),
      ...(data ? ['![截图](./image.png)'] : []),
      ...(entry.url ? ['## 来源网址', literal(entry.url)] : []),
      '## 标签',
      literal(entry.tags.join(' · ')),
      '## 备注',
      literal(entry.note),
      ...(entry.text ? [data ? '## 识别文字' : '## 摘录', literal(entry.text)] : []),
      ...entry.parts.flatMap((p) => [
        '## ' + partLabel(p).replace(/[^\p{L}\p{N} ·-]/gu, ''),
        literal(partText(p)),
      ]),
    ].join('\n\n')
    try {
      if (data) await writeFile(join(dir, 'image.png'), data, { mode: 0o600 })
      await writeFile(join(dir, 'index.md'), md, { mode: 0o600 })
    } catch (error) {
      await rm(dir, { recursive: true, force: true })
      throw error
    }
    return dir
  }

  close() {
    this.db.close()
  }
}
