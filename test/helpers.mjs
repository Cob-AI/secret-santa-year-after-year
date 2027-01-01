import { listen } from '../server.mjs'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
export async function start(t, path = ':memory:') {
  const server = await listen(0, path)
  t.after(() => server.close())
  return 'http://127.0.0.1:' + server.address().port
}
export function client(base) {
  let cookie = ''
  return async (op, params = {}, status = 200) => {
    const r = await fetch(base + '/api/' + op, {
      method: 'POST',
      headers: { Cookie: cookie, Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    })
    if (r.headers.has('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]
    const data = await r.json()
    assert.equal(r.status, status, op + ' ' + (data.error || ''))
    return data
  }
}
export async function register(c, name, pass = randomUUID(), email = name + '@example.org') {
  return c('setup', { name, email, pass })
}
