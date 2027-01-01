import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, createHash } from 'node:crypto'
import { BlobPreconditionFailedError } from '@vercel/blob'
import { hosted, readState } from '../lib/hosted.mjs'

// Only the provider boundary is simulated. Match private GET/conditional PUT in @vercel/blob.
function blobs() {
  const saved = new Map()
  return {
    async get(path, opts) {
      assert.equal(opts.access, 'private')
      assert.equal(opts.useCache, false)
      const item = saved.get(path)
      if (!item) return null
      // Vercel's compressed private responses carry weak ETags for larger bodies.
      const compressed = item.body.length > 1024 && opts.headers?.['Accept-Encoding'] !== 'identity'
      return {
        statusCode: 200,
        stream: new Response(item.body).body,
        blob: { etag: compressed ? 'W/' + item.etag : item.etag },
      }
    },
    async put(path, body, opts) {
      assert.equal(opts.access, 'private')
      assert.equal(opts.addRandomSuffix, false)
      const old = saved.get(path)
      if (old && (!opts.allowOverwrite || old.etag !== opts.ifMatch))
        throw new BlobPreconditionFailedError()
      const etag = '"' + randomUUID() + '"'
      saved.set(path, { body, etag })
      return { etag }
    },
  }
}
const secret = randomUUID(),
  host = 'preview.example.org'
const env = {
  VERCEL_ENV: 'preview',
  VERCEL_URL: host,
  TRIAL_ID: 'test',
  OPERATOR_DIGEST: createHash('sha256').update(secret).digest('hex'),
  BUILD_ID: 'test',
}
function profile(fetch, control = false, origin = 'https://' + host) {
  let cookie = ''
  return async (op, params = {}, status = 200, opts = {}) => {
    const read = op === 'view'
    const result = await fetch(
      new Request(origin + '/api/' + op, {
        method: read ? 'GET' : 'POST',
        headers: {
          origin,
          cookie,
          'content-type': 'application/json',
          ...(control ? { 'x-trial-control': secret } : {}),
          ...opts,
        },
        body: read ? undefined : JSON.stringify(params),
      }),
    )
    assert.equal(result.status, status, op + ' status ' + result.status)
    assert.match(result.headers.get('cache-control'), /no-store/)
    const value = result.headers.get('set-cookie')
    if (value) {
      for (const tag of ['Secure', 'HttpOnly', 'SameSite=Strict', 'Path=/'])
        assert.ok(value.includes(tag))
      cookie = value.split(';')[0]
    }
    const json = await result.json()
    assert.equal(json.token, undefined)
    return json
  }
}
const account = (name) => ({ name, email: name + '@example.org', pass: randomUUID() })
test('an empty hosted preview never gives a visitor ownership or accepts a cross-origin write', async () => {
  const store = blobs(),
    user = profile(hosted(env, store))
  await user('view', {}, 503)
  await user('init', {}, 403)
  await profile(hosted(env, store), true)('init')
  assert.equal((await user('view')).setup, false)
  await user('join', account('Fir'), 403, { origin: 'https://unrelated.invalid' })
  await user('join', account('Fir'), 403)
  await user('setup', account('Fir'), 403)
  assert.equal((await user('view')).role, 'public')
  await user('examples', {}, 403)
  await profile(hosted({ ...env, VERCEL_ENV: 'production' }, store))('view', {}, 403)
})

async function ready() {
  const store = blobs(),
    fetch = hosted(env, store),
    control = profile(fetch, true),
    owner = profile(fetch)
  await control('init')
  const organizer = account('Spruce')
  await owner('owner', organizer, 403)
  await control('owner', organizer)
  await owner('login', organizer)
  await owner('participate', { active: true })
  assert.equal((await owner('view')).role, 'organizer')
  return { store, fetch, control, owner }
}
test('only the trusted operator can enroll the first organizer or confirm the same-address recovery', async () => {
  const { owner, fetch, control } = await ready()
  const replacement = profile(fetch)
  await control('owner', account('Another'), 400)
  const changed = account('Spruce')
  await control('owner', changed)
  await replacement('login', changed)
  assert.equal((await owner('view')).role, 'public')
  assert.equal((await replacement('view')).role, 'organizer')
})

test('simultaneous requests cannot overwrite each other and duplicate releases fail closed', async () => {
  const { fetch, owner } = await ready()
  const guests = [profile(fetch), profile(fetch)]
  for (const i of [0, 1]) await owner('person', { ...account('Guest' + i) })
  await Promise.all(guests.map((user, i) => user('join', account('Guest' + i))))
  await Promise.all(guests.map((user) => user('participate', { active: true, year: 2027 })))
  const ids = await Promise.all(guests.map(async (user) => (await user('view')).id))
  await Promise.all(
    guests.map((user, i) =>
      user('reviewHistory', {
        year: 2027,
        changes: [{ season: 2021, previous: '', to: ids[1 - i] }],
      }),
    ),
  )
  for (const [i, user] of guests.entries()) {
    const view = await user('view')
    assert.equal(view.response, 'in')
    assert.equal(view.past[2021].id, ids[1 - i])
  }
  await Promise.all(guests.map((user, i) => user('choose', { want: [ids[1 - i]], avoid: [] })))
  for (const [i, guest] of guests.entries())
    assert.deepEqual((await guest('view')).mine.want, [ids[1 - i]])
  await owner('lock')
  await owner('generate')
  const version = (await owner('view')).draft.version
  await Promise.all([owner('release', { version }), owner('release', { version }, 409)])
  assert.equal((await owner('view')).events.filter((x) => x.action === 'Picks released').length, 1)
})

test('operator can recover the same draw in a separate empty trial only, without carrying over sessions', async () => {
  const { store, owner, control } = await ready()
  const guest = profile(hosted(env, store)),
    accountB = account('Mint')
  await owner('person', { name: 'Mint', email: accountB.email })
  await guest('join', accountB)
  await guest('participate', { active: true })
  await owner('lock')
  await owner('generate')
  await owner('release', { version: (await owner('view')).draft.version })
  const pick = await guest('reveal')
  await owner('backup', {}, 403)
  const saved = await control('backup')
  assert.deepEqual(saved.state.sessions, {})
  assert.equal(saved.state.requests, undefined)
  await control('restore', saved, 409)
  const target = hosted({ ...env, TRIAL_ID: 'restore-test' }, store)
  await profile(target)('restore', saved, 403)
  await profile(target, true)('restore', saved)
  const returning = profile(target)
  await returning('reveal', {}, 403)
  await returning('login', accountB)
  assert.deepEqual(await returning('reveal'), pick)
})

test('private backup preserves an outstanding redraw and admin approval after a restore', async () => {
  const { store, fetch, owner, control } = await ready()
  const guest = profile(fetch),
    login = account('Mint')
  await owner('person', { name: 'Mint', email: login.email })
  await guest('join', login)
  await guest('participate', { active: true })
  await owner('lock')
  await owner('generate')
  await owner('release', { version: (await owner('view')).draft.version })
  await guest('withdraw', { year: 2027 })
  const { state } = await readState(store, 'trials/test/state.json')
  assert.equal(Object.keys(state.redraw.prior).length, 2)
  await owner('openRemote', { year: 2027, redrawId: state.redraw.id })
  assert.equal(state.history[2027], undefined)
  const saved = await control('backup')
  assert.equal(saved.state.repairPrior, undefined)
  assert.deepEqual(saved.state.redraw.prior, state.redraw.prior)
  assert.equal(saved.state.history[2027], undefined)
  const target = hosted({ ...env, TRIAL_ID: 'held-test' }, store)
  await profile(target, true)('restore', saved)
  const returning = profile(target)
  await returning('login', login)
  assert.equal((await returning('view')).repairBlocked, true)
  await returning('reveal', {}, 400)
  assert.equal((await returning('view')).redraw.remoteOffer, true)
  await returning('remoteReply', { year: 2027, redrawId: state.redraw.id, reply: 'yes' })
  assert.equal((await returning('reveal')).name, 'Spruce')
})

test('two people can withdraw at the same moment and both are saved', async () => {
  const { fetch, owner } = await ready()
  const guests = []
  for (const name of ['Mint', 'Fir', 'Star', 'Ice']) {
    const user = profile(fetch),
      login = account(name)
    await owner('person', { name, email: login.email })
    await user('join', login)
    await user('participate', { active: true })
    guests.push(user)
  }
  await owner('lock')
  await owner('generate')
  await owner('release', { version: (await owner('view')).draft.version })
  await Promise.all(guests.slice(0, 2).map((user) => user('withdraw', { year: 2027 })))
  for (const u of [owner, ...guests.slice(2)]) {
    const r = (await u('view')).redraw
    if (r.status === 'pending' && r.invited)
      await u('redrawReply', { year: 2027, redrawId: r.id, reply: 'yes' })
  }
  const { release, attendance } = await owner('view')
  assert.equal(release.valid, true)
  assert.equal(release.count, 3)
  assert.equal(attendance.out, 2)
})

test('distributed request limits protect sign-in and a storage outage cannot grant access', async () => {
  const store = blobs()
  const control = profile(hosted(env, store), true)
  await control('init')
  for (let n = 0; n < 12; n++) await profile(hosted(env, store))('login', {}, 400)
  await profile(hosted(env, store))('login', {}, 429)
  const offline = hosted(env, {
    get: async () => {
      throw Error('storage unavailable')
    },
  })
  await profile(offline)('view', {}, 503)
})

test('require release diagnostics before accepting even a fresh preview', async () => {
  const fetch = hosted({ ...env, BUILD_ID: undefined }, blobs())
  await profile(fetch, true)('init', {}, 403)
})

test('competing first sign-ins can claim a reserved participant only once', async () => {
  const { fetch, owner } = await ready()
  const email = 'rose@example.org'
  await owner('person', { name: 'Rose', email })
  const one = profile(fetch),
    two = profile(fetch)
  await Promise.all([
    one('join', { email, pass: randomUUID() }),
    two('join', { email, pass: randomUUID() }, 403),
  ])
  assert.equal((await one('view')).role, 'member')
  assert.equal((await two('view')).role, 'public')
  assert.equal((await owner('view')).directory.length, 2)
})

const officialOrigin = 'https://exchange.example.org'
const productionEnv = {
  VERCEL_ENV: 'production',
  VERCEL_PROJECT_ID: 'prj_fictional',
  BUILD_ID: 'a'.repeat(40),
  DRAW_SLOT: 'test-run',
}
test('production guests see only the public welcome without a storage read or operator endpoints', async () => {
  let calls = 0
  const none = {
    get() {
      calls++
      throw Error('unexpected read')
    },
  }
  const app = hosted(productionEnv, none)
  const guest = profile(app, true, officialOrigin)
  assert.deepEqual(await guest('view'), {
    role: 'public',
    setup: false,
    year: null,
    fictional: true,
  })
  for (const op of [
    'init',
    'backup',
    'owner',
    'restore',
    'examples',
    'setup',
    'reveal',
    'person',
    'generate',
    'release',
  ])
    await guest(op, {}, 403)
  await guest('join', { email: 'guest@example.com', pass: randomUUID() }, 403)
  await guest('login', account('Fir'), 403, { origin: 'https://unrelated.invalid' })
  await profile(app)('view', {}, 403)
  for (const bad of [
    { VERCEL_PROJECT_ID: 'wrong' },
    { BUILD_ID: 'unknown' },
    { DRAW_SLOT: '../preview' },
    { VERCEL_ENV: 'preview' },
  ])
    await profile(hosted({ ...productionEnv, ...bad }, none), false, officialOrigin)(
      'view',
      {},
      403,
    )
  assert.equal(calls, 0)
})

test('the stable address only opens isolated fictional records and keeps the test roster private', async () => {
  const { store, control } = await ready()
  const { state } = await control('backup')
  const user = profile(hosted(productionEnv, store), false, officialOrigin)
  const organizer = account('Spruce')
  await user('login', organizer, 503)
  const { setOrganizer } = await import('../lib/access.mjs')
  setOrganizer(state, organizer)
  await store.put('fictional/test-run/state.json', JSON.stringify(state), {
    access: 'private',
    addRandomSuffix: false,
  })
  await user('login', organizer, 503)
  state.fictional = true
  const other = blobs()
  await other.put('fictional/test-run/state.json', JSON.stringify(state), {
    access: 'private',
    addRandomSuffix: false,
  })
  const main = hosted(productionEnv, other)
  const admin = profile(main, false, officialOrigin)
  const guest = profile(main, false, officialOrigin)
  await admin('login', organizer)
  assert.equal((await admin('view')).fictional, true)
  await admin('person', { name: 'Fir', email: 'fir@example.com' }, 400)
  await admin('previewList', { text: 'Name,Email\nFir,fir@example.com' }, 400)
  await admin('examples', {}, 403)
  await admin('backup', {}, 403)
  const fir = account('Fir')
  await admin('person', { name: 'Fir', email: fir.email })
  const publicPage = await guest('view')
  assert.doesNotMatch(JSON.stringify(publicPage), /Fir|Spruce|@/)
  assert.equal(publicPage.contactEmail, undefined)
  await guest('join', fir)
  const member = await guest('view')
  assert.equal(member.contactEmail, 'spruce@example.org')
  assert.equal(member.role, 'member')
  assert.equal(member.fictional, true)
  assert.equal(member.directory, undefined)
  await guest('release', {}, 403)
  await guest('reveal', {}, 400)
  await guest('logout')
  assert.deepEqual(await guest('view'), publicPage)
})

