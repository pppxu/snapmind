import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import type { KnowledgeChunk, Retriever } from './types'

type BaseChunk = Omit<KnowledgeChunk, 'score'>

interface CacheEntry {
  mtimeMs: number
  chunks: BaseChunk[]
}

// 本地文档检索：读取目录下 .md / .txt，按标题分节切块，用中英文分词做关键词匹配打分
export class LocalDocsRetriever implements Retriever {
  readonly name = 'local-docs'
  private docsDir: string
  private cache = new Map<string, CacheEntry>()

  constructor(docsDir: string) {
    this.docsDir = resolve(process.cwd(), docsDir)
  }

  private load(): BaseChunk[] {
    const out: BaseChunk[] = []
    let files: string[]
    try {
      files = readdirSync(this.docsDir).filter((f) =>
        ['.md', '.markdown', '.txt'].includes(extname(f).toLowerCase())
      )
    } catch {
      return out
    }
    const seen = new Set<string>()
    for (const file of files) {
      const full = join(this.docsDir, file)
      try {
        const stat = statSync(full)
        const cached = this.cache.get(full)
        if (cached && cached.mtimeMs === stat.mtimeMs) {
          out.push(...cached.chunks)
          seen.add(full)
          continue
        }
        const chunks = splitIntoChunks(readFileSync(full, 'utf8'), file)
        this.cache.set(full, { mtimeMs: stat.mtimeMs, chunks })
        seen.add(full)
        out.push(...chunks)
      } catch (err) {
        console.error(`[knowledge] 读取 ${file} 失败:`, err)
      }
    }
    for (const key of [...this.cache.keys()]) {
      if (!seen.has(key)) this.cache.delete(key)
    }
    return out
  }

  async search(query: string, topK: number): Promise<KnowledgeChunk[]> {
    const terms = tokenize(query)
    if (terms.length === 0) return []
    const scored: KnowledgeChunk[] = []
    for (const c of this.load()) {
      const content = c.content.toLowerCase()
      const title = c.title.toLowerCase()
      let score = 0
      for (const t of terms) {
        let count = 0
        let idx = content.indexOf(t)
        while (idx !== -1) {
          count++
          idx = content.indexOf(t, idx + t.length)
        }
        score += count
        if (title.includes(t)) score += 2
      }
      if (score > 0) scored.push({ ...c, score })
    }
    scored.sort((a, b) => b.score - a.score)
    return scored.slice(0, topK)
  }
}

// 中文按二元组切词，英文/数字按单词切
function tokenize(query: string): string[] {
  const text = query.toLowerCase()
  const terms = new Set<string>()
  for (const m of text.matchAll(/[a-z0-9]{2,}/g)) terms.add(m[0])
  for (const m of text.matchAll(/[\u4e00-\u9fff]{2,}/g)) {
    const seg = m[0]
    for (let i = 0; i < seg.length - 1; i++) terms.add(seg.slice(i, i + 2))
  }
  return [...terms]
}

function splitIntoChunks(text: string, fileName: string): BaseChunk[] {
  const chunks: BaseChunk[] = []
  let idx = 0
  const push = (title: string, content: string): void => {
    chunks.push({ id: `${fileName}#${idx++}`, title, content, source: fileName })
  }
  // 按 markdown 标题分节（无标题的纯文本整篇作为一节）
  for (const raw of text.split(/\n(?=#{1,6}\s)/)) {
    const sec = raw.trim()
    if (!sec) continue
    const heading = sec.match(/^#{1,6}\s+(.+)/)?.[1]?.trim()
    const title = heading ?? fileName.replace(/\.[^.]+$/, '')
    if (sec.length <= 800) {
      push(title, sec)
      continue
    }
    // 过长的节按段落聚合，每块不超过 ~700 字
    let buf = ''
    for (const para of sec.split(/\n\s*\n/)) {
      if (buf && buf.length + para.length > 700) {
        push(title, buf.trim())
        buf = ''
      }
      buf += (buf ? '\n\n' : '') + para
    }
    if (buf.trim()) push(title, buf.trim())
  }
  return chunks
}
