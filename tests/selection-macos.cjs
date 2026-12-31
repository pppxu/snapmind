// Native integration test. Needs a foreground macOS session and Accessibility permission.
// Use a fresh Chromium renderer so the first read exercises a cold accessibility tree.
const { app, BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const { execFile } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const exec = require('node:util').promisify(execFile)

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snapmind-selection-'))
const helper = path.join(dir, 'context')
app.setPath('userData', dir)

async function run() {
  await exec('xcrun', [
    'swiftc',
    path.resolve(__dirname, '../server/local-engine/context.swift'),
    '-o',
    helper,
  ])
  const win = new BrowserWindow({ width: 640, height: 420, title: 'SnapMind 划词测试' })
  const html = `<!doctype html><meta charset="utf-8"><title>SnapMind 划词测试</title>
    <p>这段不在选区内。</p>
    <article><p>从<b>第一段</b>开始，含 Java 和 Python。</p><p>第二段有 <strong>offer</strong> 和中文。🚀结束</p></article>
    <p>这段也不要读取。</p>
    <textarea>输入框中的文字</textarea>
    <input type="password" value="test-only">`
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
  app.focus({ steal: true })
  win.focus()
  win.webContents.focus()
  const js = (code) => win.webContents.executeJavaScript(code)
  async function read(blocked = []) {
    assert.ok(win.isFocused(), 'Keep the selection test window in front')
    const { stdout } = await exec(helper, ['selection', JSON.stringify(blocked)], { timeout: 4500 })
    assert.ok(win.isFocused(), 'The test window lost focus')
    const result = JSON.parse(stdout)
    assert.notEqual(result.error, 'permission', 'Accessibility permission required')
    return result
  }
  const expected = await js(`(() => {
    const range = document.createRange()
    range.setStart(document.querySelector("article p").firstChild, 1)
    range.setEnd(document.querySelector("article p:last-child").lastChild, 7)
    const selection = getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    return selection.toString()
  })()`)
  assert.ok(expected.startsWith('第一段') && expected.endsWith('🚀'))
  const result = await read()
  assert.equal(result.error, undefined, 'First shortcut must read a cold Chromium page')
  assert.equal(result.text.replace(/\n/g, ''), expected.replace(/\n/g, ''))
  assert.equal((await read([result.origin])).error, 'blocked')
  await js('getSelection().removeAllRanges()')
  assert.equal((await read()).error, 'empty')
  await js(
    'document.querySelector("textarea").focus(); document.querySelector("textarea").setSelectionRange(1,4)'
  )
  assert.equal((await read()).text, '入框中')
  await js('document.querySelector("input").focus(); document.querySelector("input").select()')
  const secure = await read()
  assert.ok(['blocked', 'empty'].includes(secure.error) && !secure.text, 'Password must be skipped')
  console.log(
    'PASS: first multi-paragraph selection, excluded app, empty selection, text field and password'
  )
}

app
  .whenReady()
  .then(run)
  .then(
    () => app.exit(0),
    (error) => {
      console.error(error)
      app.exit(1)
    }
  )
app.on('quit', () => fs.rmSync(dir, { force: true, recursive: true }))