test('offline production recovery restores only into an empty slot, retains a release and drops sessions', async () => {
  const { saveCopy, restoreCopy } = await import('../scripts/records.mjs')
  const { store, owner, control, fetch } = await ready()
  const guest = account('Star')
  await owner('person', { name: guest.name, email: guest.email })
  const star = profile(fetch)
  await star('join', guest)
  await star('participate', { active: true })
  await owner('lock')
  await owner('generate')
  await owner('release', { version: (await owner('view')).draft.version })
  const { state } = await control('backup')
  state.fictional = true
  state.sessions.stale = { id: 'old', end: Date.now() + 1000 }
  state.attempts = [{ peer: 'not-for-backups' }]
  await store.put('fictional/first/state.json', JSON.stringify(state), {
    access: 'private',
    addRandomSuffix: false,
  })
  const copy = await saveCopy(store, 'first')
  assert.deepEqual(copy.state.sessions, {})
  assert.deepEqual(copy.state.attempts, [])
  await assert.rejects(() => restoreCopy(store, 'first', copy))
  const bad = structuredClone(copy)
  bad.state.history[bad.state.year] = {}
  await assert.rejects(() => restoreCopy(store, 'recovered', bad))
  const real = structuredClone(copy)
  Object.values(real.state.accounts)[0].email = 'winter@example.com'
  await assert.rejects(() => restoreCopy(store, 'recovered', real))
  await restoreCopy(store, 'recovered', copy)
  const recovered = await saveCopy(store, 'recovered')
  assert.deepEqual(recovered.state.history, state.history)
  const member = profile(
    hosted({ ...productionEnv, DRAW_SLOT: 'recovered' }, store),
    false,
    officialOrigin,
  )
  await member('login', guest)
  assert.equal((await member('reveal')).name, 'Spruce')
})

test('production protects storage before sign-in bursts and never saves invalid sign-outs or unknown accounts', async () => {
  const { control } = await ready()
  const { state } = await control('backup')
  state.fictional = true
  const data = blobs()
  await data.put('fictional/test-run/state.json', JSON.stringify(state), {
    access: 'private',
    addRandomSuffix: false,
  })
  let reads = 0,
    writes = 0
  const observed = {
    async get(...args) {
      reads++
      return data.get(...args)
    },
    async put(...args) {
      writes++
      return data.put(...args)
    },
  }
  const guest = profile(hosted(productionEnv, observed), false, officialOrigin)
  await guest('logout', {}, 200, { cookie: '__Host-draw=' + 'a'.repeat(64) })
  assert.equal(writes, 0)
  for (let n = 0; n < 12; n++) await guest('login', account('Unlisted'), 403)
  assert.equal(writes, 0)
  const prior = reads
  await guest('join', account('Unlisted'), 429)
  assert.equal(reads, prior)
  await guest('login', account('Unlisted'), 403, { 'x-real-ip': '192.0.2.2' })
  assert.equal(reads, prior + 1)
  assert.equal(writes, 0)
})

test('the phone fixture carries only the approved sign-in verifier into a new fictional draw', async () => {
  const { phoneFixture } = await import('../scripts/phones.mjs')
  const { fresh } = await import('../lib/exchange.mjs')
  const { setOrganizer } = await import('../lib/access.mjs')
  const source = fresh(),
    user = account('OriginalAlias')
  const original = setOrganizer(source, user)
  const saved = phoneFixture({ salt: original.salt, proof: original.proof })
  const data = blobs()
  const { restoreCopy } = await import('../scripts/records.mjs')
  await restoreCopy(data, 'test-run', saved)
  assert.equal(JSON.stringify(saved).includes('OriginalAlias'), false)
  assert.equal(JSON.stringify(saved).includes(original.person), false)
  assert.equal(Object.values(saved.state.accounts).length, 21)
  const owner = profile(hosted(productionEnv, data), false, officialOrigin)
  await owner('login', { email: 'organizer@example.org', pass: user.pass })
  const before = await owner('view')
  assert.equal(before.role, 'organizer')
  assert.equal(before.release.count, 19)
  assert.ok(before.release.valid)
  assert.equal(before.name, 'Snowfall')
  assert.equal(before.history, undefined)
  assert.deepEqual(saved.state.sessions, {})
})

test('the two phone testers can review partially filled history, opt in and finish a new draw', async () => {
  const { phoneFixture } = await import('../scripts/phones.mjs')
  const { fresh } = await import('../lib/exchange.mjs')
  const { setOrganizer } = await import('../lib/access.mjs')
  const { restoreCopy } = await import('../scripts/records.mjs')
  const input = account('Workshop')
  const saved = phoneFixture(setOrganizer(fresh(), input), { review: true })
  const store = blobs()
  await restoreCopy(store, 'test-run', saved)
  const site = hosted(productionEnv, store)
  const admin = profile(site, false, officialOrigin),
    guest = profile(site, false, officialOrigin)
  const credentials = { email: 'organizer@example.org', pass: input.pass }
  assert.equal((await admin('login', credentials)).offerReview, true)
  const state = await admin('view')
  assert.equal(state.phase, 'open')
  const second = state.directory.find((x) => x.name === 'Flurry')
  assert.equal(second.linked, false)
  assert.equal((await guest('join', { email: second.email, pass: randomUUID() })).offerReview, true)
  const first = await guest('view')
  assert.equal(first.past[2026].name, 'Chestnut')
  assert.equal(state.past[2026].name, 'Nougat')
  assert.equal(first.past[2025], undefined)
  await guest('reviewHistory', { changes: [{ season: 2025, previous: '', to: state.id }] })
  // These fictional spouses now conflict with the 2027 exchange.
  assert.equal((await admin('view')).health.spouseConflict, true)
  await admin('lock')
  await admin('generate', {}, 400)
  await admin('reopen')
  const corrected = state.directory.find((row) => row.name === 'Frost')
  await guest('reviewHistory', {
    changes: [{ season: 2025, previous: state.id, to: corrected.id }],
  })
  assert.equal((await admin('view')).health.spousePairs, 3)
  await admin('lock')
  await admin('generate')
  const { draft } = await admin('view')
  assert.equal(draft.report.count, 19)
  await admin('release', { version: draft.version })
  assert.equal((await guest('reveal')).name, 'Snowfall')
  assert.equal((await admin('reveal')).name, 'Flurry')
})

test('the live family store is isolated, requires a listed address and never treats login as a yes', async () => {
  const { familyCopy } = await import('../scripts/family.mjs')
  const { fresh } = await import('../lib/exchange.mjs')
  const { setOrganizer } = await import('../lib/access.mjs')
  const { restoreCopy, saveCopy } = await import('../scripts/records.mjs')
  const credentials = account('Workshop')
  const old = setOrganizer(fresh(), credentials)
  const source = {
    text: 'Name,Email,Partner,2026 name,2025 name\nPine,pine@example.net,Fern,Ice?,\nFern,fern@example.net,Pine,,\nIce,,,Fern,',
    profiles: 3,
    emails: 2,
    picks: 2,
    unresolved: [],
  }
  assert.throws(
    () => familyCopy(source, { organizer: 'Pine', exclude: [['Pine', 'Ice']] }, old),
    /no longer supported/,
  )
  const copy = familyCopy(source, { organizer: 'Pine', exclude: [] }, old)
  const store = blobs()
  await assert.rejects(() => restoreCopy(store, 'test-run', copy))
  const slot = 'family-check'
  await restoreCopy(store, slot, copy)
  const now = () => Date.parse('2027-08-01T10:00:00Z')
  const app = hosted({ ...productionEnv, DRAW_SLOT: slot }, store, now)
  const owner = profile(app, false, officialOrigin),
    user = profile(app, false, officialOrigin)
  assert.deepEqual(await user('view'), {
    role: 'public',
    setup: false,
    year: 2027,
    changesInMs: Date.parse('2027-12-26T05:00:00Z') - now(),
    fictional: false,
  })
  await user('join', account('Unknown'), 403)
  await user('join', { ...account('Pine'), email: 'pine@example.net' }, 403)
  await user('login', credentials, 403)
  await owner('login', { email: 'pine@example.net', pass: credentials.pass })
  const v = await owner('view')
  assert.equal(v.role, 'organizer')
  assert.equal(v.past[2026].name, 'Ice')
  assert.equal(v.fictional, false)
  assert.deepEqual(v.attendance, { in: 0, out: 0, pending: 3 })
  const login = { email: 'fern@example.net', pass: randomUUID() }
  await user('join', login)
  const m = await user('view')
  assert.equal(m.response, 'pending')
  assert.deepEqual(m.past, {})
  assert.ok(Object.values(v.people).every((p) => !Object.hasOwn(p, 'bans')))
  assert.deepEqual(v.mine.avoid, [])
  assert.equal(m.directory, undefined)
  assert.equal(m.people, undefined)
  assert.equal(Object.keys(m.names).length, 3)
  await user('join', login, 403)
  await user('participate', { active: true }, 400)
  assert.equal((await user('view')).response, 'pending')
  await user('participate', { year: 2027, active: true })
  assert.deepEqual((await owner('view')).attendance, { in: 1, out: 0, pending: 2 })
  await owner('examples', {}, 403)
  const backup = await saveCopy(store, slot)
  assert.deepEqual(backup.state.sessions, {})
  assert.equal(backup.format, 'family-v1')
  await restoreCopy(store, 'family-recovery', backup)
  await assert.rejects(() => restoreCopy(store, 'family-recovery', backup))
  const recovered = profile(
    hosted({ ...productionEnv, DRAW_SLOT: 'family-recovery' }, store, now),
    false,
    officialOrigin,
  )
  await recovered('login', login)
  assert.equal((await recovered('view')).response, 'in')
})

test('Christmas changes at Toronto midnight on December 26 with no sign-in or database reads', async () => {
  let clock
  const site = hosted({ ...productionEnv, DRAW_SLOT: 'family-calendar' }, {}, () =>
    Date.parse(clock),
  )
  const guest = profile(site, false, officialOrigin)
  for (const [instant, year] of [
    ['2026-12-24T20:00:00Z', 2026],
    ['2026-12-26T04:59:59.999Z', 2026],
    ['2026-12-26T05:00:00Z', 2027],
    ['2027-01-01T00:00:00Z', 2027],
    ['2028-02-29T12:00:00Z', 2028],
    ['2030-12-26T05:00:00Z', 2031],
  ]) {
    clock = instant
    const current = await guest('view')
    assert.equal(current.year, year)
    assert.equal(current.changesInMs, Date.parse(year + '-12-26T05:00:00Z') - Date.parse(instant))
  }
})

async function throughChristmas(store = blobs(), extra = {}, deliver) {
  const { familyCopy } = await import('../scripts/family.mjs')
  const { setOrganizer } = await import('../lib/access.mjs')
  const { fresh } = await import('../lib/exchange.mjs')
  const { restoreCopy, saveCopy } = await import('../scripts/records.mjs')
  const ownerLogin = account('Fir'),
    guestLogin = account('Mint')
  const old = setOrganizer(fresh(), ownerLogin)
  const slot = 'family-season'
  const copy = familyCopy(
    {
      text: 'Name,Email,2026 name\nFir,fir@example.org,Snow\nMint,mint@example.org,\nSnow,,',
      profiles: 3,
      emails: 2,
      picks: 1,
      unresolved: [],
    },
    { organizer: 'Fir' },
    old,
  )
  await restoreCopy(store, slot, copy)
  let instant = '2026-12-25T23:00:00-05:00'
  const site = hosted(
    { ...productionEnv, DRAW_SLOT: slot, ...extra },
    store,
    () => Date.parse(instant),
    deliver,
  )
  const owner = profile(site, false, officialOrigin),
    guest = profile(site, false, officialOrigin)
  await owner('login', ownerLogin)
  await guest('join', guestLogin)
  return {
    owner,
    guest,
    site,
    at: (date) => {
      instant = date
    },
    backup: async () => (await saveCopy(store, slot)).state,
  }
}
test('the first Christmas keeps 2026 picks editable without opening a second draw', async () => {
  const { owner, guest, at } = await throughChristmas()
  const current = await owner('view')
  assert.equal(current.year, 2026)
  assert.equal(current.historyOnly, true)
  assert.equal(current.past[2026].name, 'Snow')
  await guest('reviewHistory', {
    year: 2026,
    changes: [{ season: 2026, previous: '', to: current.id }],
  })
  assert.equal((await guest('view')).past[2026].name, 'Fir')
  await guest('participate', { active: true, year: 2026 }, 400)
  await owner('lock', { year: 2026 }, 400)
  await owner('rollover', { year: 2026 }, 400)
  at('2026-12-26T00:00:00-05:00')
  const next = await guest('view')
  assert.equal(next.year, 2027)
  assert.equal(next.phase, 'open')
  assert.equal(next.response, 'pending')
  assert.equal(next.past[2026].name, 'Fir')
  await guest('participate', { year: 2026, active: true }, 400)
  await guest('participate', { year: 2027, active: true })
  assert.equal((await guest('view')).response, 'in')
})

