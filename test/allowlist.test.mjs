import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { start, client } from './helpers.mjs'

async function trial(t) {
  const url = await start(t)
  const admin = client(url)
  await admin('setup', { name: 'Pine', email: 'pine@example.org', pass: randomUUID() })
  return { url, admin }
}
test('only a prelisted address can set the first password, once, with no public list or approval', async (t) => {
  const { url, admin } = await trial(t)
  const guest = client(url)
  const pass = randomUUID()
  const stranger = await guest('join', { email: 'unknown@example.org', name: 'Pine', pass }, 403)
  assert.equal((await guest('view')).role, 'public')
  await admin('person', { name: 'Fern', email: ' Fern+Gifts@EXAMPLE.ORG ' })
  const before = await admin('view')
  const entry = before.directory.find((p) => p.name === 'Fern')
  assert.equal(entry.email, 'fern+gifts@example.org')
  assert.equal(entry.linked, false)
  assert.doesNotMatch(JSON.stringify(await guest('view')), /Fern|example\.org/i)
  await guest('join', {
    email: 'FERN+gifts@example.org',
    pass,
    name: 'Fake',
    person: before.id,
    admin: true,
  })
  assert.equal((await admin('view')).rosterVersion, before.rosterVersion)
  const view = await guest('view')
  assert.equal(view.id, entry.id)
  assert.equal(view.role, 'member')
  assert.equal(view.name, 'Fern')
  const { contactEmail, ...otherFields } = view
  assert.equal(contactEmail, 'pine@example.org')
  assert.doesNotMatch(JSON.stringify(otherFields), /@example|reference|pendingApproval/i)
  assert.equal((await admin('view')).directory.length, 2)
  const other = client(url)
  assert.deepEqual(await other('join', { email: entry.email, pass: randomUUID() }, 403), stranger)
  await other('join', { email: 'pine@example.org', pass: randomUUID() }, 403)
  await guest('logout')
  await guest('login', { email: entry.email, pass })
  assert.equal((await guest('view')).id, entry.id)
})

test('paste or CSV previews are private, atomic, and bind each address to the intended history', async (t) => {
  const { admin, url } = await trial(t)
  const guest = client(url)
  await admin('person', { name: 'Rowan' })
  const id = (await admin('view')).directory.find((p) => p.name === 'Rowan').id
  const text =
    '\uFEFFName,Email,Generation\r\n"Rowan",rowan@example.org,Older\r\n"Finch, Sky",sky@example.org,Second'
  await guest('previewList', { text }, 403)
  const { rows, version } = await admin('previewList', { text })
  assert.deepEqual(
    rows.map((r) => r.action),
    ['Link', 'Add'],
  )
  await guest('join', { email: 'rowan@example.org', pass: randomUUID() }, 403)
  await admin('loadList', { text, version })
  await guest('join', { email: 'rowan@example.org', pass: randomUUID() })
  assert.equal((await guest('view')).id, id)
  await guest('loadList', { text, version }, 403)
  await admin('loadList', { text, version }, 409)
  const good = await admin('view')
  assert.equal(good.directory.length, 3)
  for (const bad of [
    'Twist\tone@example.org\nOther\tONE@example.org',
    'Rowan\tnew@example.org',
    'Mint\tsky@example.org',
    'New\ta@example.org\nOops\tinvalid',
    'New\tnew@example.org\nnew\tother@example.org',
    'Rowan\trowan@example.org\tSouth',
  ]) {
    await admin('previewList', { text: bad }, 400)
    await admin('loadList', { text: bad }, 400)
  }
  assert.deepEqual((await admin('view')).directory, good.directory)
  const paste = 'Name\tEmail\nBirch\tb@example.org'
  const plan = await admin('previewList', { text: paste })
  await admin('loadList', { text: paste, version: plan.version })
  assert.equal((await admin('view')).directory.length, 4)
})

test('only the organizer can reopen sign-in, preserving identity and history, or remove access', async (t) => {
  const { admin, url } = await trial(t)
  const guest = client(url),
    pass = randomUUID(),
    email = 'elm@example.org'
  await admin('person', { name: 'Elm', email })
  await guest('join', { email, pass })
  const id = (await guest('view')).id
  const owner = (await admin('view')).id
  await guest('past', { to: owner, season: 2026 })
  const loginId = (await admin('view')).directory.find((d) => d.id === id).loginId
  const reset = { person: id, loginId, action: 'reset' }
  await guest('manageAccess', reset, 403)
  await admin('manageAccess', { ...reset, person: owner }, 403)
  await admin('manageAccess', reset)
  assert.equal((await guest('view')).role, 'public')
  await guest('login', { email, pass }, 403)
  await guest('join', { email, pass: randomUUID() })
  await admin('manageAccess', reset, 409)
  assert.equal((await guest('view')).past[2026].id, owner)
  const next = (await admin('view')).directory.find((d) => d.id === id).loginId
  await admin('manageAccess', { person: id, loginId: next, action: 'remove' })
  assert.equal((await guest('view')).role, 'public')
  await guest('join', { email, pass }, 403)
})
test('retirement disables access but a seasonal opt-out permits returning', async (t) => {
  const { admin, url } = await trial(t),
    guest = client(url)
  const email = 'elm@example.org',
    pass = randomUUID()
  await admin('person', { name: 'Elm', email })
  await guest('join', { email, pass })
  const id = (await guest('view')).id
  await guest('participate', { active: false })
  assert.equal((await guest('view')).role, 'member')
  await admin('person', { id, name: 'Elm', retired: true })
  await guest('login', { email, pass }, 403)
  assert.equal((await guest('view')).role, 'public')
})

