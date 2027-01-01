import test from 'node:test'
import assert from 'node:assert/strict'
import { start, client, register } from './helpers.mjs'

test('neither a public visitor nor a member can change the preset list', async (t) => {
  const base = await start(t),
    owner = client(base),
    guest = client(base)
  await register(owner, 'Pine')
  assert.doesNotMatch(JSON.stringify(await guest('view')), /Pine|@/)
  await guest('setup', { email: 'pine@example.org', pass: randomUUID() }, 403)
  const row = { email: 'sky@example.org', name: 'Sky' }
  await guest('person', row, 403)
  await owner('person', row)
  await guest('join', { email: row.email, pass: randomUUID() })
  await guest('person', { ...row, name: 'New' }, 403)
  await guest('approve', {}, 403)
})

import { randomUUID } from 'node:crypto'
test('setup, requests and sign-in require an email with a unique case-insensitive address', async (t) => {
  const base = await start(t)
  const owner = client(base),
    guest = client(base)
  const pass = randomUUID()
  for (const email of [
    undefined,
    'Pine',
    'pine@',
    'a b@example.org',
    'a@b',
    'a@b..org',
    'one@two@three.org',
  ]) {
    await owner('join', { name: 'Pine', email, pass }, 400)
    await owner('login', { email, pass }, 400)
  }
  await owner('join', { name: 'Pine', user: 'Pine', pass }, 400)
  assert.equal((await owner('view')).setup, true)
  await owner('setup', { name: 'Pine', email: '  Pine+Gifts@Example.org ', pass })
  await guest('join', { email: 'pine+gifts@example.org', pass: randomUUID() }, 403)
  await owner('logout')
  await owner('login', { email: 'pine+GIFTS@example.org', pass })
  assert.equal((await owner('view')).role, 'organizer')
  await owner('person', { name: 'Elm', email: 'elm@example.org' })
  await owner('person', { name: 'Sky', email: 'ELM@example.org' }, 400)
  assert.equal((await owner('view')).directory.length, 2)
})

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
test('an approved login and choice survive a server restart', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'christmas-test-'))
  const path = join(dir, 'trial.sqlite')
  const cleanups = []
  t.after(() => {
    for (const fn of cleanups) fn()
    rmSync(dir, { recursive: true, force: true })
  })
  const owner = client(await start({ after: (fn) => cleanups.push(fn) }, path)),
    pass = randomUUID()
  await register(owner, 'Lark', pass)
  await owner('person', { name: 'Sparrow' })
  const other = (await owner('view')).directory.find((p) => !p.owner).id
  await owner('participate', { active: true })
  await owner('choose', { want: [other], avoid: [] })
  cleanups.pop()()
  const again = client(await start({ after: (fn) => cleanups.push(fn) }, path))
  await again('login', { email: 'Lark@example.org', pass })
  assert.deepEqual((await again('view')).mine.want, [other])
})

import { spawnSync } from 'node:child_process'
test('local organizer recovery keeps the original email and invalidates previous sessions', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'christmas-recovery-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const base = await start(t, join(dir, 'christmas.sqlite')),
    owner = client(base)
  await register(owner, 'Snow')
  const id = (await owner('view')).id
  const pass = randomUUID()
  const recover = (email) =>
    spawnSync(process.execPath, ['recover.mjs'], {
      input: JSON.stringify({ email, pass }),
      env: { ...process.env, TRIAL_STORE: dir },
    })
  assert.notEqual(recover('other@example.org').status, 0)
  assert.equal(recover('snow@example.org').status, 0)
  assert.equal((await owner('view')).role, 'public')
  await owner('login', { email: 'snow@example.org', pass })
  assert.equal((await owner('view')).id, id)
})

test('anonymous page assets use neutral branding, with the event name limited to approved profiles', async (t) => {
  const url = await start(t)
  const admin = client(url)
  await register(admin, 'Lark')
  for (const route of ['/', '/app.js', '/app.css', '/gift.svg']) {
    const source = await (await fetch(url + route)).text()
    assert.equal(/Winter Circle/.test(source), false)
  }
  assert.equal((await admin('view')).brand, 'Winter Circle')
})

import { openStore } from '../lib/store.mjs'
import { act } from '../lib/exchange.mjs'
test('pre-release history of unknown origin requires organizer correction', async (t) => {
  const store = openStore(':memory:')
  t.after(() => store.close())
  store.run((state) => {
    delete state.imported
    state.history = { 2026: { fir: 'pine' } }
    state.people = { fir: { name: 'Fir' }, pine: { name: 'Pine' } }
  })
  assert.throws(
    () => store.run((s) => act(s, { person: 'fir' }, 'past', { season: 2026, to: '' })),
    /conflicts with imported history/,
  )
})

test('a read-only welcome load survives a GET-only preview without permitting cross-site reads or writes', async (t) => {
  const base = await start(t)
  const welcome = await fetch(base + '/api/view')
  assert.equal(welcome.status, 200)
  assert.equal(welcome.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await welcome.json(), { role: 'public', setup: true, year: 2027 })
  for (const [path, headers] of [
    ['/api/view', { Origin: 'https://unrelated.invalid' }],
    ['/api/release', {}],
    ['/api/reveal', {}],
    ['/api/join', {}],
  ]) {
    assert.equal((await fetch(base + path, { headers })).status, 403)
  }
})
