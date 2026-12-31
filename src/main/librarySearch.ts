import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { partLabel } from '../shared/library'
import type { LibraryEntry, LibraryFragment } from '../shared/types'

let compiling: Promise<unknown> | undefined
async function similarity(question: string, passages: string[]): Promise<number[]> {
  const source = resolve('server/local-engine/similarity.swift')
  const bin = resolve('server/local-engine/bin/similarity')
  if (!existsSync(bin) || statSync(bin).mtimeMs < statSync(source).mtimeMs) {
    mkdirSync(resolve('server/local-engine/bin'), { recursive: true })
    compiling ??= promisify(execFile)('xcrun', ['swiftc', '-O', source, '-o', bin], {
      timeout: 120000,
    }).finally(() => {
      compiling = undefined
    })
    await compiling
  }
  return new Promise((done, fail) => {
    const proc = execFile(bin, [], { timeout: 20000 }, (error, out) => {
      if (error) return fail(error)
      try {
        done(JSON.parse(out))
      } catch (e) {
        fail(e)
      }
    })
    proc.stdin?.on('error', fail)
    proc.stdin?.end(JSON.stringify({ question, passages }))
  })
}

export function fragments(entry: LibraryEntry) {
  const result: LibraryFragment[] = []
  function append(field: string, label: string, text: string) {
    for (let start = 0; start < text.length; ) {
      let end = Math.min(text.length, start + 800)
      if (end < text.length) {
        const line = text.lastIndexOf('\n', end - 1)
        if (line > start + 420) end = line + 1
        if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--
      }
      const content = text.slice(start, end).trim()
      if (content)
        result.push({
          id: entry.id + '/' + field + '/' + start,
          entryId: entry.id,
          title: entry.title,
          label,
          content,
        })
      start = end
    }
  }
  const corrected = entry.parts.find((p) => p.kind === 'ocr')
  if (corrected) append('corrected', '校对文字', corrected.text)
  else append('text', entry.kind === 'image' ? '识别文字' : '摘录', entry.text)
  entry.parts.forEach((p, index) => {
    if (p.kind === 'translate') {
      if (!corrected && !entry.text && p.original)
        append('original' + index, '识别原文', p.original)
      append('translation' + index, partLabel(p), p.text)
    }
  })
  append('note', '个人备注', entry.note)
  return result
}

async function rank(entries: LibraryEntry[], question: string, compare = similarity) {
  const q = question.trim().toLowerCase()
  if (!q || q.length > 2000) throw new Error('请检查问题长度')
  const terms = new Set(q.match(/[a-z0-9]+(?:[-_.][a-z0-9]+)*/g) ?? [])
  for (const word of q.match(/[\u4e00-\u9fff]+/g) ?? []) {
    for (let i = 0; i < Math.max(1, word.length - 1); i++) terms.add(word.slice(i, i + 2))
  }
  const candidates = entries
    .flatMap(fragments)
    .map((item) => {
      const text = item.content.toLowerCase()
      const title = item.title.toLowerCase()
      let score = text.includes(q) ? 5 : 0
      for (const term of terms) score += text.includes(term) ? 1 : title.includes(term) ? 0.45 : 0
      return { item, score }
    })
    .sort((a, b) => b.score - a.score)
  // Bound local embedding work for long documents, while keeping all exact hits eligible.
  const shortlist = candidates.slice(0, 256)
  let semantic = false
  if (shortlist.length) {
    try {
      const scores = await compare(
        q,
        shortlist.map(({ item }) => item.content.slice(0, 300))
      )
      if (scores.length === shortlist.length && scores.every(Number.isFinite)) {
        shortlist.forEach((c, i) => {
          c.score += scores[i] * 1.5
        })
        semantic = true
      }
    } catch {
      /* Text matching remains available offline even without language assets. */
    }
  }
  shortlist.sort((a, b) => b.score - a.score)
  return { shortlist, semantic, total: candidates.length }
}

export async function preview(entries: LibraryEntry[], question: string, compare = similarity) {
  const { shortlist, semantic, total } = await rank(entries, question, compare)
  // Reserve space for each selected document before filling with additional passages.
  const seen = new Set<string>()
  const primary: LibraryFragment[] = [],
    extra: LibraryFragment[] = []
  for (const { item } of shortlist) {
    if (seen.has(item.entryId)) extra.push(item)
    else primary.push(item)
    seen.add(item.entryId)
  }
  return { items: [...primary, ...extra].slice(0, 12), semantic, total }
}

export async function semanticHits(entries: LibraryEntry[], question: string) {
  const { shortlist, semantic } = await rank(entries, question)
  const hits = new Map<string, string>()
  for (const { item, score } of shortlist) {
    if (score > 0 && !hits.has(item.entryId)) hits.set(item.entryId, item.content)
    if (hits.size >= 20) break
  }
  return { hits, semantic }
}