test('December 26 archives a released Christmas once even when both visitors arrive together', async () => {
  const { owner, guest, at, backup } = await throughChristmas()
  at('2027-10-04T10:00:00-04:00')
  for (const user of [owner, guest]) await user('participate', { year: 2027, active: true })
  const g = await guest('view')
  await owner('choose', { year: 2027, want: [g.id], avoid: [] })
  await replyFor(owner, 'Snow', 'out')
  await decide(owner, 'start')
  at('2027-10-04T11:00:00-04:00')
  assert.equal((await owner('view')).phase, 'released')
  await owner('rollover', { year: 2027 }, 400)
  await guest('reviewHistory', {
    year: 2027,
    changes: [{ season: 2025, previous: '', to: (await owner('view')).id }],
  })
  at('2027-12-25T23:59:59.999-05:00')
  assert.equal((await guest('reveal', { year: 2027 })).name, 'Fir')
  at('2027-12-26T00:00:00-05:00')
  const [next, member] = await Promise.all([owner('view'), guest('view')])
  assert.equal(next.year, 2028)
  assert.equal(next.phase, 'open')
  assert.deepEqual(next.mine, { want: [], avoid: [] })
  assert.deepEqual(next.attendance, { in: 0, out: 0, pending: 3 })
  assert.equal(member.past[2027].name, 'Fir')
  assert.equal(member.past[2025].name, 'Fir')
  assert.equal(next.past[2026].name, 'Snow')
  assert.equal((await backup()).year, 2028)
  await guest('reveal', { year: 2027 }, 400)
  await guest('participate', { year: 2027, active: true }, 400)
  await guest('participate', { year: 2028, active: true })
  at('2028-01-01T00:00:00-05:00')
  assert.equal((await guest('view')).response, 'in')
  assert.equal(
    (await owner('view')).events.filter((e) => e.action === 'New season opened').length,
    1,
  )
})

test('after idle years an unfinished timer never becomes a real pick, even on a first write', async () => {
  const { owner, guest, at, backup } = await throughChristmas()
  at('2027-10-01T15:00:00Z')
  for (const who of [owner, guest]) await who('participate', { year: 2027, active: true })
  await replyFor(owner, 'Snow', 'out')
  await decide(owner, 'schedule', { start: '2027-12-23T19:00' })
  at('2029-12-26T05:00:01Z')
  await owner('release', { year: 2027, version: 'stale' }, 400)
  await guest('participate', { year: 2030, active: true })
  const result = await owner('view')
  assert.equal(result.year, 2030)
  assert.equal(result.phase, 'open')
  assert.equal(result.draft, undefined)
  assert.equal(result.past[2027], undefined)
  assert.equal(result.past[2026].name, 'Snow')
  assert.deepEqual(result.attendance, { in: 1, out: 0, pending: 2 })
  const saved = await backup()
  assert.equal(saved.archives[2027].phase, 'open')
  assert.equal(saved.history[2027], undefined)
})

test('a reply sent before midnight cannot overwrite the new season after a competing save', async () => {
  const store = blobs()
  const { owner, guest, at } = await throughChristmas(store)
  at('2027-12-25T23:59:59-05:00')
  await decide(owner, 'all')
  const write = store.put
  const waiting = Promise.withResolvers(),
    resume = Promise.withResolvers()
  store.put = async (...args) => {
    store.put = write
    waiting.resolve()
    await resume.promise
    return write(...args)
  }
  const oldReply = guest('participate', { year: 2027, active: true }, 409)
  await waiting.promise
  at('2027-12-26T00:00:00-05:00')
  await owner('participate', { year: 2028, active: true })
  resume.resolve()
  await oldReply
  assert.equal((await guest('view')).response, 'pending')
  assert.deepEqual((await owner('view')).attendance, { in: 1, out: 0, pending: 2 })
})

test('members see current replies and admins but only their own history and choices', async () => {
  const { owner, guest, at } = await throughChristmas()
  assert.equal(
    (await guest('view')).family.every((p) => !p.response),
    true,
  )
  at('2026-12-26T05:00:00Z')
  await owner('participate', { year: 2027, active: true })
  await guest('participate', { year: 2027, active: false })
  const mine = await guest('view')
  assert.deepEqual(
    mine.family.map((p) => [p.name, p.response, p.role]),
    [
      ['Fir', 'in', 'owner'],
      ['Mint', 'out', 'member'],
      ['Snow', 'pending', 'member'],
    ],
  )
  assert.deepEqual(mine.past, {})
  for (const p of mine.family)
    assert.deepEqual(Object.keys(p).sort(), ['id', 'name', 'response', 'role'])
  assert.equal(mine.directory, undefined)
  assert.equal(mine.management, undefined)
  assert.equal(mine.people, undefined)
  // The super admin's address is the only one a member receives.
  assert.equal(mine.contactEmail, 'fir@example.org')
  assert.deepEqual(JSON.stringify(mine).match(/[^\s"]+@[^\s"]+/g), ['fir@example.org'])
})

async function released(store) {
  const season = await throughChristmas(store)
  const { owner, guest, at } = season
  at('2027-10-13T10:00:00-04:00')
  for (const who of [owner, guest]) await who('participate', { year: 2027, active: true })
  await replyFor(owner, 'Snow', 'in')
  await guest('withdraw', { year: 2027 }, 400)
  at('2027-10-13T11:00:00-04:00')
  assert.equal((await guest('view')).phase, 'released')
  return season
}
test('a family draw on hold recovers when someone returns, and only picks that stood cross Christmas', async () => {
  const store = blobs()
  const { owner, guest, at, backup } = await released(store)
  const raw = async () => (await readState(store, 'family/family-season/state.json')).state
  // Fir drew Snow in 2026, so Fir and Snow cannot exchange gifts without Mint.
  const snow = (await owner('view')).family.find((p) => p.name === 'Snow').id
  await guest('withdraw', { year: 2027, out: snow }, 403)
  await guest('withdraw', {}, 400)
  await guest('withdraw', { year: 2026 }, 400)
  const alerts = (await owner('view')).management.alerts
  await guest('withdraw', { year: 2027 })
  assert.equal(Object.keys((await raw()).redraw.prior).length, 3)
  const copy = await backup()
  assert.equal(copy.redraw.status, 'pending')
  assert.equal(copy.repairPrior, undefined)
  assert.equal(copy.history[2027], undefined)
  at('2027-10-20T11:00:00-04:00')
  for (const who of [owner, guest]) {
    const view = await who('view')
    assert.equal(view.repairBlocked, true)
    assert.equal(view.phase, 'locked')
    assert.doesNotMatch(JSON.stringify(view), /repairPrior/)
    await who('reveal', { year: 2027 }, 400)
  }
  const refreshed = await owner('view')
  assert.equal(refreshed.management.alerts.length, alerts.length + 2)
  assert.equal(refreshed.management.alerts[0].type, 'redrawFollowup')
  await owner('reopen', { year: 2027 }, 400)
  await guest('volunteer', { year: 2027 }, 400)
  await authorizeReturn(owner, guest)
  assert.equal((await owner('view')).redraw.kind, 'remote')
  assert.equal((await owner('reveal', { year: 2027 })).name, 'Mint')
  assert.equal((await guest('reveal', { year: 2027 })).name, 'Snow')
  await guest('withdraw', { year: 2027 })
  at('2027-12-26T00:00:00-05:00')
  await guest('volunteer', { year: 2027 }, 400)
  await guest('volunteer', { year: 2028 }, 400)
  await guest('participate', { year: 2028, active: true })
  const next = await owner('view')
  assert.equal(next.phase, 'open')
  assert.equal(next.repairBlocked, false)
  assert.equal(next.drawUpdated, false)
  // Fir's recipient left. Snow's didn't, so Snow is still protected from a repeat.
  assert.equal(next.past[2027], undefined)
  assert.equal(next.management.alerts[0].type, 'redraw')
  const state = await raw()
  for (const key of ['repair', 'repairBlocked', 'repairPrior', 'drawUpdated', 'redraw'])
    assert.equal(Object.hasOwn(state, key), false)
  assert.deepEqual(state.history[2027], { [snow]: next.id })
  assert.deepEqual(state.archives[2027].kept, { [snow]: next.id })
  assert.equal(state.archives[2027].picks, undefined)
})

test('a backup of an older hold keeps what it needs to become a redraw, and stays closed without it', async () => {
  const { saveCopy, restoreCopy } = await import('../scripts/records.mjs')
  const store = blobs()
  const { guest } = await released(store)
  const mint = (await guest('view')).id
  const copy = await saveCopy(store, 'family-season')
  const { state } = copy
  const prior = state.history[2027]
  delete state.history[2027]
  state.people[mint].active = false
  Object.assign(state, { phase: 'locked', repairBlocked: true, repairPrior: prior })
  const token = randomUUID()
  const checked = async (slot, saved) => {
    await restoreCopy(store, slot, saved)
    const site = hosted({ ...productionEnv, DRAW_SLOT: slot, CRON_SECRET: token }, store, () =>
      Date.parse('2027-10-14T10:00:00-04:00'),
    )
    const headers = { authorization: 'Bearer ' + token }
    const result = await site(new Request(officialOrigin + '/api/daily', { headers }))
    assert.equal(result.status, 200)
    return (await readState(store, 'family/' + slot + '/state.json')).state
  }
  await restoreCopy(store, 'family-held', copy)
  const again = await saveCopy(store, 'family-held')
  assert.deepEqual(again.state.repairPrior, prior)
  const held = await checked('family-resumed', again)
  assert.equal(held.redraw.status, 'pending')
  assert.deepEqual(held.redraw.prior, prior)
  assert.equal(held.repairPrior, undefined)

  delete again.state.repairPrior
  const closed = await checked('family-closed', again)
  assert.equal(closed.phase, 'locked')
  assert.equal(closed.redraw, undefined)
  assert.equal(closed.history[2027], undefined)
})

async function authorizeReturn(owner, member) {
  const redrawId = (await owner('view')).redraw.id
  await owner('openRemote', { year: 2027, redrawId })
  await member('remoteReply', { year: 2027, redrawId, reply: 'yes' })
}

test('concurrent withdrawals survive a hold while duplicate edits are rejected', async () => {
  const store = blobs()
  const { owner, guest } = await released(store)
  const write = store.put
  const waiting = Promise.withResolvers(),
    resume = Promise.withResolvers()
  store.put = async (...args) => {
    store.put = write
    waiting.resolve()
    await resume.promise
    return write(...args)
  }
  const pending = owner('withdraw', { year: 2027 })
  await waiting.promise
  await guest('withdraw', { year: 2027 })
  const before = (await guest('view')).redraw
  assert.equal(before.status, 'pending')
  resume.resolve()
  await pending
  const held = await owner('view')
  assert.equal(held.repairBlocked, true)
  assert.deepEqual(held.attendance, { in: 1, out: 2, pending: 0 })
  assert.notEqual(held.redraw.id, before.id)
  await owner('openRemote', { year: 2027, redrawId: before.id }, 409)
  await owner('withdraw', { year: 2027 }, 400)
})

test('remote participation requires an admin offer, a current cycle and the volunteer’s own yes', async () => {
  const { owner, guest } = await released(blobs())
  await guest('withdraw', { year: 2027 })
  const { redraw } = await owner('view')
  const args = { year: 2027, redrawId: redraw.id, reply: 'yes' }
  await guest('remoteReply', args, 403)
  await guest('openRemote', args, 403)
  await guest('volunteer', { year: 2027 }, 400)
  await owner('openRemote', args)
  await owner('remoteReply', args, 403)
  await guest('remoteReply', args)
  assert.equal((await guest('view')).phase, 'released')
  await guest('remoteReply', args, 409)
  assert.equal((await guest('view')).response, 'in')
})
test('a delegated admin’s withdrawal for someone else updates the family draw and only the new picks are archived', async () => {
  const { owner, guest, at } = await released(blobs())
  const { rosterVersion: version, family } = await owner('view')
  const [, mint, snow] = family.map((p) => p.id)
  await owner('setAdmin', { year: 2027, person: mint, enabled: true, version })
  await guest('withdraw', { year: 2027, out: snow })
  const view = await owner('view')
  assert.equal(view.phase, 'released')
  assert.equal(view.drawUpdated, false)
  assert.equal((await guest('view')).drawUpdated, true)
  assert.equal(view.release.count, 2)
  assert.equal(view.family.find((p) => p.id === snow).submittedBy, 'Mint')
  assert.equal((await guest('reveal', { year: 2027 })).name, 'Fir')
  at('2027-12-26T00:00:00-05:00')
  const next = await guest('view')
  assert.equal(next.drawUpdated, false)
  assert.equal(next.past[2027].name, 'Fir')
  assert.equal(
    next.family.some((p) => p.submittedBy),
    false,
  )
})

