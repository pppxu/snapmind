// Run with Electron against the production build. No personal profiles, captures or network.
const { app, session, globalShortcut, BrowserWindow, dialog, shell } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'snapmind-ui-'))
const root = path.resolve(__dirname, '..')
app.setPath('appData', folder)
fs.mkdirSync(path.join(folder, 'server/data'), { recursive: true })
fs.writeFileSync(path.join(folder, 'server/data/.session-3789'), 'isolated')
const engine = path.join(folder, 'server/local-engine')
fs.mkdirSync(path.join(engine, 'bin'), { recursive: true })
fs.copyFileSync(
  path.join(root, 'server/local-engine/similarity.swift'),
  path.join(engine, 'similarity.swift')
)
// The UI suite never reads the system pasteboard or actual selected text.
fs.writeFileSync(path.join(engine, 'translator.swift'), '')
fs.writeFileSync(
  path.join(engine, 'bin/translator'),
  `#!/bin/sh
echo '{"text":"原文","blocks":[]}'
`,
  { mode: 0o700 }
)
fs.writeFileSync(path.join(engine, 'context.swift'), '')
fs.writeFileSync(
  path.join(engine, 'bin/context'),
  `#!/bin/sh
if [ "$1" = "selection" ]; then
  echo '{"origin":"Notes","text":"选区里的文字"}'
else
  echo '{"status":"ready"}'
  echo '{"origin":"Notes","text":"剪贴板示例 <script>unsafe</script>"}'
  exec sleep 30
fi
`,
  { mode: 0o700 }
)
process.chdir(folder)
const hotkeys = new Map()
globalShortcut.register = (key, handler) => {
  hotkeys.set(key, handler)
  return true
}
globalShortcut.unregister = (key) => hotkeys.delete(key)
const requests = []
const dockIcons = []
app.whenReady().then(() => {
  if (app.dock) {
    const setIcon = app.dock.setIcon.bind(app.dock)
    app.dock.setIcon = (image) => {
      dockIcons.push(image.getSize().width)
      setIcon(image)
    }
  }
  session.defaultSession.protocol.handle('http', async (req) => {
    const url = new URL(req.url)
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }
    if (req.method === 'OPTIONS') return new Response(null, { headers })
    if (url.pathname === '/api/config')
      return Response.json(
        {
          provider: 'ollama',
          profiles: {},
          baseURL: 'http://localhost:11434/v1',
          model: 'local-demo/' + 'long-model-name-'.repeat(7) + 'v1',
          targetLang: '简体中文',
          prompts: ['说明图片内容', '查找原文中的异常情况'.repeat(14), '提取表格'],
          knowledge: { enabled: false, provider: 'local-docs', baseURL: '' },
        },
        { headers }
      )
    if (url.pathname === '/api/ocr')
      return Response.json({ text: '测试原文', blocks: [] }, { headers })
    if (url.pathname === '/api/translate')
      return Response.json(
        {
          translation: 'Translated',
          targetLang: 'English',
          sourceText: '测试原文',
          engine: 'local',
        },
        { headers }
      )
    if (url.pathname === '/api/ask') {
      requests.push(await req.json())
      return new Response(JSON.stringify({ result: { answer: '参考所选记录 [1]。' } }) + '\n', {
        headers,
      })
    }
    return new Response(null, { status: 404, headers })
  })
})
const delay = (ms) => new Promise((done) => setTimeout(done, ms))
app.once('browser-window-created', (_, win) => {
  const web = win.webContents
  // Keep the compositor current even when another window covers the test app.
  web.setBackgroundThrottling(false)
  const js = (code) => web.executeJavaScript(code, true)
  const wait = async (expression) => {
    for (let n = 0; n < 120; n++) {
      if (await js(expression)) return
      await delay(70)
    }
    throw Error(expression)
  }
  const click = async (label) => {
    const button =
      '[...document.querySelectorAll("button")].find(b=>b.innerText.trim()===' +
      JSON.stringify(label) +
      '&&!b.disabled)'
    await wait('!!(' + button + ')')
    await js(button + '.click()')
    await delay(100)
  }
  const snap = async (name, target = win) => {
    const dir = process.env.SNAPMIND_UI_PREVIEW
    if (!dir) return
    fs.mkdirSync(dir, { recursive: true })
    await js(
      'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))'
    )
    await delay(180)
    fs.writeFileSync(
      path.join(dir, name + '.png'),
      (await target.webContents.capturePage()).resize({ width: target.getSize()[0] }).toPNG()
    )
  }
  const picker = async (name) => {
    await delay(220)
    const selector = name === 'models' ? '.lib-ask select' : 'select'
    const rect = await js(
      `(()=>{const s=document.querySelector("${selector}");s.showPicker();return s.getBoundingClientRect().toJSON()})()`
    )
    await wait('document.querySelector("select:open")!==null')
    await delay(180)
    const first = await js(
      `document.querySelector('${selector} option').getBoundingClientRect().toJSON()`
    )
    await snap(name)
    assert.ok(
      first.height > 0 && (first.top >= rect.bottom || first.bottom <= rect.top),
      JSON.stringify({ name, first, rect })
    )
    assert.ok(Math.abs(first.left - rect.left) < 9 && Math.abs(first.right - rect.right) < 25)
    web.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
    web.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
    await wait('!document.querySelector("select:open")')
  }
  web.once('did-finish-load', async () => {
    try {
      await wait('!!document.querySelector(".connection .online")')
      await wait('document.hasFocus()')
      for (const [theme, name] of [
        ['light', '蜜桃兔'],
        ['dark', '焦糖犬'],
      ]) {
        if (theme === 'dark') {
          win.setSize(640, 540)
          await wait('innerWidth === 640')
        }
        await js(
          `document.documentElement.dataset.theme='${theme}';document.querySelector('.brand-trigger').click()`
        )
        await wait(`document.querySelector('#icon-picker:popover-open') &&
          [...document.querySelectorAll('.brand img')].every(i=>i.naturalWidth===1024)`)
        await snap('icons-' + theme)
        const positioned = await js(`(() => {
          const menu = document.querySelector('#icon-picker').getBoundingClientRect()
          const trigger = document.querySelector('.brand-trigger').getBoundingClientRect()
          return menu.top >= trigger.bottom && menu.right < innerWidth && menu.left >= 0
            && menu.bottom < innerHeight && Math.abs(menu.left - trigger.left) < 2
        })()`)
        assert.ok(positioned, 'App icon picker should open below the button')
        await click(name)
        assert.ok(
          await js(`document.querySelector('.brand-trigger').ariaLabel.includes('${name}') &&
          !document.querySelector('#icon-picker:popover-open')`)
        )
      }
      win.setSize(826, 658)
      assert.equal(await js('localStorage.getItem("snapmind.appIcon")'), 'dog')
      if (app.dock) assert.deepEqual(dockIcons, [1024, 1024, 1024])
      await js('document.querySelector(".brand-trigger").click()')
      await click('奶糖猫')
      await js("document.documentElement.dataset.theme='light'")
      console.log('PASS: app icon menu position, local preference and Dock icons')
      await click('我的收藏')
      await wait('!!document.querySelector(".empty")')
      assert.equal(await js('document.querySelector("select").disabled'), true)
      await click('新建收藏')
      await js(
        `(()=>{const el=document.querySelector('.lib-create textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'收货检查：核对采购单号与送货单。');el.dispatchEvent(new Event('input',{bubbles:true}))})()`
      )
      await click('保存收藏')
      await wait('!!document.querySelector(".lib-body")')
      await js('document.querySelector("[aria-label=关闭详情]").click()')
      await js(
        `window.api.libraryCreate({title:'验收规则',text:'收货异常时通知采购员。',url:'https://example.org/docs',tags:['仓储','采购','长标签'.repeat(14)]})`
      )
      await wait('document.querySelectorAll(".lib-row").length===2')
      await picker('tags')
      win.setSize(640, 540)
      await js("document.documentElement.dataset.theme='dark'")
      await picker('tags-dark')
      assert.ok(
        await js(
          'document.querySelector("aside").scrollHeight<=document.querySelector("aside").clientHeight+1'
        )
      )
      await js(
        `(()=>{const s=document.querySelector('select');s.selectedIndex=s.options.length-1;s.dispatchEvent(new Event('change',{bubbles:true}))})()`
      )
      await wait('document.querySelectorAll(".lib-row").length===1')
      await snap('long-tag')
      assert.ok(
        await js(
          'document.querySelector("select").scrollWidth<=document.querySelector("select").clientWidth+2'
        )
      )
      await js(
        `(()=>{const s=document.querySelector('select');s.value='';s.dispatchEvent(new Event('change',{bubbles:true}))})()`
      )
      await wait('document.querySelectorAll(".lib-row").length===2')
      await js(
        `(()=>{const el=document.querySelector('.lib-query input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'收货');el.dispatchEvent(new Event('input',{bubbles:true}))})()`
      )
      await click('语义搜索')
      await delay(400)
      await wait(
        'document.querySelector(".lib-mode[aria-pressed=true]") && !document.querySelector(".lib-subrow").innerText.includes("正在")'
      )
      await js(
        `(()=>{const el=document.querySelector('.lib-query input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'');el.dispatchEvent(new Event('input',{bubbles:true}))})()`
      )
      await click('问收藏')
      await js('document.querySelectorAll(".lib-row").forEach(row=>row.click())')
      await click('问这些收藏')
      await click('总结要点')
      await wait('document.querySelectorAll(".lib-fragment").length===2')
      await snap('preview')
      await picker('models')
      assert.equal(requests.length, 0)
      await js('document.querySelector(".lib-fragment input").click()')
      await click('发送 1 段')
      await wait('!!document.querySelector(".lib-cite")')
      assert.equal(requests.length, 1)
      assert.equal(requests[0].library.length, 1)
      assert.deepEqual(Object.keys(requests[0].library[0]).sort(), ['content', 'label'])
      await js('document.querySelector(".lib-cite").click()')
      await wait('!!document.querySelector(".lib-quote")')
      assert.equal(
        await js('document.querySelector(".lib-quote div").innerText'),
        requests[0].library[0].content
      )
      await delay(250)
      await snap('citation')
      await js('document.querySelector("[aria-label=关闭详情]").click()')
      await js('document.querySelector("[aria-label=关闭问答]").click()')
      await click('翻译与指令')
      await picker('languages')
      for (const theme of ['light', 'dark']) {
        await js(`document.documentElement.dataset.theme='${theme}'`)
        await click('模型服务')
        await snap('settings-model-' + theme)
        await click('检索来源')
        await js('document.querySelector("[role=switch]").click()')
        await snap('settings-sources-' + theme)
        assert.ok(
          await js(
            'document.querySelector("main section").scrollWidth <= document.querySelector("main section").clientWidth + 1'
          )
        )
        await js('document.querySelector("[role=switch]").click()')
      }
      await click('修改快捷键')
      await wait('document.activeElement.matches(".shortcut-recorder")')
      await snap('settings-shortcut')
      await click('取消')
      await js(
        `(()=>{const c=document.createElement('canvas');c.width=300;c.height=120;window.api.assistantAction({action:'ocr',pngDataUrl:c.toDataURL(),logicalWidth:300,logicalHeight:120,screenX:0,screenY:0})})()`
      )
      await wait('window.api.history().then(rows=>rows.length===1)')
      await click('最近截图')
      await wait('!!document.querySelector(".recent")')
      await snap('recent-capture')
      const source = await js('window.api.history().then(rows=>rows[0].id)')
      for (const mode of ['ocr', 'translate', 'ask']) {
        if (mode !== 'ocr') await js(`window.api.openHistory('${source}','${mode}')`)
        let assistant
        for (let n = 0; n < 60; n++) {
          assistant = BrowserWindow.getAllWindows().find(
            (w) => w !== win && w.webContents.getURL().endsWith('assistant.html')
          )
          if (assistant && !assistant.webContents.isLoading()) break
          await delay(70)
        }
        assert.ok(assistant)
        assistant.setSize(420, 480)
        const run = (s) => assistant.webContents.executeJavaScript(s, true)
        if (mode === 'ask') {
          for (let n = 0; n < 60; n++) {
            if (await run('!!document.querySelector(".model-button")')) break
            await delay(70)
          }
          await run('document.querySelector(".model-button").click()')
          assert.ok(await run('document.activeElement.matches(".model-menu")'))
          assert.ok(
            await run(`(() => {
            const r = document.querySelector('.model-menu').getBoundingClientRect()
            return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
          })()`)
          )
          await run('window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape"}))')
          assert.ok(
            await run(
              '!document.querySelector(".model-menu") && document.activeElement.matches(".model-button")'
            )
          )
          await run(
            `(()=>{const el=document.querySelector('.composer textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'测试问题');el.dispatchEvent(new Event('input',{bubbles:true}))})()`
          )
          await run('document.querySelector(".send").click()')
        }
        for (let n = 0; n < 60; n++) {
          if (await run('!!document.querySelector(".save-part:enabled")')) break
          await delay(75)
        }
        assert.ok(await run('!!document.querySelector(".save-part:enabled")'), mode)
        assert.ok(await run('document.body.scrollWidth<=innerWidth'), mode)
        await run('document.querySelector(".save-part").click()')
        await wait(
          `window.api.history().then(async rows=>rows[0].libraryId && (await window.api.libraryGet(rows[0].libraryId)).parts.some(p=>p.kind==='${mode}'))`
        )
        assistant.close()
        await delay(150)
      }
      const parts = await js(
        'window.api.history().then(async rows=>(await window.api.libraryGet(rows[0].libraryId)).parts)'
      )
      assert.equal(parts.length, 3)
      assert.equal(parts[1].language, 'English')
      assert.equal(parts[2].question, '测试问题')
      console.log(
        'PASS: menu placement, empty and long tags, text capture, scoped preview, deselection and reference drill-down'
      )
      const initial = await js('window.api.workspaceStatus()')
      assert.equal(initial.settings.clipboard, false)
      assert.equal(initial.settings.sessions, false)
      await click('快捷键与隐私')
      await wait('!!document.querySelector(".privacy")')
      await snap('privacy')
      await js('document.querySelector("[aria-label=记录剪贴板]").click()')
      await click('保存设置')
      await wait('window.api.records("clip","",20).then(r=>r.length===1)')
      await click('会话与剪贴板')
      await click('剪贴板')
      await wait('!!document.querySelector(".record-content")')
      await snap('clipboard')
      await js('document.querySelector(".record-buttons [aria-label=收藏]").click()')
      await wait('document.body.innerText.includes("已加入我的收藏")')
      const before = requests.length
      const popup = async (selector) => {
        for (let n = 0; n < 100; n++) {
          for (const w of BrowserWindow.getAllWindows()) {
            if (w === win || w.isDestroyed() || w.webContents.isLoading() || !w.isVisible())
              continue
            if (
              await w.webContents.executeJavaScript(
                '!!document.querySelector(' + JSON.stringify(selector) + ')'
              )
            )
              return w
          }
          await delay(50)
        }
        throw Error('Missing popup: ' + selector)
      }
      hotkeys.get('Alt+Z')()
      const firstChat = await popup('.context-text')
      const chatJS = (code) => firstChat.webContents.executeJavaScript(code, true)
      assert.equal(
        await chatJS('document.querySelector(".context-text p").innerText'),
        '选区里的文字'
      )
      await popup('.quick-actions button:enabled')
      await snap('selection', firstChat)
      assert.ok(
        await chatJS(
          'Array.from(document.querySelectorAll(".quick-actions span")).slice(0,3).every(s=>s.clientWidth>=Math.min(36,s.scrollWidth))'
        )
      )
      assert.equal(requests.length, before)
      await chatJS('document.querySelector(".quick-actions button").click()')
      await popup('.answer .save-part')
      assert.equal(requests.at(-1).contextText, '选区里的文字')
      assert.equal(requests.at(-1).image, undefined)
      await chatJS('document.querySelector(".answer .save-part").click()')
      await wait(
        'window.api.libraryList({query:"选区里的文字",tag:"",untagged:false,page:0}).then(r=>r.total===1)'
      )
      await chatJS('document.querySelector("[aria-label=永久保存会话]").click()')
      await wait('window.api.records("chat","",20).then(r=>r[0]?.kept)')
      await chatJS('document.querySelector("[aria-label=置顶]").click()')
      await delay(150)
      assert.ok(firstChat.isAlwaysOnTop())
      await chatJS('document.querySelector("[aria-label=收进悬浮胶囊]").click()')
      const capsule = await popup('.capsule')
      assert.equal(firstChat.isVisible(), false)
      await js('document.querySelector(".record-content").click()')
      const second = await popup('.context-text')
      assert.notEqual(firstChat.id, second.id)
      await second.webContents.executeJavaScript('window.api.floatAction("fold")')
      await capsule.webContents.executeJavaScript(
        'document.querySelector(".capsule-bar button").click()'
      )
      await popup('.capsule-list button:nth-child(2)')
      await snap('capsule', capsule)
      await capsule.webContents.executeJavaScript(
        'document.querySelector(".capsule-list button:last-child").click()'
      )
      await popup('.answer')
      assert.equal(firstChat.isVisible(), true)
      firstChat.close()
      second.close()
      await click('会话')
      await wait('!!document.querySelector("[aria-label=导出会话]")')
      await snap('sessions')
      let exported = ''
      shell.showItemInFolder = (file) => {
        exported = file
      }
      // Automated exports can run in the same millisecond. Give each its own destination.
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [fs.mkdtempSync(path.join(folder, 'export-'))],
      })
      for (const response of [0, 1, 2]) {
        dialog.showMessageBox = async () => ({ response })
        await js(
          'window.api.records("chat","",20).then(r=>window.api.recordAction("chat",r[0].id,"export"))'
        )
        const content = fs.readFileSync(exported)
        if (response === 2) assert.equal(content.slice(0, 4).toString(), '%PDF')
        else assert.ok(content.toString().includes('选区里的文字'))
      }
      dialog.showMessageBox = async () => ({ response: 1 })
      await js(
        'window.api.libraryList({query:"剪贴板示例",tag:"",untagged:false,page:0}).then(r=>window.api.libraryExport(r.items[0].id))'
      )
      assert.ok(fs.readFileSync(exported, 'utf8').includes('&lt;script&gt;'))
      await js(
        'window.api.workspaceStatus().then(s=>window.api.workspaceSave({...s.settings,clipboard:false}))'
      )
      // Finish the final records refresh before destroying its IPC sender.
      await js('window.api.records("chat", "", 20)')
      console.log(
        'PASS: selection shortcut, opt-in clipboard, session retention, pin, capsule, text conversation, Markdown, HTML and PDF export'
      )
      app.exit(0)
    } catch (e) {
      console.error(e, await js('document.body.innerText.slice(0,600)'))
      app.exit(1)
    }
  })
})
app.on('quit', () => {
  process.chdir(root)
  fs.rmSync(folder, { recursive: true, force: true })
})
setTimeout(() => app.exit(2), 45000)
require(path.join(root, 'out/main/index.js'))