test('spreadsheet resolves couples across rows, protects opt-ins on reimport and never guesses from a home', async (t) => {
  const { admin, url } = await trial(t)
  const header = 'Name,Email,Partner,Generation,Participation,Preferred name\n'
  const text =
    header +
    'Snowflake Hill,snow@example.org,Frost,Second,Opt in,Snow\nFrost,frost@example.org,,Second,Opt in,\nCloud,cloud@example.org,,Older,Annual,'
  const plan = await admin('previewList', { text })
  assert.equal(plan.rows[1].partner, 'Snowflake Hill')
  assert.equal(plan.rows[0].active, false)
  await admin('loadList', { text, version: plan.version })
  const guest = client(url)
  await guest('join', { email: 'snow@example.org', pass: randomUUID() })
  assert.equal((await guest('view')).name, 'Snow Hill')
  await guest('participate', { active: true })
  const latest = await admin('previewList', { text })
  assert.ok(latest.rows.every((r) => r.action === 'Keep'))
  await admin('loadList', { text, version: latest.version })
  const before = await admin('view')
  const frost = before.directory.find((d) => d.name === 'Frost').id
  assert.equal(before.people[frost].partner, (await guest('view')).id)
  assert.equal(before.people[frost].generation, 'second')
  assert.deepEqual(before.attendance, { in: 1, out: 0, pending: 3 })
  for (const bad of [
    'Name,Email,Household\nSky,sky@example.org,One',
    header + 'Sky,sky@example.org,Frost',
    header + 'Sky,sky@example.org,Sky',
    header + 'Sky,sky@example.org,Mist',
    header + 'Sky,sky@example.org,,Unknown',
    header + 'Sky,sky@example.org,,,sometimes',
    header + 'Sky,sky@example.org,Ice\nIce,ice@example.org,Sun\nSun,sun@example.org',
    header + 'Mist Hill,mist@example.org,,Second,Annual,Snow',
  ])
    await admin('previewList', { text: bad }, 400)
  assert.deepEqual((await admin('view')).people, before.people)
  const update = header + 'Cloud,cloud@example.org,,Second,Opt in,'
  const preview = await admin('previewList', { text: update })
  assert.equal(preview.rows[0].action, 'Update')
  await admin('lock')
  await admin('previewList', { text: update }, 400)
  await admin('loadList', { text: update, version: preview.version }, 400)
})
test('previews detect a change to an existing partner and never drop access from a blank cell', async (t) => {
  const { admin } = await trial(t)
  const text = 'Name,Email,Partner,Participation\nLeaf,,Pine,Opt in'
  const plan = await admin('previewList', { text })
  assert.equal(plan.rows[0].email, '')
  await admin('person', { id: (await admin('view')).id, name: 'Pine', generation: 'older' })
  await admin('loadList', { text, version: plan.version }, 409)
  const updated = await admin('previewList', { text })
  await admin('loadList', { text, version: updated.version })
  const next = await admin('previewList', { text: 'Name,Email\nPine,' })
  assert.equal(next.rows[0].email, 'pine@example.org')
  assert.equal(next.rows[0].partner, 'Leaf')
  assert.equal(next.rows[0].action, 'Keep')
  const pending = await admin('previewList', { text: 'Name,Email\nSky,' })
  assert.equal(pending.rows[0].response, 'pending')
  assert.equal(pending.rows[0].email, '')
})

test('only the owner can confirm a new email for a claimed profile, preserving its password and history', async (t) => {
  const {url,admin}=await trial(t)
  const guest=client(url), pass=randomUUID(), email='elm@example.org'
  await admin('person',{name:'Elm',email})
  await guest('join',{email,pass})
  const id=(await guest('view')).id
  const signed=await admin('view')
  await guest('past',{season:2026,to:signed.id})
  const account=signed.directory.find(p=>p.id===id)
  const updated={id,name:'Elm',email:'spruce@example.org',changeLoginId:account.loginId,rosterVersion:signed.rosterVersion}
  await guest('person',updated,403)
  await admin('person',{...updated,changeLoginId:randomUUID()},409)
  await admin('person',{...updated,email:'pine@example.org'},400)
  await admin('person',{...updated,email:''},400)
  await admin('person',{...updated,id:signed.id,changeLoginId:signed.directory.find(p=>p.owner).loginId},403)
  await admin('person',updated)
  await admin('person',{...updated,email:'stale@example.org'},409)
  const returning=client(url)
  await returning('login',{email,pass},403)
  await returning('login',{email:updated.email,pass})
  assert.equal((await returning('view')).id,id)
  assert.equal((await returning('view')).past[2026].id,signed.id)
  assert.equal((await admin('view')).directory.find(p=>p.id===id).loginId,account.loginId)
})