test('only the owner appoints admins; a delegated admin can record attendance but cannot reset a login or see exclusions', async () => {
  const { owner, guest, at } = await throughChristmas()
  const who = (await guest('view')).id
  const promotion = {
    year: 2026,
    person: who,
    enabled: true,
    version: (await owner('view')).rosterVersion,
  }
  await guest('setAdmin', promotion, 403)
  await owner('setAdmin', promotion)
  const before = await guest('view')
  assert.equal(before.family.find((x) => x.id === who).role, 'admin')
  assert.equal(before.management.owner, false)
  assert.equal(before.people, undefined)
  assert.equal(before.directory, undefined)
  assert.equal(before.inbox, undefined)
  await guest('manageAccess', { year: 2026, person: who }, 403)
  await guest('setAdmin', { ...promotion, enabled: false }, 403)
  at('2027-04-03T12:00:00Z')
  const profile = await guest('view')
  const snow = profile.family.find((p) => p.name === 'Snow')
  const edit = { year: 2027, person: snow.id, response: 'in', version: profile.management.version }
  await guest('setReply', edit)
  await guest('setReply', { ...edit, response: 'out' }, 409)
  const updated = await owner('view')
  assert.equal(updated.family.find((p) => p.id === snow.id).response, 'in')
  assert.equal(updated.response, 'pending')
  assert.equal((await guest('view')).response, 'pending')
  await owner('setAdmin', {
    ...promotion,
    enabled: false,
    year: 2027,
    version: updated.rosterVersion,
  })
  assert.equal((await guest('view')).management, undefined)
  await guest('setReply', edit, 403)
  await owner(
    'setAdmin',
    {
      year: 2027,
      person: updated.id,
      enabled: false,
      version: (await owner('view')).rosterVersion,
    },
    400,
  )
})

test('everyone has until Tuesday evening after Canadian Thanksgiving to reply in Toronto', async () => {
  const { owner, guest, at } = await throughChristmas()
  const preview = await owner('view')
  assert.equal(preview.season.stage, 'history')
  assert.equal(preview.season.deadline, '2027-10-12')
  at('2027-10-12T18:59:59.999-04:00')
  const current = await guest('view')
  assert.equal(current.season.stage, 'open')
  assert.equal(current.season.deadline, '2027-10-12')
  assert.equal(current.season.checkInMs, 1)
  at('2028-04-01T00:00:00-04:00')
  assert.equal((await owner('view')).season.deadline, '2028-10-10')
  at('2029-05-01T00:00:00-04:00')
  assert.equal((await guest('view')).season.deadline, '2029-10-09')
})

async function decide(admin, mode, extra = {}) {
  const view = await admin('view')
  return admin('setWindow', { year: view.year, version: view.management.version, mode, ...extra })
}
async function replyFor(admin, name, response) {
  const view = await admin('view')
  const person = view.family.find((p) => p.name === name).id
  await admin('setReply', { year: view.year, version: view.management.version, person, response })
}
test('at the deadline a complete roster gets a verified private draw, without an organizer login', async () => {
  const { owner, guest, at, backup } = await throughChristmas()
  at('2027-10-11T10:00:00-04:00')
  for (const who of [owner, guest]) await who('participate', { year: 2027, active: true })
  await replyFor(owner, 'Snow', 'out')
  assert.equal((await guest('view')).phase, 'open')
  at('2027-10-12T19:00:00-04:00')
  const waiting = await guest('view')
  assert.equal(waiting.season.stage, 'countdown')
  assert.equal(waiting.season.start, Date.parse('2027-10-12T19:00:00-04:00'))
  at('2027-10-12T19:00:00-04:00')
  assert.equal((await guest('view')).season.checkInMs, 3600000)
  at('2027-10-12T19:59:59.999-04:00')
  await guest('reveal', { year: 2027 }, 400)
  at('2027-10-12T20:00:00-04:00')
  const [member, host] = await Promise.all([guest('view'), owner('view')])
  assert.equal(member.phase, 'released')
  assert.equal(host.release.valid, true)
  assert.equal(member.history, undefined)
  assert.equal(member.past[2027], undefined)
  assert.equal((await guest('reveal', { year: 2027 })).name, 'Fir')
  assert.equal((await backup()).phase, 'released')
})
test('an early draw warning reaches both admin roles after the last reply and clears on correction', async () => {
  const { owner, guest, at, site } = await throughChristmas()
  at('2027-09-03T12:00:00-04:00')
  const member = profile(site, false, officialOrigin)
  await owner('person', {year:2027,name:'Oak',email:'oak@example.org'})
  await member('join', account('Oak'))
  const g = await guest('view')
  await owner('setAdmin',{year:2027,person:g.id,enabled:true,version:(await owner('view')).rosterVersion})
  await replyFor(owner, 'Snow', 'in')
  await replyFor(owner, 'Fir', 'in')
  await replyFor(owner, 'Mint', 'out')
  for (const admin of [owner, guest]) assert.equal((await admin('view')).management.drawWarning,undefined)
  await member('participate',{year:2027,active:false})
  for (const admin of [owner, guest]) {
    const v = await admin('view')
    assert.equal(v.season.stage, 'open')
    assert.deepEqual(v.management.drawWarning, ['history'])
  }
  const other = await member('view')
  assert.equal(other.management,undefined)
  assert.doesNotMatch(JSON.stringify(other),/drawWarning|remedies|shortage/)
  await owner('reveal',{year:2027},400)
  await replyFor(guest, 'Oak', 'pending')
  assert.equal((await owner('view')).management.drawWarning,undefined)
  await replyFor(guest, 'Oak', 'out')
  assert.deepEqual((await guest('view')).management.drawWarning,['history'])
  await owner('reviewHistory', {year:2027,changes:[{season:2026,previous:(await owner('view')).past[2026].id,to:''}]})
  for (const admin of [owner, guest]) assert.equal((await admin('view')).management.drawWarning,undefined)
})

test('early warning uses the existing owner alert only on entry, never for a valid forced draw', async () => {
  const { generateVAPIDKeys } = await import('web-push')
  const keys = generateVAPIDKeys(), sent = []
  const { owner, guest, at } = await throughChristmas(
    blobs(), { DRAW_PUSH: JSON.stringify(keys) }, async (_device, payload) => sent.push(payload),
  )
  at('2027-09-01T10:00:00-04:00')
  await owner('alerts', {year:2027,subscription:{
    endpoint:'https://fcm.googleapis.com/fcm/send/fictional',
    keys:{p256dh:keys.publicKey,auth:'A'.repeat(22)},
  }})
  await replyFor(owner, 'Snow', 'out')
  await owner('participate',{year:2027,active:true})
  await guest('participate',{year:2027,active:true})
  // Exactly one assignment works and a private avoid cannot be honoured.
  const g = await guest('view')
  await owner('choose',{year:2027,want:[],avoid:[g.id]})
  assert.equal((await owner('view')).management.drawWarning, undefined)
  assert.deepEqual(sent,[])
  await guest('participate',{year:2027,active:false})
  assert.deepEqual((await owner('view')).management.drawWarning,['single'])
  await guest('participate',{year:2027,active:false})
  await owner('view')
  assert.deepEqual(sent,['attention'])
  await replyFor(owner,'Mint','pending')
  assert.equal((await owner('view')).management.drawWarning,undefined)
  await replyFor(owner,'Mint','out')
  assert.deepEqual((await owner('view')).management.drawWarning,['single'])
  assert.deepEqual(sent,['attention','attention'])
  await guest('participate',{year:2027,active:true})
  assert.equal((await owner('view')).management.drawWarning, undefined)
  at('2027-10-12T19:00:00-04:00')
  const end=(await owner('view')).season.end
  await replyFor(owner, 'Snow', 'in')
  await guest('participate',{year:2027,active:false})
  assert.deepEqual((await owner('view')).management.drawWarning,['history'])
  assert.deepEqual(sent,['attention','attention','attention'])
  assert.equal((await owner('view')).season.end,end)
  at('2027-10-12T20:00:00-04:00')
  const blocked=await owner('view')
  assert.equal(blocked.season.stage,'blocked')
  assert.equal(blocked.management.drawWarning,undefined)
  assert.deepEqual(sent,['attention','attention','attention','blocked'])
  await guest('reveal',{year:2027},400)
})

test('early warning updates after partner, special rule and private request changes without showing a match', async () => {
  const { owner, guest, at } = await throughChristmas()
  at('2027-08-03T12:00:00-04:00')
  const fir = (await owner('view')).id, mint = (await guest('view')).id
  const warn = async () => (await owner('view')).management.drawWarning
  for (const name of ['Mint','Snow','Fir']) await replyFor(owner, name, 'out')
  assert.deepEqual(await warn(),['empty'])
  for (const user of [guest,owner]) await user('participate',{year:2027,active:true})
  assert.equal(await warn(),undefined)
  await owner('person',{year:2027,id:fir,partner:mint})
  assert.deepEqual(await warn(),['partner'])
  await owner('choose',{year:2027,want:[mint],avoid:[]})
  assert.deepEqual(await warn(),['partner'])
  await guest('choose',{year:2027,want:[fir],avoid:[]})
  assert.equal(await warn(),undefined)
  await owner('person',{year:2027,id:fir,generation:'older'})
  await owner('person',{year:2027,id:mint,generation:'older'})
  await owner('reviewHistory',{year:2027,changes:[{season:2025,previous:'',to:mint}]})
  assert.deepEqual(await warn(),['paired'])
  assert.equal((await guest('view')).management,undefined)
  await owner('reveal',{year:2027},400)
})

test('missing replies pause the draw for an admin; impossible assignments stay private and can be repaired', async () => {
  const { owner, guest, at } = await throughChristmas()
  at('2027-10-13T00:00:00-04:00')
  assert.equal((await guest('view')).season.stage, 'decision')
  await guest('participate', { year: 2027, active: true })
  await guest('setWindow', { year: 2027, mode: 'close' }, 403)
  await replyFor(owner, 'Snow', 'out')
  at('2027-10-13T10:30:00-04:00')
  assert.equal((await owner('view')).season.stage, 'decision')
  await replyFor(owner, 'Fir', 'out')
  assert.equal((await guest('view')).season.checkInMs, 3600000)
  at('2027-10-13T11:30:00-04:00')
  assert.equal((await owner('view')).season.stage, 'blocked')
  await guest('reveal', { year: 2027 }, 400)
  await replyFor(owner, 'Fir', 'in')
  await decide(owner, 'start')
  at('2027-10-13T12:30:00-04:00')
  assert.equal((await guest('view')).phase, 'released')
  await guest('participate', { year: 2027, active: false }, 400)
})

test('legacy selected people requests are rejected and waiting for everyone still requires the last reply', async () => {
  const { owner, guest, at } = await throughChristmas()
  at('2027-01-01T15:00:00Z')
  const g = await guest('view')
  const o = await owner('view')
  await owner('setAdmin', { year: 2027, enabled: true, person: g.id, version: o.rosterVersion })
  at('2027-10-13T04:00:01Z')
  const before = await guest('view')
  await guest('setWindow', {
    year: 2027, mode: 'people', people: [o.id, g.id], version: before.management.version,
  }, 400)
  assert.equal((await guest('view')).season.mode, 'default')
  await decide(guest, 'all')
  assert.equal((await guest('view')).season.mode, 'all')
  await owner('participate', { year: 2027, active: true })
  assert.equal((await guest('view')).phase, 'open')
  await guest('participate', { year: 2027, active: true })
  assert.equal((await owner('view')).season.stage, 'open')
  await owner(
    'setWindow',
    { year: 2027, version: (await owner('view')).management.version, mode: 'start' },
    400,
  )
  for (const actor of [owner, guest])
    await actor(
      'setWindow',
      {
        year: 2027,
        mode: 'start',
        version: (await actor('view')).management.version,
        confirmPending: true,
      },
      400,
    )
  await replyFor(owner, 'Snow', 'out')
  at('2027-10-13T13:00:02Z')
  assert.equal((await owner('view')).phase, 'released')
  assert.equal((await guest('reveal', { year: 2027 })).name, 'Fir')
  at('2027-12-26T05:00:00Z')
  const next = await guest('view')
  assert.equal(next.season.mode, 'default')
  assert.equal(next.management.owner, false)
  assert.equal(next.response, 'pending')
})
test('a complete date extension starts at 7 p.m. Toronto time and releases that evening', async () => {
  const { owner, guest, at } = await throughChristmas()
  at('2027-10-11T10:00:00-04:00')
  await decide(owner, 'date', { date: '2027-11-08' })
  await replyFor(owner, 'Snow', 'out')
  for (const user of [owner, guest]) await user('participate', {year:2027,active:true})
  at('2027-11-08T18:59:59.999-05:00')
  const before = (await guest('view')).season
  assert.equal(before.dueLocal, '2027-11-08T19:00')
  assert.equal(before.stage, 'open')
  assert.equal(before.checkInMs, 1)
  at('2027-11-08T19:00:00-05:00')
  const hour = (await owner('view')).season
  assert.equal(hour.stage, 'countdown')
  assert.equal(hour.end, Date.parse('2027-11-08T20:00:00-05:00'))
  at('2027-11-08T19:59:59.999-05:00')
  await guest('reveal', {year:2027}, 400)
  at('2027-11-08T20:00:00-05:00')
  assert.equal((await guest('reveal',{year:2027})).name,'Fir')
})

