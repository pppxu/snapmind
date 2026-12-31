// Run with "npm run icons". The viewBox includes the transparent macOS Dock margin.
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const faces = {
  cat: {
    bg: ['#82e9ff', '#419cff', '#3254da'],
    ear: `<path fill="url(#fur)" d="M47 146 Q38 55 56 52 Q69 50 115 89 H143 Q185 50 199 53 Q216 58 209 145Z"/>
      <path fill="url(#pink)" d="M57 111 Q51 67 60 66 Q68 65 96 90Z M164 90 Q189 66 196 68 Q204 72 199 112Z"/>`,
    wink: 'M66 143 Q80 125 94 141',
  },
  bunny: {
    bg: ['#ffc3d5', '#fb779e', '#d94576'],
    ear: `<path fill="url(#fur)" d="M85 120 C65 94 46 45 70 38 C93 31 112 71 119 102 L138 107 C140 60 160 26 181 38 C204 51 178 99 168 121Z"/>
      <path fill="url(#pink)" d="M91 102 C77 81 68 53 76 51 C83 49 99 76 105 100Z M150 101 C154 78 168 46 176 51 C184 55 171 88 161 106Z"/>`,
    wink: 'M65 142 Q79 126 93 142',
  },
  dog: {
    bg: ['#fff0a3', '#ffc04a', '#f07b36'],
    ear: `<path fill="url(#ear)" d="M98 80 C75 49 47 67 35 107 C21 152 45 164 76 146 H182 C221 163 235 136 216 98 Q191 42 157 82Z"/>`,
    wink: 'M66 144 Q78 124 93 140',
  },
}

