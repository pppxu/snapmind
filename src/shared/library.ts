import type { LibraryPart } from './types'

export function partLabel(part: LibraryPart) {
  if (part.kind === 'ocr') return '校对文字'
  if (part.kind === 'translate')
    return '译文 · ' + part.language + ' · ' + (part.engine === 'ai' ? 'AI' : '本地')
  return 'AI 回答' + (part.model ? ' · ' + part.model : '')
}

export function partText(part: LibraryPart) {
  if (part.kind === 'ask')
    return ['问题　' + part.question, part.text, ...part.sources.map((s) => '来源　' + s)].join(
      '\n\n'
    )
  if (part.kind === 'translate' && part.original)
    return '原文\n' + part.original + '\n\n译文\n' + part.text
  return part.text
}

export function splitTags(text: string) {
  return [...new Set(text.split(/[，,、\s#]+/).filter(Boolean))]
}

export function validSource(url: string) {
  if (!url) return true
  try {
    const u = new URL(url)
    return (
      ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password && url.length <= 4096
    )
  } catch {
    return false
  }
}