test('a date extension cannot be saved at or after the configured time, even before midnight', async () => {
  const { owner, at } = await throughChristmas()
  for (const instant of ['2027-10-20T19:00:00-04:00', '2027-10-20T23:00:00-04:00']) {
    at(instant)
    const view = await owner('view')
    assert.equal(view.season.extensionFrom, '2027-10-21')
    await owner('setWindow', {
      year: 2027, mode: 'date', date: '2027-10-20', version: view.management.version,
    }, 400)
    assert.equal((await owner('view')).season.mode, 'default')
  }
  await decide(owner, 'date', { date: '2027-10-21' })
  assert.equal((await owner('view')).season.dueLocal,'2027-10-21T19:00')
  assert.equal((await owner('view')).season.extensionFrom, '2027-10-22')
  at('2027-12-24T18:59:59-05:00')
  assert.equal((await owner('view')).season.extensionFrom, '2027-12-24')
  at('2027-12-24T19:00:00-05:00')
  assert.equal((await owner('view')).season.extensionFrom, null)
})

test('a date extension with missing replies waits after the usual deadline and accepts late replies', async () => {
  const { owner, guest, at } = await throughChristmas()
  at('2027-10-14T03:59:59Z')
  for (const wrong of [
    { mode: 'date', date: '2027-09-01' },
    { mode: 'date', date: '2027-11-31' },
    { mode: 'date', date: '2027-12-26' },
    { mode: 'people', people: [] },
    { mode: 'people', people: ['missing'] },
  ]) {
    await owner(
      'setWindow',
      { year: 2027, version: (await owner('view')).management.version, ...wrong },
      400,
    )
  }
  await decide(owner, 'date', { date: '2027-11-08' })
  at('2027-11-08T18:59:59.999-05:00')
  assert.equal((await guest('view')).season.checkInMs, 1)
  at('2027-11-08T19:00:00-05:00')
  assert.equal((await guest('view')).season.stage, 'decision')
  await decide(owner, 'all')
  for (const who of [owner, guest]) await who('participate', { year: 2027, active: true })
  assert.equal((await guest('view')).phase, 'open')
  await replyFor(owner, 'Snow', 'out')
  at('2027-11-09T14:00:00Z')
  assert.equal((await guest('view')).phase, 'released')
})

test('a changed answer keeps the original end, cancellation requires a private reason and only an admin can restart or schedule', async () => {
  const { owner, guest, at } = await throughChristmas()
  at('2027-10-14T12:00:00-04:00')
  await replyFor(owner, 'Snow', 'out')
  await replyFor(owner, 'Fir', 'in')
  await replyFor(owner, 'Mint', 'in')
  at('2027-10-14T12:45:00-04:00')
  await guest('participate', { year: 2027, active: false })
  assert.equal((await guest('view')).season.checkInMs, 900000)
  await guest('participate', { year: 2027, active: true })
  await replyFor(owner, 'Fir', 'out')
  assert.equal((await owner('view')).season.checkInMs, 900000)
  await replyFor(owner, 'Fir', 'in')
  await owner(
    'setWindow',
    {
      year: 2027,
      version: (await owner('view')).management.version,
      mode: 'cancel',
      reason: '   ',
    },
    400,
  )
  await decide(owner, 'cancel', { reason: 'Checking travel dates' })
  assert.equal((await guest('view')).season.stage, 'paused')
  assert.doesNotMatch(JSON.stringify(await guest('view')), /travel dates/)
  assert.equal((await owner('view')).management.alerts[0].reason, 'Checking travel dates')
  at('2027-10-14T16:00:00-04:00')
  assert.equal((await guest('view')).season.stage, 'paused')
  await decide(owner, 'schedule', { start: '2027-10-14T18:30' })
  assert.equal((await guest('view')).season.stage, 'scheduled')
  at('2027-10-14T18:30:00-04:00')
  assert.equal((await guest('view')).season.checkInMs, 3600000)
  at('2027-10-14T19:00:00-04:00')
  await decide(owner, 'cancel', { reason: 'A correction is coming' })
  await decide(owner, 'start')
  assert.equal((await guest('view')).season.checkInMs, 3600000)
  at('2027-10-14T19:31:00-04:00')
  assert.equal((await guest('view')).phase, 'open')
  at('2027-10-14T20:00:00-04:00')
  assert.equal((await guest('view')).phase, 'released')
})

test('a blank during a running countdown cannot release a draw, or reset its finish time', async () => {
  const { owner, guest, at } = await throughChristmas()
  at('2027-10-13T18:35:00-04:00')
  await replyFor(owner, 'Fir', 'in')
  await replyFor(owner, 'Mint', 'in')
  await replyFor(owner, 'Snow', 'out')
  at('2027-10-13T18:52:00-04:00')
  await guest('participate', { year: 2027, active: null })
  const cleared = await owner('view')
  assert.equal(cleared.season.stage, 'countdown')
  assert.equal(cleared.season.end, Date.parse('2027-10-13T19:35:00-04:00'))
  assert.deepEqual(cleared.family.map((p) => p.response), ['in', 'pending', 'out'])
  at('2027-10-13T19:00:00-04:00')
  await guest('participate', { year: 2027, active: true })
  assert.equal((await owner('view')).season.checkInMs, 35 * 60000)
  await replyFor(owner, 'Mint', 'pending')
  at('2027-10-13T19:35:00-04:00')
  const held = await owner('view')
  assert.equal(held.season.stage, 'decision')
  assert.equal(held.season.hourElapsed, true)
  await owner('reveal', { year: 2027 }, 400)
  at('2027-10-13T19:42:00-04:00')
  await guest('participate', { year: 2027, active: true })
  assert.equal((await guest('view')).phase, 'released')
})

test('after-hours starts wait for 7am and only allow a full hour within daytime', async () => {
  const { owner, guest, at } = await throughChristmas()
  at('2027-10-13T19:00:00.001-04:00')
  await replyFor(owner, 'Fir', 'in')
  await replyFor(owner, 'Mint', 'in')
  await replyFor(owner, 'Snow', 'out')
  const later = await owner('view')
  assert.equal(later.season.stage, 'scheduled')
  assert.equal(later.season.start, Date.parse('2027-10-14T07:00:00-04:00'))
  assert.equal(later.season.end, Date.parse('2027-10-14T08:00:00-04:00'))
  await decide(owner, 'cancel', { reason: 'Correction' })
  for (const start of ['2027-10-14T06:59', '2027-10-14T19:01', '2027-11-07T01:30']) {
    await owner(
      'setWindow',
      { year: 2027, version: (await owner('view')).management.version, mode: 'schedule', start },
      400,
    )
  }
  await decide(owner, 'schedule', { start: '2027-11-07T08:00' })
  assert.equal((await guest('view')).season.start, Date.parse('2027-11-07T08:00:00-05:00'))
})

test('only the super admin can subscribe and alerts carry no names or reasons; a signed clock check wakes an idle site', async () => {
  const { generateVAPIDKeys } = await import('web-push')
  const keys = generateVAPIDKeys()
  const sent = []
  const cron = randomUUID()
  const { owner, guest, at, site } = await throughChristmas(
    blobs(),
    { CRON_SECRET: cron, DRAW_PUSH: JSON.stringify(keys) },
    async (...args) => sent.push(args),
  )
  const subscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/fictional',
    keys: { p256dh: keys.publicKey, auth: 'A'.repeat(22) },
  }
  await guest('alerts', { year: 2026, subscription }, 403)
  await owner(
    'alerts',
    { year: 2026, subscription: { ...subscription, endpoint: 'https://example.com/out' } },
    400,
  )
  await owner('alerts', { year: 2026, subscription })
  const managed = (await owner('view')).management
  assert.equal(managed.pushKey, keys.publicKey)
  assert.equal(managed.devices, 1)
  assert.deepEqual(managed.deviceIds, [
    createHash('sha256').update(subscription.endpoint).digest('hex'),
  ])
  assert.doesNotMatch(JSON.stringify(managed), /fcm\.googleapis|p256dh/)
  at('2027-10-12T19:10:00-04:00')
  const tick = (token) =>
    site(
      new Request(officialOrigin + '/api/daily', { headers: { authorization: 'Bearer ' + token } }),
    )
  assert.equal((await tick('invalid')).status, 403)
  assert.equal((await tick(cron)).status, 200)
  assert.equal((await tick(cron)).status, 200)
  assert.equal(sent.length, 1)
  assert.equal(sent[0][1], 'missing')
  await decide(owner, 'schedule', { start: '2027-10-13T09:00' })
  await decide(owner, 'cancel', { reason: 'Private admin reason' })
  assert.equal(sent.length, 2)
  assert.equal(sent[1][1], 'cancelled')
  assert.doesNotMatch(JSON.stringify(await guest('view')), /fcm|Private admin reason|pushKey|deviceIds/)
  await owner('alerts', { year: 2027, disable: true })
  assert.equal((await owner('view')).management.devices, 0)
})

test('the profile keeps an entire decade of private picks beyond the five-year matching window', async () => {
  const { owner, guest, at } = await throughChristmas()
  const snow = (await owner('view')).past[2026].id
  const entries = Array.from({ length: 10 }, (_, i) => ({
    season: 2016 + i,
    previous: '',
    to: snow,
  }))
  await owner('reviewHistory', { year: 2026, changes: entries })
  at('2037-08-01T12:00:00Z')
  const own = await owner('view')
  assert.equal(own.past[2016].name, 'Snow')
  assert.equal(Object.keys(own.past).length, 11)
  assert.deepEqual((await guest('view')).past, {})
})

test('a first request after a missed deadline can be the last reply and still gets a full hour', async () => {
  const { owner, guest, at } = await throughChristmas()
  at('2027-10-12T18:00:00-04:00')
  await replyFor(owner, 'Fir', 'in')
  await replyFor(owner, 'Snow', 'out')
  at('2027-10-12T20:15:00-04:00')
  await guest('participate', { year: 2027, active: true })
  const view = await guest('view')
  assert.equal(view.season.stage, 'scheduled')
  assert.equal(view.season.start, Date.parse('2027-10-13T07:00:00-04:00'))
  assert.equal(view.season.end, Date.parse('2027-10-13T08:00:00-04:00'))
  await guest('reveal', { year: 2027 }, 400)
})

test('a sleeping site schedules the cutoff and the full hour, and a delayed wake respects cancellation', async () => {
  const times = []
  const store = { ...blobs(), wake: async (at) => times.push(at) }
  const token = randomUUID()
  const { site, owner, guest, at } = await throughChristmas(store, { CRON_SECRET: token })
  const tick = async () =>
    assert.equal(
      (
        await site(
          new Request(officialOrigin + '/api/daily', {
            headers: { authorization: 'Bearer ' + token },
          }),
        )
      ).status,
      200,
    )
  at('2027-10-10T17:00:00-04:00')
  await tick()
  assert.equal(times.at(-1), Date.parse('2027-10-12T19:00:00-04:00'))
  await replyFor(owner, 'Fir', 'in')
  await replyFor(owner, 'Mint', 'in')
  await replyFor(owner, 'Snow', 'out')
  at('2027-10-12T19:00:00-04:00')
  await tick()
  assert.equal(times.at(-1), Date.parse('2027-10-12T20:00:00-04:00'))
  await decide(owner, 'cancel', { reason: 'Check list' })
  at('2027-10-12T20:00:00-04:00')
  await tick()
  assert.equal((await guest('view')).season.stage, 'paused')
  await decide(owner, 'start')
  assert.equal(times.at(-1), Date.parse('2027-10-13T07:00:00-04:00'))
  at('2027-10-13T07:00:00-04:00')
  await tick()
  assert.equal(times.at(-1), Date.parse('2027-10-13T08:00:00-04:00'))
  at('2027-10-13T08:00:00-04:00')
  await tick()
  assert.equal((await guest('view')).phase, 'released')
})

