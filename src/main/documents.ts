import { app, BrowserWindow, dialog, shell } from 'electron'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AssistantInitPayload, LibraryEntry } from '../shared/types'
import { partLabel, partText } from '../shared/library'
import type { ExportFormat } from '../shared/workspace'

interface DocumentContent {
  title: string
  sections: [string, string][]
  image?: Buffer
}

export function entryDocument(entry: LibraryEntry, image?: Buffer): DocumentContent {
  const sections: [string, string][] = [
    ['收藏时间', new Date(entry.created).toLocaleString('zh-CN')],
    ['来源网址', entry.url],
    ['标签', entry.tags.join(' · ')],
    ['备注', entry.note],
    [image ? '识别文字' : '摘录', entry.text],
  ]
  for (const part of entry.parts) sections.push([partLabel(part), partText(part)])
  return { title: entry.title, sections: sections.filter(([, body]) => body), image }
}

export function chatDocument(chat: AssistantInitPayload): DocumentContent {
  const sections: [string, string][] = []
  if (chat.text) sections.push(['原文', chat.text])
  for (const turn of chat.messages ?? []) {
    sections.push([turn.role === 'user' ? '我' : 'AI 回答', turn.content])
    for (const source of turn.sources ?? [])
      sections.push([source.title, source.source + '\n' + source.snippet])
  }
  return {
    title: 'SnapMind 会话',
    sections,
    image: chat.image ? Buffer.from(chat.image.split(',')[1], 'base64') : undefined,
  }
}

function html({ title, sections, image }: DocumentContent) {
  const escape = (s: string) =>
    s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return (
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'">' +
    '<title>' +
    escape(title) +
    '</title><style>body{margin:3rem auto;padding:0 2rem;max-width:46rem;' +
    'font:15px/1.75 system-ui;color:#202631;overflow-wrap:anywhere}h1{font-size:24px}h2{font-size:16px;' +
    'color:#175a9a;margin-top:1.8em;break-after:avoid}p{white-space:pre-wrap}img{max-width:100%}' +
    '@media print{body{margin:0}img{max-height:230mm}}</style><body><h1>' +
    escape(title) +
    '</h1>' +
    (image ? '<img alt="截图" src="data:image/png;base64,' + image.toString('base64') + '">' : '') +
    sections
      .map(([heading, text]) => '<h2>' + escape(heading) + '</h2><p>' + escape(text) + '</p>')
      .join('') +
    '</body></html>'
  )
}

async function pdf(content: string) {
  const temp = await mkdtemp(join(app.getPath('temp'), 'snapmind-print-'))
  let window: BrowserWindow | undefined
  try {
    const file = join(temp, 'print.html')
    await writeFile(file, content, { mode: 0o600 })
    window = new BrowserWindow({
      show: false,
      webPreferences: { sandbox: true, javascript: false, nodeIntegration: false },
    })
    await window.loadFile(file)
    return await window.webContents.printToPDF({ pageSize: 'A4', printBackground: true })
  } finally {
    window?.destroy()
    await rm(temp, { recursive: true, force: true })
  }
}

export async function writeDocument(dir: string, format: ExportFormat, doc: DocumentContent) {
  if (format === 'md') {
    const sections = doc.sections
      .map(
        ([title, body]) =>
          '## ' +
          title.replace(/[^\p{L}\p{N} ·-]/gu, '') +
          '\n\n' +
          body
            .split(/\r\n?|\n/)
            .map((line) => '    ' + line)
            .join('\n')
      )
      .join('\n\n')
    if (doc.image) await writeFile(join(dir, 'image.png'), doc.image, { mode: 0o600 })
    const prefix = doc.image ? '![截图](./image.png)\n\n' : ''
    await writeFile(join(dir, 'index.md'), '# SnapMind 会话\n\n' + prefix + sections, {
      mode: 0o600,
    })
  } else {
    const content = html(doc)
    await writeFile(join(dir, 'index.' + format), format === 'pdf' ? await pdf(content) : content, {
      mode: 0o600,
    })
  }
}

export async function exportDocument(
  parent: BrowserWindow,
  content: () => Promise<DocumentContent>,
  markdown?: (dir: string) => Promise<string>
) {
  const { response } = await dialog.showMessageBox(parent, {
    message: '选择导出格式',
    detail: '将内容和附图保存到独立文件夹。',
    buttons: ['Markdown', 'HTML', 'PDF', '取消'],
    cancelId: 3,
  })
  const format = (['md', 'html', 'pdf'] as const)[response]
  if (!format || parent.isDestroyed()) return false
  const result = await dialog.showOpenDialog(parent, {
    title: '选择导出目录',
    buttonLabel: '导出到此处',
    properties: ['openDirectory', 'createDirectory'],
  })
  if (result.canceled) return false
  const folder = result.filePaths[0]
  let dir: string
  if (format === 'md' && markdown) dir = await markdown(folder)
  else {
    dir = join(folder, 'SnapMind-' + Date.now())
    await mkdir(dir, { mode: 0o700 })
    try {
      await writeDocument(dir, format, await content())
    } catch (error) {
      await rm(dir, { recursive: true, force: true })
      throw error
    }
  }
  shell.showItemInFolder(join(dir, 'index.' + format))
  return true
}