function artwork(id) {
  const { bg, ear, wink } = faces[id]
  const tile =
    'M128 21 C173 21 198 19 217 39 C237 58 235 83 235 128 C235 173 237 198 217 217 C198 237 173 235 128 235 C83 235 58 237 39 217 C19 198 21 173 21 128 C21 83 19 58 39 39 C58 19 83 21 128 21Z'
  const head =
    'M40 154 C40 99 81 75 128 75 C181 75 216 108 216 154 C216 197 182 210 128 210 C75 210 40 195 40 154Z'
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="sky" x2=".25" y2="1">
      <stop stop-color="${bg[0]}"/><stop offset=".6" stop-color="${bg[1]}"/><stop offset="1" stop-color="${bg[2]}"/>
    </linearGradient>
    <linearGradient id="shine" x2="0" y2="1">
      <stop stop-color="#fff" stop-opacity=".8"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#3a1a7a" stop-opacity=".25"/>
    </linearGradient>
    <linearGradient id="fur" x2=".12" y2="1">
      <stop stop-color="#fff"/><stop offset=".65" stop-color="#fffcf6"/><stop offset="1" stop-color="${id === 'cat' ? '#dce6ff' : '#ffddcf'}"/>
    </linearGradient>
    <linearGradient id="pink" x2="0" y2="1"><stop stop-color="#ff8a8c"/><stop offset="1" stop-color="#ffd4ca"/></linearGradient>
    <linearGradient id="ear" x2="0" y2="1"><stop stop-color="#aa5c36"/><stop offset="1" stop-color="#733a29"/></linearGradient>
    <linearGradient id="ring" x2=".4" y2="1"><stop stop-color="#f5ffff"/><stop offset=".33" stop-color="#94edff"/><stop offset=".7" stop-color="#498bf5"/><stop offset="1" stop-color="#855df4"/></linearGradient>
    <radialGradient id="glass" cx=".43" cy=".29" r=".76">
      <stop stop-color="#25365a"/><stop offset=".45" stop-color="#152046"/><stop offset=".73" stop-color="#293a92"/><stop offset="1" stop-color="#58deff"/>
    </radialGradient>
    <filter id="lift" x="-30%" y="-30%" width="160%" height="180%">
      <feDropShadow dx="0" dy="5" stdDeviation="4" flood-color="#211646" flood-opacity=".23"/>
    </filter>
    <clipPath id="face"><path d="${head}"/></clipPath>
    <path id="flash" d="M0 -19 C3 -6 5 -4 17 0 C5 3 3 6 0 19 C-3 6 -5 3 -17 0 C-5 -4 -3 -6 0 -19"/>
  </defs>
  <path d="${tile}" fill="url(#sky)" stroke="url(#shine)" stroke-width="2.5"/>
  <g filter="url(#lift)">
    ${ear}
    <path d="${head}" fill="url(#fur)"/>
    ${id === 'dog' ? `<path clip-path="url(#face)" fill="#e79c56" d="M30 150 C95 187 105 116 123 72 H61Z"/>` : ''}
    ${id === 'cat' ? `<path d="M46 144 l12 5 M44 160 l13 -1 M50 176 l11 -6" fill="none" stroke="#95a8d0" stroke-width="5" stroke-linecap="round"/>` : ''}
    <ellipse cx="83" cy="160" rx="15" ry="8.5" fill="#ff979c"/>
    <path d="${wink}" stroke="#30233a" fill="none" stroke-width="9" stroke-linecap="round"/>
    <g transform="translate(118 158)" fill="#322538" stroke-linecap="round">
      <path d="M-16 6 Q-9 16 0 4 Q9 16 16 6" fill="none" stroke="#322538" stroke-width="5.5"/>
      ${id === 'dog' ? '<ellipse cy="-3" rx="10" ry="8"/>' : '<path d="M-7 -4 Q-7 -8 0 -8 Q7 -8 7 -4 Q7 0 0 4 Q-7 0 -7 -4Z"/>'}
    </g>
  </g>
  <g transform="translate(174 130) scale(.96)" filter="url(#lift)">
    <circle r="45" fill="#172547"/>
    <circle r="40" fill="url(#ring)"/>
    <circle r="34" fill="url(#glass)" stroke="#122048" stroke-width="3"/>
    <ellipse transform="rotate(-33) translate(-3 -18)" rx="14" ry="7.5" fill="#fff"/>
    <circle cx="13" cy="-5" r="5.5" fill="#c9f9ff"/>
    <path d="M-3 25 Q13 27 22 11" stroke="#c9ffff" stroke-width="4" fill="none" stroke-linecap="round"/>
  </g>
  <g transform="translate(185 181) rotate(-28)" filter="url(#lift)">
    <path fill="url(#fur)" d="M-24 -3 Q-23 -19 -10 -19 Q0 -25 9 -19 Q23 -19 24 -3 Q25 17 0 18 Q-25 17 -24 -3Z"/>
    <path fill="none" stroke="#c6bbcc" stroke-width="3.5" stroke-linecap="round" d="M-9 -16 v7 M9 -16 v7"/>
  </g>
  <use href="#flash" transform="translate(128 51) scale(.86)" fill="#ffe884" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>
</svg>`
}

app
  .whenReady()
  .then(async () => {
    app.dock?.hide()
    const win = new BrowserWindow({ show: false })
    await win.loadURL('about:blank')
    const ids = Object.keys(faces)
    const sources = ids.map(
      (id) => 'data:image/svg+xml;base64,' + Buffer.from(artwork(id)).toString('base64')
    )
    const icons = await win.webContents.executeJavaScript(`(async () => {
      const sources = ${JSON.stringify(sources)}
      const preview = document.createElement('canvas')
      preview.width = 192 * sources.length
      preview.height = 192
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1024
      const ctx = canvas.getContext('2d')
      const output = []
      for (const [i, src] of sources.entries()) {
        const img = new Image()
        img.src = src
        await img.decode()
        ctx.clearRect(0, 0, 1024, 1024)
        ctx.drawImage(img, 0, 0)
        preview.getContext('2d').drawImage(img, 192 * i, 0, 192, 192)
        output.push(canvas.toDataURL())
      }
      return [...output, preview.toDataURL()]
    })()`)
    const files = [
      ...ids.map((id) => 'resources/icons/' + id + '.png'),
      'docs/images/app-icons.png',
    ]
    files.forEach((file, index) => {
      fs.writeFileSync(
        path.join(__dirname, '..', file),
        Buffer.from(icons[index].split(',')[1], 'base64')
      )
    })
    app.quit()
  })
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