test('only authenticated clock jobs can use the deployment host Vercel lists for cron', async () => {
  const cron = randomUUID(),
    origin = 'https://build.example.org'
  const { site } = await throughChristmas(blobs(), {
    VERCEL_URL: 'build.example.org',
    CRON_SECRET: cron,
  })
  const signed = (path) =>
    site(new Request(origin + path, { headers: { authorization: 'Bearer ' + cron } }))
  assert.equal((await site(new Request(origin + '/api/daily'))).status, 403)
  assert.equal((await signed('/api/view')).status, 403)
  assert.equal((await signed('/api/daily')).status, 200)
})
test('a failed queue send leaves the timer intact and reports delayed background checks', async () => {
  const store = blobs()
  const { owner, at } = await throughChristmas(store)
  at('2027-08-03T12:00:00-04:00')
  await replyFor(owner, 'Fir', 'in')
  await replyFor(owner, 'Mint', 'in')
  await replyFor(owner, 'Snow', 'out')
  store.wake = async () => {
    throw Error('Queue unavailable')
  }
  const v = await owner('view')
  const result = await owner('setWindow', {
    year: 2027,
    version: v.management.version,
    mode: 'start',
  })
  assert.equal(result.schedulingDelayed, true)
  assert.equal((await owner('view')).season.stage, 'countdown')
})

test('only the owner can send a clearly labelled test to saved devices without touching the season', async () => {
  const { generateVAPIDKeys, generateRequestDetails } = await import('web-push')
  const keys = generateVAPIDKeys()
  const sent = []
  const requests = []
  const { owner, guest, at, backup } = await throughChristmas(
    blobs(),
    { DRAW_PUSH: JSON.stringify(keys) },
    async (device, type, options) => {
      // Exercise the installed library up to the network boundary.
      requests.push(generateRequestDetails(device, type, options))
      sent.push([device.endpoint, type])
      if (device.endpoint.endsWith('/expired'))
        throw Object.assign(Error('Device unavailable'), { statusCode: 410 })
    },
  )
  const subscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/phone',
    keys: { p256dh: keys.publicKey, auth: 'q'.repeat(22) },
  }
  await owner('testAlert', {}, 400)
  await owner('alerts', { year: 2026, subscription })
  await guest('testAlert', {}, 403)
  const id = (await guest('view')).id
  await owner('setAdmin', {
    year: 2026,
    person: id,
    enabled: true,
    version: (await owner('view')).rosterVersion,
  })
  await guest('testAlert', {}, 403)
  const original = await backup()
  const ok = await owner('testAlert', {
    subscription: { ...subscription, endpoint: 'https://fcm.googleapis.com/fcm/send/other' },
  })
  assert.deepEqual(ok, { ok: true, accepted: 1, total: 1 })
  assert.deepEqual(sent, [[subscription.endpoint, 'test']])
  assert.deepEqual(await backup(), original)
  const testId = randomUUID()
  await owner('testAlert', { testId: 'redraw' }, 400)
  assert.equal(sent.length, 1)
  // Older workers only recognize a plain 'test'. Never send them an
  // unfamiliar payload that they could display as a real draw warning.
  await owner('testAlert', { testId })
  assert.equal(sent.at(-1)[1], 'test')
  await owner('alerts', { year: 2026, subscription, receipts: true })
  const connected = await backup()
  assert.deepEqual(await owner('testAlert', { testId }), { ok: true, accepted: 1, total: 1 })
  assert.equal(sent.at(-1)[1], 'test:' + testId)
  const request = requests.at(-1)
  assert.equal(request.headers.TTL, 120)
  assert.equal(request.headers.Urgency, 'high')
  assert.equal(request.method, 'POST')
  assert.equal(request.endpoint, subscription.endpoint)
  assert.equal(request.body.includes(testId), false)
  assert.deepEqual(await backup(), connected)
  assert.doesNotMatch(JSON.stringify(await guest('view')), /deviceIds|pushKey|fcm\.googleapis/)
  await owner('alerts', {
    year: 2026,
    subscription: { ...subscription, endpoint: 'https://fcm.googleapis.com/fcm/send/expired' },
  })
  at('2027-10-12T18:30:00-04:00')
  await replyFor(owner, 'Fir', 'in')
  await replyFor(owner, 'Mint', 'in')
  await replyFor(owner, 'Snow', 'out')
  at('2027-10-12T19:30:00-04:00')
  assert.equal((await owner('view')).season.stage, 'countdown')
  const before = await backup()
  at('2027-10-12T20:00:01-04:00')
  assert.deepEqual(await owner('testAlert'), { ok: true, accepted: 1, total: 2 })
  assert.deepEqual(await backup(), before)
  assert.equal((await owner('view')).phase, 'released')
})

test('a scheduled early draw waits for the outstanding reply and starts a full new hour', async () => {
  const { owner, guest, at } = await throughChristmas()
  at('2027-08-01T13:00:00-04:00')
  await replyFor(owner, 'Fir', 'in')
  await replyFor(owner, 'Mint', 'in')
  await decide(owner, 'schedule', { start: '2027-08-01T15:00' })
  assert.equal((await guest('view')).season.stage, 'scheduled')
  at('2027-08-01T15:00:00-04:00')
  assert.equal((await guest('view')).season.stage, 'decision')
  at('2027-08-01T16:10:00-04:00')
  await owner('reveal', { year: 2027 }, 400)
  await replyFor(owner, 'Snow', 'out')
  assert.equal((await guest('view')).season.checkInMs, 3600000)
  at('2027-08-01T16:55:00-04:00')
  await guest('participate', { year: 2027, active: null })
  assert.equal((await owner('view')).season.stage, 'countdown')
  await guest('participate', { year: 2027, active: true })
  assert.equal((await owner('view')).season.checkInMs, 900000)
  at('2027-08-01T17:10:00-04:00')
  assert.equal((await guest('view')).phase, 'released')
})

test('proxy replies identify the submitting admin in every family view and clear on a personal reply or new year', async () => {
  const { owner, guest, at, backup } = await throughChristmas()
  at('2027-02-01T12:00:00-05:00')
  const mint = await guest('view')
  await owner('setAdmin', {
    year: 2027,
    person: mint.id,
    enabled: true,
    version: (await owner('view')).rosterVersion,
  })
  await replyFor(guest, 'Fir', 'in')
  await replyFor(owner, 'Snow', 'out')
  await replyFor(guest, 'Mint', 'in')
  for (const user of [owner, guest]) {
    const view = await user('view')
    assert.deepEqual(
      view.family.map((p) => p.submittedBy),
      ['Mint', undefined, 'Fir'],
    )
  }
  assert.match(
    (await backup()).events.find((e) => e.action.includes('for Fir')).action,
    /Mint.*I’m in.*for Fir/,
  )
  await owner('participate', { year: 2027, active: false })
  assert.equal((await guest('view')).family[0].submittedBy, undefined)
  await replyFor(guest, 'Fir', 'pending')
  assert.equal((await owner('view')).family[0].submittedBy, 'Mint')
  at('2027-12-26T05:00:00Z')
  assert.equal(
    (await owner('view')).family.some((p) => p.submittedBy),
    false,
  )
})

test('the profile describes the upcoming rule by year and the ordinary seasons omit it', async () => {
  const { owner, guest, at } = await throughChristmas()
  const preview = await owner('view')
  assert.equal(preview.year, 2026)
  assert.equal(preview.specialRule.year, 2027)
  assert.equal(preview.specialRule.title, 'Grandparent generation gift exchange')
  assert.match(
    preview.specialRule.text,
    /^If both spouses in the grandparent generation join, they draw each other\./,
  )
  assert.match(preview.specialRule.text, /only one joins, the usual rules apply/)
  assert.equal(preview.season.deadline, '2027-10-12')
  at('2026-12-26T00:00:00-05:00')
  assert.deepEqual((await guest('view')).specialRule, preview.specialRule)
  at('2027-12-26T00:00:00-05:00')
  assert.equal((await guest('view')).specialRule, null)
})
test('no automatic countdown before Tuesday 7 pm, including when all replies came in months ago', async () => {
  const { owner, guest, at } = await throughChristmas()
  at('2026-12-26T08:00:00-05:00')
  await replyFor(owner, 'Fir', 'in')
  await replyFor(owner, 'Mint', 'in')
  await replyFor(owner, 'Snow', 'out')
  for (const time of [
    '2027-03-18T14:00:00-04:00',
    '2027-10-11T19:00:00-04:00',
    '2027-10-12T18:59:59.999-04:00',
  ]) {
    at(time)
    const v = await guest('view')
    assert.equal(v.season.stage, 'open')
    assert.equal(v.season.start, undefined)
    assert.equal(v.season.deadline, '2027-10-12')
  }
  at('2027-10-12T19:00:00-04:00')
  assert.equal((await owner('view')).season.checkInMs, 3600000)
})

test('registration and a private draw never overlap and preferences follow the signed-in reply', async () => {
  const { owner, guest, at } = await throughChristmas()
  const before = await guest('view')
  assert.equal(before.historyOnly, true)
  await guest('choose', { year: 2026, want: [], avoid: [] }, 400)
  at('2026-12-26T00:00:00-05:00')
  const view = await guest('view')
  const fir = (await owner('view')).id
  const snow = view.family.find((person) => person.name === 'Snow').id
  const prefs = { year: 2027, want: [fir], avoid: [snow], ranked: false }
  assert.equal(view.phase, 'open')
  assert.equal(view.response, 'pending')
  const denied = await guest('choose', prefs, 400)
  assert.match(denied.error, /preferences/i)
  await guest('participate', { year: 2027, active: true })
  await guest('choose', prefs)
  await guest('reveal', { year: 2027 }, 400)
  await guest('participate', { year: 2027, active: false })
  await guest('choose', prefs, 400)
  await guest('participate', { year: 2027, active: true })
  assert.deepEqual((await guest('view')).mine, { want: [fir], avoid: [snow] })
  assert.deepEqual((await owner('view')).mine, { want: [], avoid: [] })
  await owner('participate', { year: 2027, active: true })
  await replyFor(owner, 'Snow', 'out')
  at('2027-10-12T19:59:59-04:00')
  await guest('choose', prefs)
  await guest('reveal', { year: 2027 }, 400)
  at('2027-10-12T20:00:00-04:00')
  assert.equal((await guest('view')).phase, 'released')
  await guest('choose', prefs, 400)
  await guest('participate', { year: 2027, active: false }, 400)
  assert.equal((await guest('reveal', { year: 2027 })).name, 'Fir')
  at('2027-12-26T00:00:00-05:00')
  const next = await guest('view')
  assert.equal(next.phase, 'open')
  assert.equal(next.response, 'pending')
  assert.deepEqual(next.mine, { want: [], avoid: [snow] })
  assert.deepEqual((await owner('view')).mine, { want: [], avoid: [] })
  await guest('participate', { year: 2028, active: true })
  await guest('choose', prefs, 400)
  assert.deepEqual((await guest('view')).mine, next.mine)
  await guest('choose', { year: 2028, want: [], avoid: [], baseline: next.mine })
  at('2028-12-26T00:00:00-05:00')
  assert.deepEqual((await guest('view')).mine, { want: [], avoid: [] })
  assert.equal(next.past[2027].name, 'Fir')
  await guest('reveal', { year: 2029 }, 400)
})

test('an older form cannot overwrite another device’s changes to rankings or exclusions', async () => {
  const { owner, guest, at } = await throughChristmas()
  at('2027-01-01T12:00:00-05:00')
  await guest('participate', { year: 2027, active: true })
  const { family, mine } = await guest('view')
  const fir = (await owner('view')).id
  const snow = family.find((person) => person.name === 'Snow').id
  const send = (baseline, prefs, status = 200) =>
    guest('choose', { year: 2027, baseline, ...prefs }, status)
  const first = { want: [fir, snow], avoid: [], ranked: true }
  const next = { ...first, want: [snow, fir] }
  const exclude = { want: [snow], avoid: [fir] }
  await send(null, first, 400)
  await send(mine, first)
  await send(mine, first) // Retrying the same save after a connection loss.
  await send(first, next)
  const stale = await send(first, exclude, 409)
  assert.match(stale.error, /reload|refresh/i)
  assert.deepEqual((await guest('view')).mine, next)
  await send(next, exclude)
  await send(next, mine, 409)
  assert.deepEqual((await guest('view')).mine, exclude)
  await send(exclude, mine)
  assert.deepEqual((await guest('view')).mine, mine)
})

/** A known cycle, so we can work out by hand which answers actually help.
 * Fir → Mint → Snow → Ice → Oak → Leaf → Fir. Mint leaves; Fir drew Snow last
 * year, so a straight substitution is impossible. Ice can free Oak (second
 * choice), or Oak can free Leaf (first choice). Both options change two picks.
 */
