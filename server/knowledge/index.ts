import type { AppConfig } from '../../src/shared/types'
import { LocalDocsRetriever } from './localDocs'
import type { Retriever, KnowledgeChunk } from './types'
export type { KnowledgeChunk, Retriever } from './types'

let local: { dir: string; retriever: Retriever } | undefined
export function createRetriever(config: AppConfig): Retriever | null {
  const { knowledge: k, knowledgeKey } = config
  if (!k.enabled) return null
  if (k.provider === 'local-docs') {
    if (local?.dir !== k.docsDir)
      local = { dir: k.docsDir, retriever: new LocalDocsRetriever(k.docsDir) }
    return local.retriever
  }
  const dify = k.provider === 'dify'
  return {
    name: k.provider,
    async search(query, topK): Promise<KnowledgeChunk[]> {
      const path = dify ? '/datasets/' + encodeURIComponent(k.dataset) + '/retrieve' : '/retrieval'
      const body = dify ? { query } : { question: query, dataset_ids: [k.dataset], page_size: topK }
      const res = await fetch(k.baseURL + path, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers: { Authorization: 'Bearer ' + knowledgeKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) throw new Error('知识库 HTTP ' + res.status)
      const data = (await res.json()) as {
        records?: {
          title?: string
          content?: string
          segment?: { id: string; content: string; document?: { name: string } }
          score: number
        }[]
        data?: {
          chunks?: { id: string; content: string; document_keyword: string; similarity: number }[]
        }
      }
      const hits = dify
        ? data.records?.map(({ segment, score, title, content }, i) => ({
            id: segment?.id ?? String(i),
            content: segment?.content ?? content ?? '',
            title: segment?.document?.name || title || 'Dify',
            score,
          }))
        : data.data?.chunks?.map((c) => ({
            id: c.id,
            content: c.content,
            title: c.document_keyword || 'RAGFlow',
            score: c.similarity,
          }))
      if (!hits) throw new Error('无效的知识库响应')
      return hits
        .filter((c) => c.content?.trim())
        .slice(0, topK)
        .map((c) => ({ ...c, content: c.content.slice(0, 3000), source: k.provider }))
    },
  }
}
