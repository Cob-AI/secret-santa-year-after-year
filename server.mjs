import { assets as bundle } from './scripts/build.mjs'
import { site } from './lib/config.mjs'
import { christmasClock } from './lib/calendar.mjs'
import { advanceSeason } from './lib/exchange.mjs'
import { checkDeadline } from './lib/attendance.mjs'
import { openStore } from './lib/store.mjs'
import { createServer } from 'node:http'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { handle } from './lib/access.mjs'
import { Problem, requireThat, check } from './lib/common.mjs'

const assets = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/alerts.js': ['alerts.js', 'text/javascript'],
  '/alerts.js?receipts=1': ['alerts.js', 'text/javascript'],
  '/app.css': ['app.css', 'text/css'],
  '/gift.svg': ['gift.svg', 'image/svg+xml'],
}
export async function listen(port, filename, clock, { shared=false, installed=false, bind='127.0.0.1' }={}) {
  if(shared && (!site.publicUrl || !clock)) throw Error('Configure an HTTPS origin first.')
  const files=bundle()
  const db = openStore(filename)
  if(shared && !db.run(s=>Object.values(s.accounts).some(a=>a.admin && a.proof),false)) {
    db.close()
    throw Error('Set up a local owner first before enabling shared access.')
  }
  const attempts = []
  // A disposable calendar trial uses the same server rules as the family
  // deployment. The ordinary rehearsal keeps its manual season controls.
  function request(key, op, body) {
    return db.run(
      (s) => {
        if (!clock) {
          checkDeadline(s)
          return handle(s, key, op, body)
        }
        const now = clock(),
          calendar = { ...christmasClock(now), now }
        advanceSeason(s, calendar.year)
        checkDeadline(s, calendar)
        const result = handle(s, key, op, body, { calendar, localSetup: !shared })
        if (op==='view' && (installed||shared)) result.fictional=false
        checkDeadline(s, calendar)
        return result
      },
      // A view can be the first request after a redraw deadline.
      !!clock || op !== 'previewList',
    )
  }
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
    )
    res.setHeader('Content-Type', 'application/json')
    try {
      const origin=shared ? site.publicUrl : 'http://127.0.0.1:'+server.address().port
      const host=new URL(origin).host
      if(req.method==='GET' && req.url==='/health'){
        const ok=db.run(s=>!!(s.people && s.accounts && s.history),false)
        res.statusCode=ok?200:503
        return res.end(JSON.stringify({ok}))
      }
      requireThat(req.headers.host === host)
      if (req.method === 'GET' && Object.hasOwn(assets, req.url)) {
        const [file, type] = assets[req.url]
        const bytes = files[file]
        res.setHeader('Content-Type', type + '; charset=utf-8')
        return res.end(bytes)
      }
      const key =
        req.headers.cookie?.match(/(?:^|; *)draw_session=([a-f0-9]{64})(?:;|$)/)?.[1] || ''
      // A preview may deliver assets and reads but drop POST bodies. Only the
      // session's existing view is readable here. A pick still requires reveal.
      if (req.method === 'GET' && req.url === '/api/view') {
        requireThat(
          (!req.headers.origin || req.headers.origin === origin) &&
            (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin') &&
            (!req.headers['sec-fetch-dest'] || req.headers['sec-fetch-dest'] === 'empty'),
        )
        const view = request(key, 'view', {})
        return res.end(JSON.stringify(view))
      }
      requireThat(
        req.method === 'POST' &&
          req.url.startsWith('/api/') &&
          req.headers.origin === origin &&
          req.headers['content-type'] === 'application/json',
      )
      const op = req.url.slice(5)
      if (['login', 'join', 'setup'].includes(op)) {
        while (attempts.length && attempts[0] < Date.now() - 60000) attempts.shift()
        requireThat(attempts.length < 32, 'Too many attempts. Wait one minute and try again.', 429)
        attempts.push(Date.now())
      }
      let raw = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        raw += chunk
        check(raw.length <= 100000, 'Split this submission into smaller entries.')
      }
      let b
      try {
        b = JSON.parse(raw)
      } catch {
        throw new Problem('Invalid submission.')
      }
      check(b && typeof b === 'object' && !Array.isArray(b), 'Invalid submission.')
      const result = request(key, op, b)
      if ('token' in result) {
        res.setHeader(
          'Set-Cookie',
          'draw_session=' +
            result.token +
            (shared ? '; Secure' : '') + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' +
            (result.token ? '43200' : '0'),
        )
        delete result.token
      }
      res.end(JSON.stringify(result))
    } catch (e) {
      const expected = e instanceof Problem
      if (!expected) console.error('Gift draw request failed', e.name, e.code ?? 'unexpected')
      res.statusCode = expected ? e.status : 500
      res.end(
        JSON.stringify({
          error: expected ? e.message : 'Could not complete the request. Refresh and retry.',
        }),
      )
    }
  })
  let timer
  server.once('close', () => { clearInterval(timer); db.close() })
  await new Promise((yes, no) => server.once('error', no).listen(port, bind, yes))
  if (installed && clock) {
    const tick=()=>{
      try {
        db.run(s=>{
          const now=clock(), calendar={ ...christmasClock(now),now }
          advanceSeason(s, calendar.year)
          checkDeadline(s, calendar)
        })
      } catch (err) { console.error('Season check failed',err.name,err.code||'unexpected') }
    }
    tick()
    timer=setInterval(tick,15000)
    timer.unref()
  }
  return server
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077)
  const directory=process.env.SANTA_DATA || 'private'
  const shared=process.env.SANTA_SHARED==='1'
  if(shared && process.env.SANTA_FIRST_CLAIM!=='accepted')
    throw Error('Read the first-claim risk in SECURITY.md before enabling shared access.')
  if(site.push) throw Error('Push is available only with the hosted adapter.')
  mkdirSync(directory,{recursive:true,mode:0o700})
  const server=await listen(Number(process.env.PORT||4177),resolve(directory,'christmas.sqlite'),Date.now,{
    installed:true,shared,bind:process.env.SANTA_CONTAINER==='1'?'0.0.0.0':'127.0.0.1'
  })
  console.log('Secret Santa ready at '+(shared?site.publicUrl:'http://127.0.0.1:'+server.address().port)+'/')
  for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>server.close())
}
