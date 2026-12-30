import { useEffect, useState, type ReactNode } from 'react'
import type { ConfigUpdate, ConfigView, RecentItem } from '../../shared/types'
import { defaultPrompts, languages, providerIds, providers, type Provider } from '../../shared/providers'
import { api } from './lib/api'
import { dragStyle } from './lib/icons'
import {
  Bot,
  Languages,
  LibraryBig,
  History as HistoryIcon,
  Scan,
  Keyboard,
  Sun,
  Moon,
  Monitor,
  ShieldCheck,
  ImagePlus,
  Activity,
  Check,
} from 'lucide-react'
import { currentTheme, setTheme } from './lib/theme'
import { acceleratorFromEvent, prettyShortcut } from './lib/shortcut'
import './settings.css'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      {label}
      {children}
    </label>
  )
}

function History({ shortcut }: { shortcut: string }) {
  const [items, setItems] = useState<RecentItem[]>([])
  useEffect(() => {
    const refresh = () => void window.api.history().then(setItems)
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])
  return (
    <>
      <div className="row">
        <h1>最近截图</h1>
        <button
          className="secondary"
          disabled={!items.length}
          onClick={async () => {
            if (window.confirm('清空本次运行的截图与问答记录？')) {
              await window.api.clearHistory()
              setItems([])
            }
          }}
        >
          清空记录
        </button>
      </div>
      <p>最多保留 20 张，仅存于内存，退出应用后清空。</p>
      {!items.length && (
        <div className="empty">
          <ImagePlus size={32} />
          还没有截图，按 {prettyShortcut(shortcut)} 开始框选
        </div>
      )}
      {items.map((item) => (
        <div className="recent" key={item.id}>
          <img src={item.thumb} alt="截图缩略图" />
          <div>
            <strong>
              {item.width} × {item.height}
            </strong>
            　{new Date(item.time).toLocaleTimeString()}
            <div className="flex flex-wrap gap-3 mt-2">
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

const tabs = ['模型服务', '翻译与指令', '知识库', '最近截图']
const icons = [Bot, Languages, LibraryBig, HistoryIcon]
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
function Brand() {
  return (
    <svg width="29" height="29" viewBox="0 0 32 32" fill="none">
      <defs>
        <linearGradient id="snap-logo" x1="0%" y1="0%" x2="85%" y2="100%">
          <stop stopColor="#5cbcff" />
          <stop offset="1" stopColor="#195ae5" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#snap-logo)" />
      <path
        stroke="white"
        strokeLinecap="round"
        strokeWidth="2"
        d="M7 13V9Q7 7 9 7H13M19 7H23Q25 7 25 9V13M25 19V23Q25 25 23 25H19M13 25H9Q7 25 7 23V19"
      />
      <path fill="white" d="M16 9L18 14L23 16L18 18L16 23L14 18L9 16L14 14Z" />
    </svg>
  )
}

export default function App() {
  const [tab, setTab] = useState(0)
  const [shortcut, setShortcut] = useState('Alt+Command+A')
  const [recording, setRecording] = useState(false)
  const [shortcutNote, setShortcutNote] = useState('')
  const [saved, setSaved] = useState<ConfigView>()
  const [form, setForm] = useState<ConfigView>()
  const [key, setKey] = useState('')
  const [kbKey, setKbKey] = useState('')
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
  // 录制新快捷键：按下组合即生效，Esc 取消
  useEffect(() => {
    if (!recording) return
    const onKey = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') {
        setRecording(false)
        return
      }
      const acc = acceleratorFromEvent(e)
      if (!acc) return
      void window.api.setCaptureShortcut(acc).then((res) => {
        if (res.ok) {
          setShortcut(acc)
          setRecording(false)
          setShortcutNote('')
          setNotice('截图快捷键已更新')
        } else {
          setShortcutNote(res.error ?? '设置失败，换一个组合试试')
        }
      })
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [recording])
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
            knowledge: form.knowledge,
            targetLang: form.targetLang,
            prompts: form.prompts,
            knowledgeKey: kbKey,
            clearKnowledgeKey: clearKB,
          })
        )
        setNotice('已保存 · ' + providers[form.provider].name)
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
  const kbSame = k?.baseURL === saved?.knowledge.baseURL && k?.provider === saved?.knowledge.provider
  const plan = key.trim().startsWith('sk-sp-') || form?.baseURL.includes('token-plan.')
  return (
    <div className="settings">
      <aside>
        <div className="brand" style={dragStyle()}>
          <Brand /> SnapMind
        </div>
        <button className="capture" onClick={() => window.api.startCapture()}>
          <Scan size={16} />
          开始截图 <kbd>{prettyShortcut(shortcut)}</kbd>
        </button>
        <button
          className="shortcut"
          onClick={() => {
            setShortcutNote('')
            setRecording(!recording)
          }}
        >
          <Keyboard size={14} />
          {recording ? '按组合键 · Esc 取消' : '修改快捷键'}
        </button>
        {shortcutNote && (
          <div className="hint" style={{ color: 'var(--danger)' }}>
            {shortcutNote}
          </div>
        )}
        <div className="nav-title">偏好设置</div>
        {tabs.map((name, i) => {
          const Icon = icons[i]
          return (
            <button
              key={name}
              className={'nav ' + (tab === i ? 'chosen' : '')}
              onClick={() => {
                setTab(i)
                setNotice('')
                if (form) setError('')
              }}
            >
              <span className="nav-icon">
                <Icon size={15} />
              </span>
              {name}
            </button>
          )
        })}
        <Appearance />
        <div className="connection">
          <i className={saved ? 'online' : ''} />
          {saved ? '本地服务已连接' : '等待本地服务'}
          {!saved && <button onClick={load}>重试</button>}
        </div>
      </aside>
      <main>
        <div className="h-8 shrink-0" style={dragStyle()} />
        <section key={tab} className="reveal">
          {tab === 3 ? (
            <History shortcut={shortcut} />
          ) : !form || !k ? (
            <div className="empty">{error || '正在载入设置…'}</div>
          ) : (
            <fieldset disabled={!!busy}>
              {tab === 0 && (
                <>
                  <h1>模型服务</h1>
                  <p>为截图问答和 AI 翻译选择支持图片输入的模型。</p>
                  <div className="segmented options" aria-label="服务商">
                    {providerIds.map((id) => (
                      <button key={id} aria-pressed={id === form.provider} onClick={() => choose(id)}>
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
                        ? 'Token Plan 请用截图栏的 Qoder 按钮，粘贴后提问。直连请填写百炼普通按量密钥。'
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
                    <select
                      value={form.targetLang}
                      onChange={(e) => update({ targetLang: e.target.value })}
                    >
                      {languages.map((l) => (
                        <option key={l}>{l}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="问答快捷指令 · 每行一条，最多 8 条">
                    <textarea
                      rows={7}
                      value={form.prompts.join('\n')}
                      onChange={(e) => update({ prompts: e.target.value.split('\n').slice(0, 8) })}
                    />
                  </Field>
                  <button className="minor" onClick={() => update({ prompts: defaultPrompts })}>
                    恢复默认指令
                  </button>
                  <div className="hint">
                    前三条指令会显示在问答输入框上方。按 ⌘K 搜索全部指令，回车即可连同截图一起发送。
                  </div>
                </>
              )}
              {tab === 2 && (
                <>
                  <h1>知识库</h1>
                  <p>结合截图中的文字检索参考资料，并在回答下方显示来源。</p>
                  <label className="row switch">
                    启用知识库检索
                    <input
                      type="checkbox"
                      checked={k.enabled}
                      onChange={(e) => update({ knowledge: { ...k, enabled: e.target.checked } })}
                    />
                  </label>
                  <Field label="检索来源">
                    <select
                      value={k.provider}
                      onChange={(e) => {
                        const provider = e.target.value as typeof k.provider
                        setKbKey('')
                        setClearKB(false)
                        update({
                          knowledge:
                            provider === saved?.knowledge.provider
                              ? { ...saved.knowledge, enabled: k.enabled }
                              : {
                                  ...k,
                                  provider,
                                  dataset: '',
                                  baseURL: provider === 'dify' ? 'https://api.dify.ai/v1' : '',
                                },
                        })
                      }}
                    >
                      <option value="local-docs">本地文档</option>
                      <option value="dify">Dify</option>
                      <option value="ragflow">RAGFlow</option>
                    </select>
                  </Field>
                  {k.provider === 'local-docs' ? (
                    <Field label="文档目录 · Markdown / TXT">
                      <input
                        value={k.docsDir}
                        onChange={(e) => update({ knowledge: { ...k, docsDir: e.target.value } })}
                      />
                    </Field>
                  ) : (
                    <>
                      <Field label="知识库 API 地址">
                        <input
                          value={k.baseURL}
                          placeholder="https://example.com/api/v1"
                          onChange={(e) => {
                            setKbKey('')
                            update({ knowledge: { ...k, baseURL: e.target.value } })
                          }}
                        />
                      </Field>
                      <Field label="知识库 ID">
                        <input
                          value={k.dataset}
                          onChange={(e) => update({ knowledge: { ...k, dataset: e.target.value } })}
                        />
                      </Field>
                      <Field label="知识库 API Key">
                        <input
                          type="password"
                          autoComplete="off"
                          value={kbKey}
                          placeholder={
                            kbSame && form.knowledgeKeySet && !clearKB
                              ? '已保存 · 留空保持不变'
                              : '独立检索密钥'
                          }
                          onChange={(e) => {
                            setKbKey(e.target.value)
                            setClearKB(false)
                            update({})
                          }}
                        />
                      </Field>
                      {form.knowledgeKeySet && (
                        <button
                          className="minor"
                          onClick={() => {
                            setClearKB(!clearKB)
                            setKbKey('')
                            update({})
                          }}
                        >
                          {clearKB ? '取消移除' : '移除检索密钥'}
                        </button>
                      )}
                    </>
                  )}
                  <div className="hint">
                    {k.provider !== 'local-docs' && '问题和本地 OCR 文字会发送至所选知识库。'}
                    匹配的资料会随截图发给模型。
                    {form.knowledgeKeySet && !kbSame && '更换检索来源将清除旧的检索密钥。'}
                  </div>
                </>
              )}
            </fieldset>
          )}
        </section>
        {tab !== 3 && form && (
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
