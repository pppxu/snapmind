import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Keyboard } from 'lucide-react'
import { DEFAULT_CAPTURE_SHORTCUT, prettyShortcut } from '../../shared/shortcut'
import { acceleratorFromEvent } from './lib/shortcut'

export function ShortcutSettings({
  shortcut,
  onSave,
}: {
  shortcut: string
  onSave: (value: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const recorder = useRef<HTMLButtonElement>(null)
  const [draft, setDraft] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)

  const stopRecording = () => window.api.recordCaptureShortcut(false)
  useEffect(() => stopRecording, [])

  const open = () => {
    setDraft('')
    setMessage('')
    dialog.current?.showModal()
    window.api.recordCaptureShortcut(true)
    recorder.current?.focus()
  }

  const record = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Escape' || event.key === 'Tab' || event.nativeEvent.isComposing) return
    event.preventDefault()
    if (saving || event.repeat || ['Alt', 'Shift', 'Control', 'Meta', 'CapsLock'].includes(event.key))
      return
    const combination = acceleratorFromEvent(event.nativeEvent)
    setDraft(combination ?? '')
    setMessage(combination ? '' : '请按住 ⌘、⌥ 或 ⌃，再按字母、数字或功能键。')
  }

  const save = async () => {
    if (!draft || saving) return
    setSaving(true)
    setMessage('')
    try {
      const result = await window.api.setCaptureShortcut(draft)
      if (!result.ok) {
        setMessage(result.error ?? '保存失败，请再试一次。')
        recorder.current?.focus()
        return
      }
      onSave(await window.api.getCaptureShortcut())
      stopRecording()
      dialog.current?.close()
    } catch {
      setMessage('无法读取或保存快捷键，请再试一次。')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <button type="button" className="shortcut" onClick={open}>
        <Keyboard size={14} /> 修改快捷键
      </button>
      <dialog
        ref={dialog}
        className="shortcut-dialog"
        aria-labelledby="shortcut-heading"
        onClose={stopRecording}
        onCancel={(event) => {
          if (saving) event.preventDefault()
        }}
      >
        <h2 id="shortcut-heading">截图快捷键</h2>
        <p>
          当前快捷键 <kbd>{prettyShortcut(shortcut)}</kbd>
        </p>
        <button
          ref={recorder}
          type="button"
          className="shortcut-recorder"
          onKeyDown={record}
          aria-label={draft ? '新快捷键 ' + prettyShortcut(draft) : '录制新快捷键'}
          aria-describedby="shortcut-help"
        >
          {draft ? <kbd>{prettyShortcut(draft)}</kbd> : '按下新的组合键'}
        </button>
        <p id="shortcut-help">使用 ⌘、⌥ 或 ⌃ 搭配字母、数字或功能键。</p>
        {message && (
          <div className="danger" role="alert">
            {message}
          </div>
        )}
        <div className="shortcut-actions">
          <button
            type="button"
            className="minor"
            onClick={() => {
              setDraft(DEFAULT_CAPTURE_SHORTCUT)
              setMessage('')
            }}
          >
            恢复默认
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => dialog.current?.close()}
            disabled={saving}
          >
            取消
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => void save()}
            disabled={!draft || saving}
          >
            {saving ? '保存中…' : '保存快捷键'}
          </button>
        </div>
      </dialog>
    </>
  )
}
