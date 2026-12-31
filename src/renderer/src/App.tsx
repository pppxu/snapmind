import { Brand } from './Brand'
import { Commands } from './Commands'
import { Select } from './Select'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { ConfigUpdate, ConfigView, KnowledgeConfig, RecentItem } from '../../shared/types'
import { languages, providerIds, providers, type Provider } from '../../shared/providers'
import { api } from './lib/api'
import { dragStyle } from './lib/icons'
import {
  Bookmark,
  Bot,
  Languages,
  LibraryBig,
  History as HistoryIcon,
  Scan,
  Sun,
  Moon,
  Monitor,
  ShieldCheck,
  ImagePlus,
  Activity,
  Check,
} from 'lucide-react'
import { currentTheme, setTheme } from './lib/theme'
import { DEFAULT_CAPTURE_SHORTCUT, prettyShortcut } from '../../shared/shortcut'
import { ShortcutSettings } from './ShortcutSettings'
import './settings.css'
import { Library } from './Library'
import { Records, Privacy } from './Workspace'
import { MessageSquareText, Settings2 } from 'lucide-react'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      {label}
      {children}
    </label>
  )
}

function History({ shortcut, open }: { shortcut: string; open: (id: string) => void }) {
  const [saving, setSaving] = useState('')
  const [message, setMessage] = useState('')
  const collect = async (item: RecentItem) => {
    if (item.libraryId) {
      open(item.libraryId)
      return
    }
    setSaving(item.id)
    setMessage('')
    try {
      await window.api.collect(item.id)
      setMessage('已保存到「我的收藏」')
    } catch {
      setMessage('收藏失败，请检查磁盘空间后重试。')
    } finally {
      setSaving('')
    }
  }
  const [items, setItems] = useState<RecentItem[]>([])
  useEffect(() => {
    const refresh = () => void window.api.history().then(setItems)
    refresh()
    window.addEventListener('focus', refresh)
    const unsubscribe = window.api.onLibraryChanged(refresh)
    return () => {
      unsubscribe()
      window.removeEventListener('focus', refresh)
    }
  }, [])
  return (
    <>
      <div className="row">
        <h1>最近截图</h1>
        <button
          className="secondary"
          disabled={!items.length || !!saving}
          onClick={async () => {
            if (window.confirm('清空本次运行的截图与问答记录？')) {
              await window.api.clearHistory()
              setItems([])
              setMessage('')
            }
          }}
        >
          清空记录
        </button>
      </div>
      <p>最多保留 20 张，仅存于内存，退出应用后清空。</p>
      {message && (
        <div className="mb-3 text-xs" role="status">
          {message}
        </div>
      )}
      {!items.length && (
        <div className="empty">
          <ImagePlus size={32} />
          {shortcut
            ? `还没有截图，按 ${prettyShortcut(shortcut)} 开始框选`
            : '还没有截图，点击「开始截图」框选'}
        </div>
      )}
      {items.map((item) => (
        <div className="recent" key={item.id}>
          <img src={item.thumb} alt="截图缩略图" width={104} height={64} loading="lazy" />
          <div>
            <div className="recent-meta">
              <strong>
                {item.width} × {item.height}
              </strong>
              <time dateTime={new Date(item.time).toISOString()}>
                {new Date(item.time).toLocaleTimeString()}
              </time>
            </div>
            <div className="flex flex-wrap gap-3 mt-2">
              <button disabled={!!saving} onClick={() => void collect(item)}>
                {saving === item.id ? '收藏中…' : item.libraryId ? '查看收藏' : '收藏'}
              </button>
              {(['copy', 'pin', 'ocr', 'translate', 'ask'] as const).map((action, i) => (
                <button key={action} onClick={() => window.api.openHistory(item.id, action)}>
                  {['复制', '贴图', '提取文字', '翻译', item.turns ? '继续问答' : '问 AI'][i]}
                </button>
              ))}
            </div>
          </div>
        </div>
      ))}
    </>
  )
}

const tabs = [
  '模型服务',
  '翻译与指令',
  '检索来源',
  '最近截图',
  '我的收藏',
  '会话与剪贴板',
  '快捷键与隐私',
]
const icons = [Bot, Languages, LibraryBig, HistoryIcon, Bookmark, MessageSquareText, Settings2]
const knowledgeSources = [
  { id: 'local-docs', label: '本地文档', description: '检索本机的 Markdown 和 TXT 文件' },
  { id: 'dify', label: 'Dify', description: '连接已有的 Dify 知识库' },
  { id: 'ragflow', label: 'RAGFlow', description: '连接已有的 RAGFlow 数据集' },
] as const

