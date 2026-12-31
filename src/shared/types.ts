import type { Provider } from './providers'

export type CaptureAction =
  | 'collect'
  | 'scroll'
  | 'copy'
  | 'save'
  | 'pin'
  | 'translate'
  | 'ask'
  | 'ocr'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface OverlayInitPayload {
  displayId: number
  imageDataUrl: string
  pixelWidth: number
  pixelHeight: number
  cssWidth: number
  cssHeight: number
  offsetX: number
  offsetY: number
  windows?: Rect[]
}

export interface OverlaySubmitPayload {
  action: CaptureAction
  pngDataUrl: string
  logicalWidth: number
  logicalHeight: number
  screenX: number
  screenY: number
}

export interface PinInitPayload {
  image: string
  width: number
  height: number
  x: number
  y: number
}

export type AssistantMode = 'capsule' | 'scroll' | 'translate' | 'ask' | 'ocr'

export interface AssistantInitPayload {
  mode: AssistantMode
  text?: string
  origin?: string
  kept?: boolean
  x?: number
  y?: number
  historyId?: string
  messages?: ChatTurn[]
  image: string
  width: number
  height: number
}

export interface KnowledgeConfig {
  enabled: boolean
  provider: 'local-docs' | 'dify' | 'ragflow'
  docsDir: string
  baseURL: string
  dataset: string
}

export interface ModelProfile {
  baseURL: string
  model: string
}

export interface AppConfig extends ModelProfile {
  provider: Provider
  apiKey: string
  targetLang: string
  prompts: string[]
  promptNames?: string[]
  knowledge: KnowledgeConfig
  knowledgeKey: string
}

export interface MaskedKey {
  apiKeyMasked: string
  apiKeySet: boolean
}

export interface ConfigView extends Omit<AppConfig, 'apiKey' | 'knowledgeKey'>, MaskedKey {
  profiles: Partial<Record<Provider, ModelProfile & MaskedKey>>
  knowledgeKeySet: boolean
}

export interface ConfigUpdate extends Partial<Omit<AppConfig, 'knowledge'>> {
  clearApiKey?: boolean
  clearKnowledgeKey?: boolean
  knowledge?: Partial<KnowledgeConfig>
}

export interface TextBlock extends Rect {
  text: string
  translation?: string
}

export interface OcrResult {
  text: string
  blocks: TextBlock[]
}

export interface ModelSelection {
  provider: Provider
  model: string
  baseURL: string
}

export interface AnswerStats {
  provider: Provider
  host: string
  requestedModel: string
  reportedModel?: string
  elapsedMs: number
  firstTextMs?: number
  usage?: {
    input?: number
    output?: number
    total?: number
  }
}

export interface ChatTurn {
  stats?: AnswerStats
  sources?: AskSource[]
  warning?: string
  role: 'user' | 'assistant'
  content: string
}

export type TranslateEngine = 'ai' | 'local'

export interface TranslateRequest {
  image: string
  targetLang?: string
  engine?: TranslateEngine
  overlay?: boolean
}

export interface TranslateResponse {
  targetLang: string
  translation: string
  engine?: TranslateEngine
  sourceText?: string
  blocks?: TextBlock[]
}

export interface AskRequest {
  contextText?: string
  composeCommand?: boolean
  library?: LibraryEvidence[]
  selection?: ModelSelection
  image?: string
  question: string
  history?: ChatTurn[]
}

export interface AskSource {
  title: string
  snippet: string
  source: string
}

export interface AskResponse {
  stats: AnswerStats
  answer: string
  sources: AskSource[]
  usedKnowledge: boolean
  warning?: string
}

export interface RecentItem {
  libraryId?: string
  id: string
  time: number
  thumb: string
  width: number
  height: number
  action: CaptureAction
  turns: number
}

export interface LibraryQuery {
  semantic?: boolean
  query: string
  tag: string
  untagged: boolean
  page: number
}

export interface LibraryEdit {
  body?: { text: string; url: string }
  title?: string
  tags: string[]
  note: string
}

export interface LibrarySummary {
  onlyLink?: boolean
  kind: 'image' | 'text'
  url: string
  id: string
  title: string
  tags: string[]
  created: number
  status: 'pending' | 'ready' | 'failed'
  thumb: string
  snippet: string
}

export interface LibraryPage {
  semantic?: boolean
  items: LibrarySummary[]
  total: number
  tags: string[]
}

export interface LibraryEntry extends Omit<LibrarySummary, 'snippet' | 'thumb'> {
  parts: LibraryPart[]
  note: string
  text: string
}

export const LIBRARY_PAGE_SIZE = 20

export type LibraryPart =
  | { kind: 'ocr'; text: string }
  | { kind: 'translate'; text: string; original: string; language: string; engine: TranslateEngine }
  | { kind: 'ask'; text: string; question: string; model: string; sources: string[] }

export interface LibraryDraft {
  title: string
  text: string
  url: string
  tags: string[]
}

export type LibraryScope = { ids: string[] } | { tag: string }
export interface LibraryFragment {
  id: string
  entryId: string
  title: string
  label: string
  content: string
}
export type LibraryEvidence = Pick<LibraryFragment, 'label' | 'content'>
