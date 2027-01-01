import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlobPreconditionFailedError } from '@vercel/blob'
import { fresh, act, personal, advanceSeason } from '../lib/exchange.mjs'
import { addPerson, retireBans } from '../lib/common.mjs'
import { solve, verify } from '../lib/draw.mjs'
import { hosted } from '../lib/hosted.mjs'
import { openStore } from '../lib/store.mjs'
import { domain, project } from '../lib/production.mjs'
import { saveCopy, restoreCopy } from '../scripts/records.mjs'

const digest = (value) => createHash('sha256').update(value).digest('hex')
const tokens = { boss: 'a'.repeat(64), ann: 'b'.repeat(64) }

// Only fictional names. Ann's old list includes a name they now ask for,
// themselves, a repeat and a profile that no longer exists.
function legacy() {
  const s = { ...fresh(), fictional: true }
  const names = { boss: 'Juniper', ann: 'Holly', ben: 'Rowan', cam: 'Sorrel', dot: 'Clover' }
  for (const [id, name] of Object.entries(names))
    s.people[id] = {
      name,
      preferred: '',
      partner: null,
      generation: '',
      active: true,
      bans: [],
      retired: false,
    }
  s.people.ann.bans = ['ben', 'cam', 'ann', 'gone', 'ben']
  s.choices.ann = { want: ['cam'], avoid: ['dot'] }
  s.history[2026] = { ann: 'boss' }
  s.archives[2026] = { phase: 'open', people: structuredClone(s.people) }
  for (const person of Object.keys(tokens)) {
    s.accounts[person + '-login'] = {
      id: person + '-login',
      person,
      email: person + '@example.org',
      admin: person === 'boss',
      salt: '0'.repeat(32),
      proof: '1'.repeat(128),
    }
    s.sessions[digest(tokens[person])] = { id: person + '-login', end: Date.now() + 3600000 }
  }
  return s
}
const converted = { want: ['cam'], avoid: ['dot', 'ben'] }