type KnowledgeProvider = KnowledgeConfig['provider']
function Appearance() {
  const [choice, choose] = useState(currentTheme)
  return (
    <div className="appearance">
      <div className="nav-title">外观</div>
      <div className="segmented" role="group" aria-label="外观">
        {(
          [
            ['light', '浅色', Sun],
            ['dark', '深色', Moon],
            ['system', '跟随系统', Monitor],
          ] as const
        ).map(([id, title, Icon]) => (
          <button
            key={id}
            aria-pressed={choice === id}
            aria-label={title}
            title={title}
            onClick={() => {
              setTheme(id)
              choose(id)
            }}
          >
            <Icon size={15} />
          </button>
        ))}
      </div>
    </div>
  )
}

export default function App() {
  const [tab, setTab] = useState(0)
  const [initialId, setInitialId] = useState<string>()
  const [shortcut, setShortcut] = useState(DEFAULT_CAPTURE_SHORTCUT)
  const [saved, setSaved] = useState<ConfigView>()
  const [form, setForm] = useState<ConfigView>()
  const [key, setKey] = useState('')
  const [kbKey, setKbKey] = useState('')
  const knowledgeDrafts = useRef<
    Partial<Record<KnowledgeProvider, { config: KnowledgeConfig; key: string }>>
  >({})
  const [clear, setClear] = useState(false)
  const [clearKB, setClearKB] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const reset = (view: ConfigView) => {
    setSaved(view)
    setForm(view)
    setKey('')
    setKbKey('')
    knowledgeDrafts.current = {}
    setClear(false)
    setClearKB(false)
  }
  const load = async () => {
    setError('')
    try {
      reset(await api.getConfig())
    } catch (e) {
      setError((e as Error).message)
    }
  }
  useEffect(() => {
    void load()
  }, [])
  useEffect(() => {
    window.api
      .getCaptureShortcut()
      .then(setShortcut)
      .catch(() => {})
  }, [])
  useEffect(() => {
    if (!saved && error) {
      const timer = window.setTimeout(() => void load(), 4000)
      return () => window.clearTimeout(timer)
    }
  }, [saved, error])
  const update = (patch: Partial<ConfigView>) => {
    if (form) setForm({ ...form, ...patch })
    setError('')
    setNotice('')
  }
  const choose = (provider: Provider) => {
    if (!form || provider === form.provider) return
    const { model, baseURL } = form.profiles[provider] ?? providers[provider]
    setKey('')
    setClear(false)
    update({ provider, model, baseURL })
  }
  const perform = async (test: boolean) => {
    if (!form) return
    const data: ConfigUpdate = {
      provider: form.provider,
      baseURL: form.baseURL.trim(),
      model: form.model,
      apiKey: key,
      clearApiKey: clear,
    }
    setBusy(test ? 'test' : 'save')
    setError('')
    setNotice('')
    try {
      if (test) {
        await api.test(data)
        setNotice('连接成功，模型已正确读出测试图')
      } else {
        reset(
          await api.putConfig({
            ...data,
            knowledge: form.knowledge.enabled ? form.knowledge : { enabled: false },
            targetLang: form.targetLang,
            prompts: form.prompts,
            promptNames: form.promptNames,
            knowledgeKey: form.knowledge.enabled ? kbKey : undefined,
            clearKnowledgeKey: !form.knowledge.enabled && clearKB,
          })
        )
        setNotice(tab === 2 ? '知识库设置已保存' : '已保存设置')
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }
  const profile = form?.profiles[form.provider]
  const same = profile?.baseURL === form?.baseURL.trim().replace(/\/+$/, '')
  const k = form?.knowledge
  const kbSame =
    k?.baseURL.trim().replace(/\/+$/, '') === saved?.knowledge.baseURL &&
    k?.provider === saved?.knowledge.provider
  const chooseKnowledge = (provider: KnowledgeProvider) => {
    if (!k || provider === k.provider) return
    knowledgeDrafts.current[k.provider] = { config: k, key: kbKey }
    const draft = knowledgeDrafts.current[provider]
    const prior = provider === saved?.knowledge.provider ? saved.knowledge : undefined
    const config = draft?.config ??
      prior ?? {
        ...k,
        provider,
        dataset: '',
        baseURL: provider === 'dify' ? 'https://api.dify.ai/v1' : '',
      }
    setKbKey(draft?.key ?? '')
    update({ knowledge: { ...config, enabled: k.enabled } })
  }
  const plan = key.trim().startsWith('sk-sp-') || form?.baseURL.includes('token-plan.')
  return (
    <div className="settings">
      <aside>
        <div className="brand" style={dragStyle()}>
          <Brand />
        </div>
        <button className="capture" onClick={() => window.api.startCapture()}>
          <Scan size={16} />
          <span>开始截图</span>
          {shortcut && <kbd title={prettyShortcut(shortcut)}>{prettyShortcut(shortcut)}</kbd>}
        </button>
        <ShortcutSettings
          shortcut={shortcut}
          onSave={(value) => {
            setShortcut(value)
            setError('')
            setNotice('截图快捷键已保存')
          }}
        />
        {[
          { group: '内容', ids: [4, 5, 3] },
          { group: '偏好设置', ids: [0, 1, 2, 6] },
        ].map(({ group, ids }) => (
          <div key={group}>
            <div className="nav-title">{group}</div>
            {ids.map((i) => {
              const Icon = icons[i]
              return (
                <button
                  key={i}
                  className={'nav ' + (tab === i ? 'chosen' : '')}
                  aria-pressed={tab === i}
                  onClick={() => {
                    setInitialId(undefined)
                    setTab(i)
                    setNotice('')
                    if (form) setError('')
                  }}
                >
                  <span className={'nav-icon nav-icon-' + i}>
                    <Icon size={15} />
                  </span>
                  {tabs[i]}
                </button>
              )
            })}
          </div>
        ))}
        <Appearance />
        <div className="connection" role="status">
          <i className={saved ? 'online' : ''} />
          {saved ? '本地服务已连接' : '等待本地服务'}
          {!saved && <button onClick={load}>重试</button>}
        </div>
      </aside>
      <main>
        <div className="h-8 shrink-0" style={dragStyle()} />
        <section key={tab} className="reveal">
          {tab === 6 ? (
            <Privacy />
          ) : tab === 5 ? (
            <Records preferences={() => setTab(6)} />
          ) : tab === 4 ? (
            <Library initialId={initialId} />
          ) : tab === 3 ? (
            <History
              shortcut={shortcut}
              open={(id) => {
                setInitialId(id)
                setTab(4)
              }}
            />
          ) : !form || !k ? (
            <div className="empty">{error || '正在载入设置…'}</div>
          ) : (
            <fieldset disabled={!!busy}>
              {tab === 0 && (
                <>
                  <h1>模型服务</h1>
                  <p>为截图问答和 AI 翻译选择支持图片输入的模型。</p>
                  <div className="segmented options" role="group" aria-label="服务商">
                    {providerIds.map((id) => (
                      <button
                        key={id}
                        aria-pressed={id === form.provider}
                        onClick={() => choose(id)}
                      >
                        {providers[id].name}
                      </button>
                    ))}
                  </div>
                  <div className="profile-fields">
                    <Field label="API 地址">
                      <input
                        value={form.baseURL}
                        onChange={(e) => {
                          update({ baseURL: e.target.value })
                          setKey('')
                        }}
                        placeholder="https://example.com/v1"
                      />
                    </Field>
                    <Field label="视觉模型">
                      <input
                        value={form.model}
                        onChange={(e) => update({ model: e.target.value })}
                        placeholder="填写完整模型 ID"
                      />
                    </Field>
                    <Field label="API Key">
                      <input
                        type="password"
                        autoComplete="off"
                        value={key}
                        onChange={(e) => {
                          setKey(e.target.value)
                          setClear(false)
                          update({})
                        }}
                        placeholder={
                          clear
                            ? '保存后移除密钥'
                            : same && profile?.apiKeySet
                              ? profile.apiKeyMasked + ' · 留空保留'
                              : form.provider === 'ollama'
                                ? '本机服务可留空'
                                : '填写该服务的 API Key'
                        }
                      />
                    </Field>
                  </div>
                  {profile?.apiKeySet && (
                    <button
                      className="minor"
                      onClick={() => {
                        setClear(!clear)
                        setKey('')
                        update({})
                      }}
                    >
                      {clear ? '取消移除' : '移除已存密钥'}
                    </button>
                  )}
                  <div className="hint">
                    <ShieldCheck size={16} />
                    <div>
                      {plan
                        ? '请填写百炼普通按量密钥和对应 API 地址。Token Plan 专属密钥无法在此使用。'
                        : !same && profile?.apiKeySet
                          ? '地址已变更。保存后将移除原地址的密钥，请重新填写。'
                          : form.provider === 'bailian'
                            ? '请使用百炼普通按量密钥。支持北京地域业务空间专属地址。'
                            : form.provider === 'ollama'
                              ? '先启动 Ollama 并下载所选视觉模型。'
                              : '密钥保存在 macOS 钥匙串。切换供应商前请先保存当前修改。'}
                      <br />
                      测试会发送一张随机数字图，可能消耗少量额度。
                    </div>
                  </div>
                </>
              )}
              {tab === 1 && (
                <>
                  <h1>翻译与指令</h1>
                  <p>离线翻译需先在 macOS 系统设置中下载对应语言包。</p>
                  <Field label="默认翻译语言">
                    <Select
                      value={form.targetLang}
                      onChange={(e) => update({ targetLang: e.target.value })}
                    >
                      {languages.map((l) => (
                        <option key={l}>{l}</option>
                      ))}
                    </Select>
                  </Field>
                  <Commands form={form} saved={saved} update={update} />
                </>
              )}
              {tab === 2 && (
                <>
                  <h1>检索来源</h1>
                  <p>让 AI 在回答截图问题时查阅参考资料。不会自动检索「我的收藏」。</p>
                  <label className="row switch">
                    <span>
                      启用知识库检索
                      <small>
                        {k.enabled ? '回答时会查询所选资料' : '关闭时可直接使用截图问答'}
                      </small>
                    </span>
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label="启用知识库检索"
                      checked={k.enabled}
                      onChange={(e) => {
                        setClearKB(false)
                        update({ knowledge: { ...k, enabled: e.target.checked } })
                      }}
                    />
                  </label>
                  {k.enabled ? (
                    <>
                      <fieldset className="knowledge-sources">
                        <legend>检索来源</legend>
                        {knowledgeSources.map(({ id, label, description }) => (
                          <label key={id} className="knowledge-source">
                            <input
                              type="radio"
                              name="knowledge-source"
                              checked={k.provider === id}
                              onChange={() => chooseKnowledge(id)}
                            />
                            <span>
                              <strong>{label}</strong>
                              <small>{description}</small>
                            </span>
                          </label>
                        ))}
                      </fieldset>
                      {k.provider === 'local-docs' ? (
                        <Field label="文档目录">
                          <input
                            value={k.docsDir}
                            placeholder="server/data/kb"
                            onChange={(e) =>
                              update({ knowledge: { ...k, docsDir: e.target.value } })
                            }
                          />
                        </Field>
                      ) : (
                        <>
                          <Field
                            label={k.provider === 'dify' ? 'Dify API 地址' : 'RAGFlow API 地址'}
                          >
                            <input
                              value={k.baseURL}
                              placeholder={
                                k.provider === 'dify'
                                  ? 'https://api.dify.ai/v1'
                                  : 'https://example.com/api/v1'
                              }
                              onChange={(e) => {
                                setKbKey('')
                                update({ knowledge: { ...k, baseURL: e.target.value } })
                              }}
                            />
                          </Field>
                          <Field label={k.provider === 'dify' ? '知识库 ID' : '数据集 ID'}>
                            <input
                              value={k.dataset}
                              onChange={(e) =>
                                update({ knowledge: { ...k, dataset: e.target.value } })
                              }
                            />
                          </Field>
                          <Field label="检索 API Key">
                            <input
                              type="password"
                              autoComplete="off"
                              value={kbKey}
                              placeholder={
                                kbSame && form.knowledgeKeySet
                                  ? '已保存 · 留空保留'
                                  : '在所选知识库服务中获取'
                              }
                              onChange={(e) => {
                                setKbKey(e.target.value)
                                update({})
                              }}
                            />
                          </Field>
                        </>
                      )}
                      <div className="hint">
                        {k.provider !== 'local-docs' && '问题和截图识别文字会发送给所选服务。'}
                        匹配的资料片段会随截图发给模型。
                        {form.knowledgeKeySet &&
                          !kbSame &&
                          '保存新的来源或地址后，原检索密钥会被替换或移除。'}
                      </div>
                    </>
                  ) : form.knowledgeKeySet ? (
                    <label className="forget-knowledge-key">
                      <input
                        type="checkbox"
                        checked={clearKB}
                        onChange={(e) => {
                          setClearKB(e.target.checked)
                          update({})
                        }}
                      />
                      保存时移除已存的检索密钥
                    </label>
                  ) : null}
                </>
              )}
            </fieldset>
          )}
        </section>
        {tab < 3 && form && (
          <footer>
            <span role="status" className={error ? 'danger' : 'success'}>
              {error || notice}
            </span>
            {tab === 0 && (
              <button className="secondary" disabled={!!busy || plan} onClick={() => perform(true)}>
                <Activity size={15} />
                {busy === 'test' ? '识别中…' : '测试连接'}
              </button>
            )}
            <button className="primary" disabled={!!busy || plan} onClick={() => perform(false)}>
              <Check size={15} />
              {busy === 'save' ? '保存中…' : '保存设置'}
            </button>
          </footer>
        )}
      </main>
    </div>
  )
}
