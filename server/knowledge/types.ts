// 知识库检索器抽象：接入新知识库（Dify / RAGFlow / 飞书 / 自建向量检索等）
// 只需实现 Retriever 接口并在 knowledge/index.ts 的工厂里注册
export interface KnowledgeChunk {
  id: string
  title: string
  content: string
  source: string
  score: number
}

export interface Retriever {
  readonly name: string
  search(query: string, topK: number): Promise<KnowledgeChunk[]>
}