function memory(state) {
  const store = {
    json: state && JSON.stringify(state),
    version: 1,
    writes: 0,
    conflicts: 0,
    get: async () =>
      store.json
        ? { statusCode: 200, blob: { etag: `"${store.version}"` }, stream: store.json }
        : null,
    put: async (path, json, { ifMatch }) => {
      if (store.conflicts) {
        store.conflicts--
        store.version++
      }
      if (ifMatch && ifMatch !== `"${store.version}"`) throw new BlobPreconditionFailedError()
      store.json = json
      store.version++
      store.writes++
    },
    state: () => JSON.parse(store.json),
  }
  return store
}
const operator = 'fictional-operator'
const preview = {
  VERCEL_ENV: 'preview',
  BUILD_ID: 'test',
  VERCEL_URL: 'trial.example',
  TRIAL_ID: 'legacy',
  OPERATOR_DIGEST: digest(operator),
}
async function request(store, person, op, body, { env = preview, clock } = {}) {
  const origin = 'https://' + (env === preview ? 'trial.example' : domain)
  const respond = hosted(env, store, clock)
  const response = await respond(
    new Request(origin + '/api/' + op, {
      method: body ? 'POST' : 'GET',
      headers: {
        origin,
        cookie: '__Host-draw=' + (tokens[person] || ''),
        'content-type': 'application/json',
        'x-trial-control': operator,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  )
  return { status: response.status, body: await response.json() }
}

test('old lists become the giver’s own avoided names once, and nothing else changes', () => {
  const s = legacy(),
    before = structuredClone(s)
  assert.equal(retireBans(s), true)
  assert.deepEqual(s.choices, { ann: converted })
  assert.ok(!JSON.stringify(s).includes('"bans"'))
  for (const key of ['accounts', 'sessions', 'history', 'events', 'year', 'phase'])
    assert.deepEqual(s[key], before[key])
  for (const people of [before.people, before.archives[2026].people])
    for (const person of Object.values(people)) delete person.bans
  assert.deepEqual(s.people, before.people)
  assert.deepEqual(s.archives, before.archives)
  // A removed name stays removed.
  s.choices.ann.avoid = []
  assert.equal(retireBans(s), false)
  assert.deepEqual(s.choices.ann.avoid, [])
  assert.ok(!Object.hasOwn(s.people[addPerson(s, 'Aspen')], 'bans'))
})

test('ranked wishes survive, and a giver without saved choices gets a valid set', () => {
  const s = legacy()
  s.choices.ann = { want: ['cam', 'boss'], avoid: [], ranked: true }
  s.people.dot.bans = ['ann']
  retireBans(s)
  assert.deepEqual(s.choices.ann, { want: ['cam', 'boss'], avoid: ['ben'], ranked: true })
  assert.deepEqual(s.choices.dot, { want: [], avoid: ['ann'] })
})

test('a pair can still draw each other when an old list names the only option', () => {
  const s = legacy()
  for (const id of ['boss', 'cam', 'dot']) s.people[id].active = false
  retireBans(s)
  const { picks } = solve(s)
  assert.deepEqual(picks, { ann: 'ben', ben: 'ann' })
  assert.equal(verify(s, picks).valid, true)
  assert.equal(verify(s, picks).avoided, 1)
})

test('the local store saves the conversion on a read and keeps a later removal', () => {
  const folder = mkdtempSync(join(tmpdir(), 'legacy-preferences-')),
    file = join(folder, 'draw.db')
  const store = openStore(file),
    raw = new DatabaseSync(file)
  try {
    raw.prepare('UPDATE store SET json=? WHERE id=1').run(JSON.stringify(legacy()))
    const saved = () => JSON.parse(raw.prepare('SELECT json FROM store WHERE id=1').get().json)
    const actor = { person: 'ann' }
    const { mine } = store.run((s) => personal(s, actor), false)
    assert.deepEqual(mine, converted)
    assert.ok(!JSON.stringify(saved()).includes('"bans"'))
    assert.deepEqual(saved().choices.ann, converted)
    store.run((s) => act(s, actor, 'choose', { want: [], avoid: [] }))
    assert.deepEqual(
      store.run((s) => personal(s, actor).mine, false),
      { want: [], avoid: [] },
    )
  } finally {
    raw.close()
    store.close()
    rmSync(folder, { recursive: true })
  }
})

test('the hosted roster never shows a converted list, and only its giver can change it', async () => {
  const store = memory(legacy())
  // Someone else saves first, so the conditional write has to try again.
  store.conflicts = 1
  const admin = await request(store, 'boss', 'view')
  assert.equal(admin.status, 200)
  assert.equal(store.writes, 1)
  assert.deepEqual(store.state().choices.ann, converted)
  assert.ok(!store.json.includes('"bans"'))
  assert.ok(!JSON.stringify(admin.body).includes('"bans"'))
  assert.ok(!JSON.stringify(admin.body).includes('"avoid":["dot"'))
  assert.equal(admin.body.choices, undefined)
  assert.deepEqual(admin.body.mine, { want: [], avoid: [] })
  assert.deepEqual(admin.body.events, [])
  assert.deepEqual((await request(store, 'ann', 'view')).body.mine, converted)
  assert.equal(store.writes, 1)

  // An admin can't recreate a list or reach another person's choices.
  const refused = await request(store, 'boss', 'person', { id: 'ann', bans: ['ben'] })
  assert.equal(refused.status, 400)
  assert.equal(store.writes, 1)
  const old = await request(store, 'boss', 'person', { id: 'ann', bans: [] })
  assert.equal(old.status, 200)
  assert.ok(!store.json.includes('"bans"'))
  await request(store, 'boss', 'choose', { id: 'ann', person: 'ann', want: [], avoid: ['cam'] })
  assert.deepEqual(store.state().choices, { ann: converted, boss: { want: [], avoid: ['cam'] } })

  const removed = await request(store, 'ann', 'choose', { want: ['cam'], avoid: [] })
  assert.equal(removed.status, 200)
  assert.deepEqual((await request(store, 'ann', 'view')).body.mine, { want: ['cam'], avoid: [] })
})

test('hosted backups and restores carry only the converted choices', async () => {
  const source = memory(legacy())
  const { body: copy } = await request(source, 'boss', 'backup', {})
  assert.ok(!JSON.stringify(copy).includes('"bans"'))
  assert.deepEqual(copy.state.choices.ann, converted)
  // A backup made before this change is converted before it is saved.
  for (const state of [copy.state, legacy()]) {
    const target = memory()
    const restored = await request(target, 'boss', 'restore', { format: 1, state })
    assert.equal(restored.status, 200)
    assert.ok(!target.json.includes('"bans"'))
    assert.deepEqual(target.state().choices.ann, converted)
    assert.deepEqual(target.state().accounts, legacy().accounts)
  }
})

test('operator copies convert old files without changing the file they came from', async () => {
  const old = { format: 'fictional-v1', state: legacy() },
    target = memory()
  const before = structuredClone(old)
  await restoreCopy(target, 'legacy', old)
  assert.deepEqual(old, before)
  assert.ok(!target.json.includes('"bans"'))
  assert.deepEqual(target.state().choices.ann, converted)
  const { state } = await saveCopy(memory(legacy()), 'legacy')
  assert.ok(!JSON.stringify(state).includes('"bans"'))
  assert.deepEqual(state.choices.ann, converted)
})

test('before the first app season, conversion leaves passwords, history and the staged year alone', async () => {
  const store = memory({ ...legacy(), fictional: false })
  const env = {
    VERCEL_ENV: 'production',
    VERCEL_PROJECT_ID: project,
    BUILD_ID: 'c'.repeat(40),
    DRAW_SLOT: 'family-test',
  }
  const clock = () => Date.UTC(2026, 11, 10, 17)
  const { status, body } = await request(store, 'ann', 'view', null, { env, clock })
  assert.equal(status, 200)
  assert.equal(body.year, 2026)
  assert.equal(body.historyOnly, true)
  const saved = store.state(),
    before = legacy()
  assert.equal(store.writes, 1)
  assert.deepEqual(saved.choices.ann, converted)
  for (const key of ['year', 'phase', 'accounts', 'history', 'events'])
    assert.deepEqual(saved[key], before[key])
})

test('converted names to avoid carry forward as private, editable requests', () => {
  const s = legacy()
  retireBans(s)
  s.history[2027] = solve(s).picks
  s.phase = 'released'
  const { accounts, history } = structuredClone(s)
  advanceSeason(s, 2028)
  assert.deepEqual(s.choices, { ann: { want: [], avoid: ['dot', 'ben'] } })
  assert.deepEqual(s.accounts, accounts)
  assert.deepEqual(s.history, history)
  assert.ok(!JSON.stringify(s).includes('"bans"'))
  assert.equal(retireBans(s), false)
  act(s, { person: 'ann' }, 'participate', { active: true })
  act(s, { person: 'ann' }, 'choose', { want: [], avoid: [] })
  advanceSeason(s, 2029)
  assert.deepEqual(s.choices, {})
})

test('only the latest names to avoid survive skipped years, a rename and sitting out', () => {
  const s = legacy()
  retireBans(s)
  const actor = { person: 'ann' }
  const choices = { want: ['cam', 'boss'], ranked: true, avoid: ['dot', 'ben'] }
  act(s, actor, 'choose', choices)
  assert.equal(advanceSeason(s, 2027), false)
  assert.deepEqual(personal(s, actor).mine, choices)
  s.people.ben.name = 'Rowan Vale'
  advanceSeason(s, 2028)
  assert.deepEqual(personal(s, actor).mine, { want: [], avoid: ['dot', 'ben'] })
  assert.equal(personal(s, actor).response, 'pending')
  assert.equal(personal(s, actor).names.ben.name, 'Rowan Vale')
  act(s, actor, 'participate', { active: true })
  act(s, actor, 'choose', { want: ['dot'], avoid: ['ben'] })
  act(s, actor, 'participate', { active: false })
  advanceSeason(s, 2029)
  advanceSeason(s, 2032)
  assert.deepEqual(personal(s, actor).mine, { want: [], avoid: ['ben'] })
  assert.equal(personal(s, actor).response, 'pending')
  assert.deepEqual(personal(s, { person: 'boss' }).mine, { want: [], avoid: [] })
  assert.ok(!Object.hasOwn(s.archives[2028], 'choices'))
  for (const id of ['ann', 'ben', 'dot']) s.people[id].active = true
  // With three participants and no recent history there are two valid cycles.
  // Choosing the one that respects the carried request makes the result unique.
  assert.equal(solve(s).picks.ann, 'dot')
})