async function redrawScenario() {
  const store = blobs(),
    wakes = [],
    pushes = [],
    token = randomUUID()
  store.wake = async (when) => wakes.push(when)
  const { owner, guest, site, at, backup } = await throughChristmas(
    store,
    {
      CRON_SECRET: token,
      DRAW_PUSH: JSON.stringify({ publicKey: 'A'.repeat(87), privateKey: 'B'.repeat(43) }),
    },
    async (device, body) => pushes.push(body),
  )
  await owner('alerts', {
    year: 2026,
    subscription: {
      endpoint: 'https://fcm.googleapis.com/fcm/send/fixture',
      keys: { p256dh: 'A'.repeat(87), auth: 'B'.repeat(22) },
    },
  })
  at('2027-10-01T16:00:00Z')
  const users = { Fir: owner, Mint: guest }
  for (const name of ['Ice', 'Oak', 'Leaf']) {
    const creds = account(name)
    await owner('person', { year: 2027, name, email: creds.email })
    users[name] = profile(site, false, officialOrigin)
    await users[name]('join', creds)
  }
  const id = Object.fromEntries((await owner('view')).family.map((p) => [p.name, p.id]))
  await owner('setAdmin', {
    year: 2027,
    person: id.Ice,
    enabled: true,
    version: (await owner('view')).rosterVersion,
  })
  const path = 'family/family-season/state.json'
  const { state, etag } = await readState(store, path)
  for (const person of Object.values(state.people)) person.active = true
  const names = ['Fir', 'Mint', 'Snow', 'Ice', 'Oak', 'Leaf']
  state.history[2027] = Object.fromEntries(
    names.map((name, i) => [id[name], id[names[(i + 1) % names.length]]]),
  )
  state.choices[id.Fir] = { want: [id.Leaf, id.Oak], avoid: [], ranked: true }
  state.phase = 'released'
  const { verify } = await import('../lib/draw.mjs')
  assert(verify(state, state.history[2027]).valid)
  await store.put(path, JSON.stringify(state), {
    access: 'private',
    allowOverwrite: true,
    ifMatch: etag,
    addRandomSuffix: false,
  })
  const start = Date.parse('2027-10-20T16:00:00Z'),
    deadline = start + 48 * 3600000
  const advance = (ms) => at(new Date(ms).toISOString())
  const tick = async () =>
    assert.equal(
      (
        await site(
          new Request(officialOrigin + '/api/daily', {
            headers: { authorization: 'Bearer ' + token },
          }),
        )
      ).status,
      200,
    )
  advance(start)
  await guest('withdraw', { year: 2027 })
  const initial = await owner('view')
  assert.equal(initial.phase, 'locked')
  assert.equal(initial.redraw.mandatory, true)
  assert.equal(initial.redraw.invited, false)
  assert.equal(initial.redraw.deadline, deadline)
  assert.equal(initial.redraw.admin.invited, 4)
  const args = { year: 2027, redrawId: initial.redraw.id }
  const vote = (u, reply = 'yes') => u('redrawReply', { ...args, reply })
  return { ...users, id, advance, tick, args, vote, deadline, pushes, wakes, backup }
}

test('a second choice waits, a first choice publishes immediately, and private answers stay private', async () => {
  const { Fir, Mint, Ice, Oak, Leaf, deadline, vote, pushes, wakes, backup } =
    await redrawScenario()
  assert(wakes.includes(deadline))
  assert.equal((await Leaf('view')).redraw.admin, undefined)
  assert.equal((await Mint('view')).redraw.invited, false)
  await vote(Ice)
  const intermediate = await Fir('view')
  assert.equal(intermediate.redraw.status, 'pending')
  assert.equal(intermediate.redraw.admin.valid, true)
  assert.equal(intermediate.redraw.admin.waitingNames, undefined)
  assert.equal((await Leaf('view')).redraw.reply, null)
  assert.equal(JSON.stringify((await backup()).events).includes('Ice opted'), false)
  await vote(Oak)
  assert.equal((await Fir('view')).redraw.status, 'complete')
  assert.equal((await Fir('reveal', { year: 2027 })).name, 'Leaf')
  assert.equal((await Oak('reveal', { year: 2027 })).name, 'Snow')
  assert.equal((await Ice('reveal', { year: 2027 })).name, 'Oak')
  assert.equal((await Ice('view')).redraw.changed, false)
  assert.equal((await Oak('view')).redraw.changed, true)
  assert.equal((await Leaf('view')).redraw.invited, false)
  assert.equal((await Fir('view')).redraw.admin.waitingNames, undefined)
  assert.deepEqual(pushes, ['redraw', 'redrawn'])
})

test('the 48 hour wake takes the valid second choice exactly once without releasing follow-up names', async () => {
  const { Fir, Ice, Oak, advance, deadline, tick, vote, pushes } = await redrawScenario()
  await vote(Ice)
  advance(deadline - 1)
  await tick()
  assert.equal((await Fir('view')).redraw.status, 'pending')
  advance(deadline)
  await tick()
  await tick()
  const view = await Fir('view')
  assert.equal(view.redraw.status, 'complete')
  assert.equal(view.redraw.admin.waitingNames, undefined)
  assert.equal((await Fir('reveal', { year: 2027 })).name, 'Oak')
  assert.equal((await Ice('reveal', { year: 2027 })).name, 'Snow')
  assert.equal((await Oak('view')).redraw.changed, false)
  assert.deepEqual(pushes, ['redraw', 'redrawn'])
})

test('an unanswered poll stays open, only the owner gets overdue names and a late answer can finish it', async () => {
  const { Fir, Ice, Leaf, Oak, advance, deadline, tick, vote, pushes } = await redrawScenario()
  await vote(Leaf, 'no')
  advance(deadline - 1)
  assert.equal((await Fir('view')).redraw.admin.waitingNames, undefined)
  advance(deadline)
  await tick()
  await tick()
  const state = await Fir('view')
  assert.equal(state.redraw.status, 'pending')
  assert.deepEqual([...state.redraw.admin.waitingNames].sort(), ['Ice', 'Oak', 'Snow'])
  assert.equal((await Ice('view')).redraw.admin.waitingNames, undefined)
  assert.equal((await Oak('view')).redraw.invited, true)
  assert.equal((await Leaf('view')).redraw.reply, 'no')
  assert.deepEqual(pushes, ['redraw', 'redrawFollowup'])
  await vote(Ice)
  assert.equal((await Fir('reveal', { year: 2027 })).name, 'Oak')
  assert.equal((await Leaf('reveal', { year: 2027 })).name, 'Fir')
  assert.equal((await Fir('view')).redraw.admin.waitingNames, undefined)
  assert.deepEqual(pushes, ['redraw', 'redrawFollowup', 'redrawn'])
})

test('admins can edit names and pending emails, with no access to passwords or roster controls', async () => {
  const { owner, guest, site, at } = await throughChristmas()
  const before = await guest('view')
  assert.equal(before.management, undefined)
  const host = await owner('view')
  await owner('setAdmin', { year: 2026, person: before.id, enabled: true, version: host.rosterVersion })
  const managed = await guest('view')
  const directory = managed.management.contacts
  const snow = managed.family.find((p) => p.name === 'Snow').id
  assert.equal(directory[host.id].linked, true)
  assert.equal(directory[before.id].linked, true)
  assert.equal(directory[snow].email, '')
  assert.equal(managed.directory, undefined)
  assert.equal(managed.people, undefined)
  assert.doesNotMatch(JSON.stringify(managed.management), /@/)
  const edit = {
    year: 2026, id: snow, name: 'Snow Frost', preferred: 'Snow', email: 'snow@example.org',
    rosterVersion: managed.management.version,
  }
  for (const patch of [
    { partner: host.id }, { retired: true }, { generation: 'older' }, { loginId: 'different' },
    { id: '' }, { id: host.id }, { id: before.id }, { manager: true },
  ]) await guest('person', { ...edit, ...patch }, 403)
  await guest('person', edit)
  await guest('person', edit, 409)
  assert.equal((await guest('view')).management.contacts[snow].email, edit.email)
  assert.equal((await owner('view')).people[snow].name, edit.name)
  const change = { ...edit, rosterVersion: (await guest('view')).management.version }
  for (const email of ['', null, false, '   ']) {
    await guest('person', { ...change, email }, 403)
    assert.equal((await guest('view')).management.contacts[snow].email, edit.email)
  }
  await guest('person', { ...change, email: 'snowflake@example.org' })
  await guest('manageAccess', { year: 2026, person: host.id, action: 'reset' }, 403)
  at('2026-12-26T00:00:00-05:00')
  const newSeason = await guest('view')
  assert.ok(newSeason.family.every(p => p.response === 'pending'))
  assert.equal(newSeason.management.contacts[snow].email, 'snowflake@example.org')
  // An admin can have this profile open while the participant sets a password.
  const returning = profile(site, false, officialOrigin)
  await returning('join', account('snowflake'))
  const stale = { ...edit, year: 2027, rosterVersion: newSeason.management.version }
  await guest('person', stale, 403)
  assert.equal((await returning('view')).id, snow)
  assert.equal((await returning('view')).management, undefined)
  const current = await guest('view')
  assert.equal(current.management.contacts[snow].linked, true)
  assert.equal(current.management.contacts[snow].email, undefined)
  await guest('person', {
    year: 2027, id: snow, preferred: 'Snowy', rosterVersion: current.management.version,
  })
  assert.equal((await returning('view')).name, 'Snowy Frost')
  await owner('setAdmin', {
    year: 2027, person: before.id, enabled: false, version: (await owner('view')).rosterVersion,
  })
  assert.equal((await guest('view')).management, undefined)
  await guest('person', { year: 2027, id: snow, preferred: 'Other' }, 403)
})

test('profile history is an explicit, role-checked request for one member, including the offline year', async () => {
  const { owner, guest, site, at } = await throughChristmas()
  const host = await owner('view'), member = await guest('view')
  const snow = host.family.find(p => p.name === 'Snow').id
  const target = { year: 2026, person: host.id }
  const update = { ...target, changes: [{ season: 2026, previous: snow, to: member.id }] }
  await profile(site, false, officialOrigin)('profileHistory', target, 403)
  await guest('profileHistory', target, 403)
  await guest('saveProfileHistory', update, 403)
  await guest('reviewHistory', {year: 2026, changes: [{ ...update.changes[0], from: host.id }]}, 400)
  await owner('setAdmin', { year: 2026, person: member.id, enabled: true, version: host.rosterVersion })
  const delegated = await guest('view')
  assert.deepEqual(delegated.past, {})
  assert.equal(delegated.management.past, undefined)
  const history = await guest('profileHistory', target)
  assert.deepEqual(history, {ok:true, through:2026, past:{2026:{id:snow, name:'Snow'}}})
  for (const person of ['missing', '__proto__', null, [host.id]])
    await guest('profileHistory', { ...target, person }, 400)
  await guest('saveProfileHistory', { ...update, changes: [
    update.changes[0], {season:2027, previous:'', to:member.id},
  ] }, 400)
  assert.deepEqual((await owner('view')).past, history.past)
  const changed = await guest('saveProfileHistory', update)
  assert.equal(changed.past[2026].id, member.id)
  assert.deepEqual((await owner('view')).past, changed.past)
  assert.equal((await owner('view')).response, 'pending')
  await guest('saveProfileHistory', update, 409)
  await owner('reviewHistory', {year:2026, changes:[{season:2026, previous: member.id, to:snow}]})
  await guest('saveProfileHistory', { ...target, changes:[{season:2026, previous:member.id, to:''}] }, 409)
  await guest('saveProfileHistory', { ...target, changes:[{season:2026, previous:snow, to:''}] })
  assert.deepEqual((await owner('view')).past, {})
  await owner('setAdmin', {year:2026, person:member.id, enabled:false, version:(await owner('view')).rosterVersion})
  await guest('profileHistory', target, 403)
  await guest('saveProfileHistory', { ...target, changes:[{season:2026, previous:'', to:snow}] }, 403)
  at('2026-12-26T00:01:00-05:00')
  await owner('profileHistory', target, 400)
})

