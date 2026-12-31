import { DatabaseSync } from 'node:sqlite'
import { chmodSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import type { AssistantInitPayload } from '../shared/types'
import type { RecordKind, RecordSummary, WorkspaceSettings } from '../shared/workspace'
import { defaults, validateSettings } from '../shared/workspace'

export class WorkspaceStore {
  private db: DatabaseSync
  settings = defaults

  constructor(path: string) {
    this.db = new DatabaseSync(path)
    if (path !== ':memory:') chmodSync(path, 0o600)
    this.db.exec(`
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS options (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS records (
        kind TEXT NOT NULL, id TEXT NOT NULL, updated INTEGER NOT NULL, kept INTEGER NOT NULL,
        origin TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, thumb TEXT NOT NULL,
        image TEXT NOT NULL, messages TEXT NOT NULL, PRIMARY KEY(kind, id)
      );
      CREATE INDEX IF NOT EXISTS by_date ON records(kind, kept, updated DESC);
    `)
    const row = this.db.prepare("SELECT value FROM options WHERE key='settings'").get()
    if (row) this.settings = validateSettings({ ...defaults, ...JSON.parse(String(row.value)) })
    this.prune()
  }

  save(input: WorkspaceSettings) {
    const settings = validateSettings(input)
    this.db.exec('BEGIN')
    try {
      this.db
        .prepare("INSERT OR REPLACE INTO options VALUES('settings',?)")
        .run(JSON.stringify(settings))
      this.prune(settings)
      this.db.exec('COMMIT')
      this.settings = settings
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  prune(settings = this.settings, now = Date.now()) {
    const remove = this.db.prepare(`DELETE FROM records WHERE kind=? AND kept=0 AND
      (updated < ? OR rowid IN (SELECT rowid FROM records WHERE kind=? AND kept=0
        ORDER BY updated DESC, rowid DESC LIMIT -1 OFFSET ?))`)
    const cutoff = (days: number) => now - days * 86400000
    const clips = remove.run('clip', cutoff(settings.clipDays), 'clip', settings.clipLimit)
    const chats = remove.run('chat', cutoff(settings.chatDays), 'chat', settings.chatLimit)
    return Number(clips.changes) + Number(chats.changes)
  }

  list(kind: RecordKind, query: string, limit: number): RecordSummary[] {
    const term = query.trim().toLowerCase()
    return this.db
      .prepare(
        `SELECT id,updated,origin,title,thumb,kept,json_array_length(messages)/2 AS turns
      FROM records WHERE kind=? AND (?='' OR instr(lower(title),?) OR instr(lower(body),?)
        OR instr(lower(origin),?) OR instr(lower(messages),?))
      ORDER BY updated DESC, rowid DESC LIMIT ?`
      )
      .all(kind, term, term, term, term, term, Math.max(1, Math.min(2000, Math.floor(limit))))
      .map((row) => ({ ...row, kept: !!row.kept }) as RecordSummary)
  }

  get(kind: RecordKind, id: string): AssistantInitPayload | undefined {
    const row = this.db.prepare('SELECT * FROM records WHERE kind=? AND id=?').get(kind, id)
    if (!row) return
    return {
      mode: 'ask',
      historyId: id,
      origin: String(row.origin),
      text: String(row.body) || undefined,
      image: String(row.image),
      width: 0,
      height: 0,
      kept: !!row.kept,
      messages: JSON.parse(String(row.messages)),
    }
  }

  addClip(text: string, image: string, thumb: string, origin: string) {
    if (!this.settings.clipboard || (!text.trim() && !image)) return
    const last = this.db
      .prepare(
        "SELECT body, image FROM records WHERE kind='clip' ORDER BY updated DESC,rowid DESC LIMIT 1"
      )
      .get()
    if (last?.body === text && last.image === image) return
    const id = randomUUID()
    this.db
      .prepare("INSERT INTO records VALUES('clip',?,?,0,?,?,?,?,?,'[]')")
      .run(id, Date.now(), origin, text.trim().slice(0, 140) || '剪贴板图片', text, thumb, image)
    this.prune()
    return id
  }

  saveChat(chat: AssistantInitPayload, thumb: string) {
    if (!chat.historyId || chat.mode !== 'ask' || (!chat.kept && !this.settings.sessions)) return
    const messages = chat.messages ?? []
    const title = (chat.text || messages[0]?.content || '截图问答').trim().slice(0, 140)
    this.db
      .prepare(
        `INSERT INTO records VALUES('chat',?,?,?,?,?,?,?,?,?)
      ON CONFLICT(kind,id) DO UPDATE SET updated=excluded.updated, kept=excluded.kept,
        title=excluded.title,messages=excluded.messages`
      )
      .run(
        chat.historyId,
        Date.now(),
        Number(!!chat.kept),
        chat.origin || '截图',
        title,
        chat.text || '',
        thumb,
        chat.image,
        JSON.stringify(messages)
      )
    this.prune()
  }

  keep(id: string, kept: boolean) {
    this.db.prepare("UPDATE records SET kept=? WHERE kind='chat' AND id=?").run(Number(kept), id)
    this.prune()
  }

  remove(kind: RecordKind, id: string) {
    if (id) this.db.prepare('DELETE FROM records WHERE kind=? AND id=?').run(kind, id)
    else this.db.prepare('DELETE FROM records WHERE kind=? AND kept=0').run(kind)
  }

  close() {
    this.db.close()
  }
}
