import express from 'express'
import { mkdirSync, writeFileSync, renameSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import apiRouter from './routes'

const port = Number(process.env.PORT ?? 3789)
const session = randomBytes(32).toString('hex')
const app = express()
app.use((req, res, next) => {
  const origin = req.headers.origin
  if (
    origin &&
    origin !== 'null' &&
    origin !== 'file://' &&
    !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
  ) {
    return res.sendStatus(403)
  }
  if (origin) res.setHeader('Access-Control-Allow-Origin', origin)
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-SnapMind-Session')
  if (req.method === 'OPTIONS') return res.sendStatus(204)
  if (req.headers['x-snapmind-session'] !== session) return res.sendStatus(403)
  next()
})
app.use(express.json({ limit: '60mb' }))
app.use('/api', apiRouter)
mkdirSync(resolve('server/data/kb'), { recursive: true })
app.listen(port, '127.0.0.1', () => {
  const file = resolve('server/data/.session-' + port)
  writeFileSync(file + '.tmp-' + process.pid, session, { mode: 0o600, flag: 'wx' })
  renameSync(file + '.tmp-' + process.pid, file)
  console.log('[server] SnapMind AI 服务已启动', port)
})