test('profile corrections never reveal or change an active draw and keep original assignments archived', async () => {
  const { owner, guest, at, backup } = await throughChristmas()
  at('2027-10-12T16:00:00-04:00')
  const host = await owner('view'), member = await guest('view')
  const snow = host.family.find(p => p.name === 'Snow').id
  const target = { year:2027, person:member.id }
  await guest('participate', {year:2027, active:true})
  await guest('choose', {year:2027, want:[host.id], avoid:[snow]})
  await owner('participate', {year:2027, active:true})
  await replyFor(owner,'Snow','out')
  at('2027-10-12T20:01:00-04:00')
  assert.equal((await owner('view')).phase,'released')
  const change = { season:2027, previous:host.id, to:snow }
  assert.deepEqual(await owner('profileHistory',target), {ok:true, through:2026, past:{}})
  await owner('saveProfileHistory',{...target, changes:[change]},400)
  await owner('saveProfileHistory',{...target, changes:[{...change, previous:''}]},400)
  assert.equal((await guest('reveal',{year:2027})).id, host.id)
  await owner('saveProfileHistory',{...target,changes:[{season:2025,previous:'',to:snow}]})
  assert.equal((await guest('view')).past[2025].id, snow)
  assert.equal((await guest('reveal',{year:2027})).id,host.id)
  at('2027-12-26T00:00:01-05:00')
  const past = {...target, year:2028}
  const closed = await owner('profileHistory',past)
  assert.equal(closed.through,2027)
  assert.deepEqual(closed.past[2027],{id:host.id,name:'Fir'})
  await owner('saveProfileHistory',{...past, changes:[{...change,to:''}]},400)
  await owner('saveProfileHistory',{...past, changes:[change]})
  assert.deepEqual((await owner('profileHistory',past)).past[2027],{id:snow,name:'Snow'})
  assert.equal((await guest('view')).past[2027].assignedId, host.id)
  assert.equal((await guest('view')).past[2027].id,snow)
  assert.equal((await backup()).archives[2027].picks[member.id],host.id)
  await owner('saveProfileHistory',{...past,person:snow,changes:[{season:2027,previous:'',to:host.id}]},400)
})

test('the live family site has no rehearsal or old clear-and-import actions', async () => {
  const { owner, at } = await throughChristmas()
  at('2026-12-26T00:01:00-05:00')
  for (const op of ['simulate', 'examples', 'import', 'correct'])
    await owner(op, {year:2027}, 403)
})

test('a rejected profile edit never partly changes the name, login, or history', async () => {
  const { owner, guest, backup } = await throughChristmas()
  const host = await owner('view')
  const id = (await guest('view')).id
  const entry = host.directory.find(p => p.id === id)
  const body = {
    id, year: 2026, rosterVersion: host.rosterVersion, changeLoginId: entry.loginId,
    name: 'Mint Green', email: 'green@example.org',
  }
  const before = await backup()
  await owner('person', { ...body, partner: id }, 400)
  assert.deepEqual(await backup(), before)
  await owner('person', { ...body, email: host.contactEmail }, 400)
  assert.deepEqual(await backup(), before)
  await owner('person', body)
  const updated = (await owner('view')).directory.find(row => row.id === id)
  assert.equal(updated.name, body.name)
  assert.equal(updated.email, body.email)
  assert.equal((await guest('view')).id, id)
})

test('simultaneous personal and admin edits never overwrite the same historical row', async () => {
  const { owner, guest } = await throughChristmas()
  const member = await guest('view')
  const host = await owner('view')
  const snow = host.family.find(p => p.name === 'Snow').id
  const change = {year:2026, person:member.id}
  const [a,b] = await Promise.allSettled([
    guest('reviewHistory', {year:2026,changes:[{season:2025,previous:'',to:host.id}]}),
    owner('saveProfileHistory', {...change,changes:[{season:2025,previous:'',to:snow}]}),
  ])
  const results = [a,b]
  assert.equal(results.filter(result => result.status==='fulfilled').length,1)
  assert.match(results.find(result => result.status==='rejected').reason.message, /status 409/)
  const winner = a.status === 'fulfilled' ? host.id : snow
  assert.equal((await guest('view')).past[2025].id, winner)
  assert.equal((await owner('profileHistory',change)).past[2025].id, winner)
})

test('an admin can fix sign-in after the draw without reopening registration or touching picks', async () => {
  const { owner, guest, site, at, backup } = await throughChristmas()
  const host = await owner('view'), mint = (await guest('view')).id
  const snow = host.family.find(p => p.name === 'Snow').id
  await owner('setAdmin',{year:2026,person:mint,enabled:true,version:host.rosterVersion})
  at('2027-10-12T16:00:00-04:00')
  for (const name of ['Fir','Mint','Snow']) await replyFor(owner,name,'in')
  at('2027-10-12T20:01:00-04:00')
  const locked = await guest('view')
  assert.equal(locked.phase, 'released')
  const picks = (await backup()).history
  const body = {year:2027,id:snow,email:'snow@example.org',rosterVersion:locked.management.version}
  await guest('person',{...body,active:false},400)
  await guest('person',body)
  const extra=profile(site,false,officialOrigin), login=account('Snow')
  await extra('join',login)
  assert.equal((await extra('reveal',{year:2027})).id, picks[2027][snow])
  const current = await owner('view')
  const link = current.directory.find(row=>row.id===snow)
  const correction = {...body,changeLoginId:link.loginId,email:'snow2@example.org',rosterVersion:current.rosterVersion}
  await guest('person',correction,403)
  await owner('person',{...correction,retired:true},400)
  await owner('person',correction)
  const again = profile(site,false,officialOrigin)
  await again('login',{email:correction.email,pass:login.pass})
  assert.deepEqual((await backup()).history, picks)
  assert.equal((await again('reveal',{year:2027})).id,picks[2027][snow])
  assert.equal((await again('view')).phase,'released')
})

async function earlySeason() {
  const event = await throughChristmas()
  const { owner, guest, at } = event
  at('2027-08-01T13:00:00-04:00')
  const admin = (await guest('view')).id
  await owner('setAdmin', {year:2027, person:admin, enabled:true, version:(await owner('view')).rosterVersion})
  for (const name of ['Fir','Mint','Snow']) await replyFor(owner, name, name==='Snow'?'out':'in')
  return { ...event, admin }
}

test('starting early needs each current admin, and the hour begins with the last approval', async () => {
  const { owner, guest, at } = await earlySeason()
  await decide(owner, 'start')
  const proposer = await owner('view')
  assert.equal(proposer.season.stage,'open')
  const other = await guest('view')
  const vote = other.management.earlyVote
  assert.equal(other.management.adminCount,2)
  assert.equal(other.season.beforeDue,true)
  assert.equal(other.season.dueLocal,'2027-10-12T19:00')
  assert.equal(proposer.management.earlyVote.myVote,true)
  assert.deepEqual(vote,{id:vote.id,by:'Fir',start:null,votes:1,voters:2,myVote:false,myNo:false,required:2})
  assert.equal(other.management.alerts[0].type, 'earlyVote')
  await owner('setWindow',{year:2027,version:proposer.rosterVersion,mode:'approveEarly',proposalId:vote.id},409)
  at('2027-08-01T13:24:00-04:00')
  await decide(guest, 'approveEarly', {proposalId:vote.id})
  const ready=await owner('view')
  assert.equal(ready.management.earlyVote,undefined)
  assert.equal(ready.season.end, Date.parse('2027-08-01T14:24:00-04:00'))
  assert.equal(ready.season.stage,'countdown')
  at('2027-08-01T14:23:59-04:00')
  await guest('reveal', {year:2027},400)
  at('2027-08-01T14:24:00-04:00')
  assert.equal((await owner('view')).phase,'released')
})

test('an early schedule requires its own unanimous vote and checks missing replies at the start', async () => {
  const {owner, guest, at} = await earlySeason()
  await replyFor(owner, 'Mint', 'pending')
  await decide(guest, 'schedule', {start:'2027-08-01T16:30'})
  const vote = (await owner('view')).management.earlyVote
  assert.equal(vote.start,Date.parse('2027-08-01T16:30:00-04:00'))
  await decide(owner,'declineEarly',{proposalId:vote.id})
  await decide(guest, 'schedule', {start:'2027-08-01T17:00'})
  const next = await owner('view')
  await owner('setWindow',{year:2027,version:next.rosterVersion,mode:'approveEarly',proposalId:vote.id},409)
  await decide(owner,'approveEarly',{proposalId:next.management.earlyVote.id})
  assert.equal((await owner('view')).season.stage,'scheduled')
  at('2027-08-01T17:00:00-04:00')
  assert.equal((await guest('view')).season.stage,'decision')
  at('2027-08-01T17:10:00-04:00')
  await guest('participate',{year:2027,active:true})
  assert.equal((await guest('view')).season.end,Date.parse('2027-08-01T18:10:00-04:00'))
})

test('admin changes cancel proposals, and an expired vote cannot delay the automatic draw', async () => {
  const {owner, guest, admin, at} = await earlySeason()
  await decide(guest,'start')
  const pending = await owner('view')
  await owner('setAdmin',{year:2027,person:admin,enabled:false,version:pending.rosterVersion})
  assert.equal((await owner('view')).management.earlyVote,undefined)
  assert.equal((await guest('view')).management,undefined)
  await guest('setWindow',{year:2027,version:pending.rosterVersion,mode:'approveEarly',proposalId:pending.management.earlyVote.id},403)
  await owner('setAdmin',{year:2027,person:admin,enabled:true,version:(await owner('view')).rosterVersion})
  await decide(guest,'schedule',{start:'2027-08-01T15:00'})
  at('2027-08-01T15:00:00-04:00')
  const expired=await guest('view')
  assert.equal(expired.management.earlyVote,undefined)
  assert.equal(expired.season.stage,'open')
  await decide(guest,'start')
  at('2027-10-12T19:00:00-04:00')
  const automatic=await owner('view')
  assert.equal(automatic.management.earlyVote,undefined)
  assert.equal(automatic.season.stage,'countdown')
  assert.equal(automatic.season.checkInMs,3600000)
})

test('an immediate proposal cannot start with an unanswered reply and never inherits an earlier approval',async()=>{
  const {owner,guest}=await earlySeason()
  await decide(guest,'start')
  await replyFor(owner,'Mint','pending')
  const v=await owner('view')
  await owner('setWindow',{year:2027,mode:'approveEarly',proposalId:v.management.earlyVote.id,version:v.rosterVersion},400)
  assert.equal((await guest('view')).season.stage,'open')
  await decide(guest,'declineEarly',{proposalId:v.management.earlyVote.id})
  assert.equal((await guest('view')).management.earlyVote,undefined)
})

test('after the hour a late reply never draws at night or starts another hour', async () => {
  const {owner,guest,at}=await throughChristmas()
  at('2027-10-12T18:00:00-04:00')
  for (const n of ['Fir','Mint','Snow']) await replyFor(owner,n,n==='Snow'?'out':'in')
  at('2027-10-12T19:52:00-04:00')
  await guest('participate',{year:2027,active:null})
  at('2027-10-12T22:14:00-04:00')
  await guest('participate',{year:2027,active:true})
  const v=await guest('view')
  assert.equal(v.phase,'open')
  assert.equal(v.season.hourElapsed,true)
  assert.equal(v.season.end,Date.parse('2027-10-13T07:00:00-04:00'))
  at('2027-10-13T07:00:00-04:00')
  assert.equal((await guest('view')).phase,'released')
})

test('public credit comes from the deployment setting and never reads the roster', async () => {
  const site = hosted({...productionEnv, DRAW_SLOT:'family-label', DRAW_OPERATOR_NAME:'Winter'}, {
    get(){ throw Error('Anonymous access read the list') }
  })
  const visitor=profile(site,false,officialOrigin)
  const info=await visitor('view')
  assert.equal(info.operatorName, 'Winter')
  assert.equal(info.contactEmail, undefined)
  assert.equal(info.family, undefined)
  const {owner,guest}=await throughChristmas(blobs(),{DRAW_OPERATOR_NAME:'Winter'})
  assert.equal((await owner('view')).operatorName,'Winter')
  assert.equal((await guest('view')).operatorName,'Winter')
})

test('even a unanimous request to avoid one person cannot break a draw or publish preference totals', async () => {
  const {owner,guest,at,site}=await throughChristmas()
  at('2027-08-19T11:00:00-04:00')
  const snow=profile(site,false,officialOrigin)
  const host=await owner('view')
  const target=host.family.find(p=>p.name==='Snow')
  await owner('person',{year:2027,id:target.id,name:'Snow',email:'snow@example.org',rosterVersion:host.rosterVersion})
  await snow('join',account('Snow'))
  const mint=(await guest('view')).id
  for(const person of [owner,guest,snow])await person('participate',{year:2027,active:true})
  for(const person of [owner,snow])await person('choose',{year:2027,avoid:[mint],want:[]})
  for(const person of [owner,guest,snow]){
    const v=await person('view')
    assert.doesNotMatch(JSON.stringify(v),/"(avoided|granted|requested|forced)"\s*:/)
    assert.deepEqual(v.mine.avoid,person===guest?[]:[mint])
    if(person===owner) assert.deepEqual(v.health,{state:'incomplete'})
  }
  at('2027-10-12T20:00:00-04:00')
  const picks=[]
  for(const person of [owner,guest,snow]){
    const v=await person('view')
    assert.equal(v.phase,'released')
    assert.doesNotMatch(JSON.stringify(v),/"(avoided|granted|requested|forced)"\s*:/)
    picks.push((await person('reveal',{year:2027})).id)
  }
  assert.equal(new Set(picks).size,3)
  assert.equal(picks.filter(id=>id===mint).length,1)
})
