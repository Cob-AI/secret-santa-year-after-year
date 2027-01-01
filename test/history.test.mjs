import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { start, client, register } from './helpers.mjs'
import { addPerson } from '../lib/common.mjs'
import { verify } from '../lib/draw.mjs'
import { fresh, act, personal, advanceSeason } from '../lib/exchange.mjs'
import { actualPick, applyEdits, editHistory } from '../lib/history.mjs'

async function setup(t) {
  const base = await start(t),
    admin = client(base),
    member = client(base)
  const creds = { email: 'mint@example.org', pass: randomUUID() }
  await register(admin, 'Pine')
  await admin('person', { name: 'Winter Fox', preferred: 'Win', email: creds.email })
  await admin('person', { name: 'Maple Stone' })
  await admin('person', { name: 'Cedar Tree' })
  const { directory } = await admin('view')
  const [a, b, c, d] = directory.map((x) => x.id)
  return { admin, member, creds, a, b, c, d }
}

test('first sign-in offers one private review with imported names and allows a person to come back later', async (t) => {
  const { admin, member, creds, a, b, c } = await setup(t)
  await admin('import', { entries: [{ from: b, to: c, season: 2026 }] })
  assert.equal((await member('view')).past, undefined)
  assert.equal((await member('join', creds)).offerReview, true)
  const first = await member('view')
  assert.equal(first.past[2026].name, 'Maple Stone')
  assert.deepEqual((await admin('view')).past, {})
  await member('logout')
  assert.equal((await member('login', creds)).offerReview, false)
  assert.deepEqual((await member('view')).past, first.past)
})

test('history edits are atomic, version checked, giver-specific and cannot invent an app season pick', async (t) => {
  const { admin, member, creds, a, b, c, d } = await setup(t)
  await admin('import', {
    entries: [
      { from: b, to: c, season: 2026 },
      { from: a, to: c, season: 2025 },
    ],
  })
  await member('join', creds)
  const save = (changes) => ({ changes })
  const fix = { season: 2026, previous: c, to: d }
  await member('reviewHistory', save([fix, { season: 2025, previous: '', to: c }]), 400)
  assert.equal((await member('view')).past[2026].id, c)
  await member('reviewHistory', save([{ ...fix, from: a }]), 400)
  await member('reviewHistory', save([{ season: 2027, previous: '', to: a }]), 400)
  await member('reviewHistory', save([{ ...fix, to: b }]), 400)
  await member('reviewHistory', save([fix, { season: 2025, previous: '', to: a }]))
  await member('reviewHistory', save([fix]), 409)
  assert.equal((await member('view')).past[2026].id, d)
  assert.equal((await admin('view')).past[2025].id, c)
  await member('reviewHistory', save([{ season: 2026, previous: d, to: '' }]))
  assert.equal((await member('view')).past[2026], undefined)
  await admin('import', { entries: [{ from: b, to: c, season: 2026 }] }, 400)
})

test('edits after closing are visible to their giver but only take effect on reopen or rollover', async (t) => {
  const { admin, member, creds, a, b, c } = await setup(t)
  await member('join', creds)
  await member('participate', { active: true })
  await admin('participate', { active: true })
  await admin('lock')
  await admin('generate')
  const { draft } = await admin('view')
  await member('reviewHistory', { changes: [{ season: 2026, previous: '', to: a }] })
  const edited = await member('view')
  assert.equal(edited.past[2026].id, a)
  assert.deepEqual((await admin('view')).draft, draft)
  await admin('release', { version: draft.version })
  const pick = await member('reveal')
  await member('reviewHistory', { changes: [{ season: 2026, previous: a, to: c }] })
  assert.deepEqual(await member('reveal'), pick)
  await admin('rollover')
  assert.equal((await member('view')).past[2026].id, c)
  assert.equal((await member('view')).past[2027].name, pick.name)
  await member('reviewHistory', { changes: [{ season: 2027, previous: a, to: '' }] }, 400)
  await member('reviewHistory', { changes: [{ season: 2027, previous: a, to: c }] })
  assert.deepEqual((await member('view')).past[2027], {
    id: c,
    name: 'Maple Stone',
    assignedId: a,
  })
  await admin('lock')
  await member('reviewHistory', { changes: [{ season: 2026, previous: c, to: '' }] })
  await admin('reopen')
  assert.equal((await member('view')).past[2026], undefined)
})

test('a released pick can be corrected privately and only its giver sees the change', async (t) => {
  const { admin, member, creds, a, b, c } = await setup(t)
  await member('join', creds)
  await member('participate', { active: true })
  await admin('participate', { active: true })
  await admin('lock')
  await admin('generate')
  const { draft } = await admin('view')
  const fix = { season: 2027, previous: a, to: c }
  await member('reviewHistory', { changes: [fix] }, 400)
  await admin('release', { version: draft.version })
  const { release } = await admin('view')
  await member('reviewHistory', { changes: [fix] })
  const pick = await member('reveal')
  assert.equal(pick.id, a)
  assert.equal(pick.name, 'Pine')
  assert.equal(pick.actualId, c)
  assert.equal((await admin('reveal')).actualId, b)
  for (const person of [admin, member]) {
    const view = await person('view')
    assert.deepEqual(view.past, {})
    assert.doesNotMatch(JSON.stringify(view), /actualGifts|actualId|assignedId/)
  }
  assert.deepEqual((await admin('view')).release, release)
  await member('reviewHistory', { changes: [fix] }, 409)
  await admin('rollover')
  assert.deepEqual((await member('view')).past[2027], {
    id: c,
    name: 'Maple Stone',
    assignedId: a,
  })
  assert.equal((await admin('view')).past[2027].id, b)
})

// Five people in a ring, each giving to the next.
function releasedRing() {
  const s = fresh()
  const ids = ['Pine', 'Fox', 'Maple', 'Cedar', 'Birch'].map((name) => addPerson(s, name))
  for (const id of ids) s.people[id].active = true
  s.history[2027] = ring(ids, 1)
  s.phase = 'released'
  return { s, ids }
}
const ring = (ids, step) =>
  Object.fromEntries(ids.map((id, i) => [id, ids[(i + step) % ids.length]]))

test('both sides of a swap are entered separately without changing the released draw', () => {
  const { s, ids } = releasedRing()
  const [a, b, c, d] = ids
  const drawn = structuredClone(s.history[2027])
  editHistory(s, a, [{ season: 2027, previous: b, to: d }])
  assert.equal(actualPick(s, a), d)
  assert.equal(actualPick(s, c), d)
  editHistory(s, c, [{ season: 2027, previous: d, to: b }])
  assert.equal(actualPick(s, c), b)
  assert.deepEqual(s.history[2027], drawn)
  advanceSeason(s, 2028)
  assert.deepEqual(s.archives[2027].picks, drawn)
  assert.deepEqual(s.history[2027], { ...drawn, [a]: d, [c]: b })
  assert.equal(s.actualGifts, undefined)
  assert.equal(personal(s, { person: a }).past[2027].assignedId, b)
})

test('current corrections are atomic, version checked, resettable and need a released pick', () => {
  const { s, ids } = releasedRing()
  const [a, b, c, d] = ids
  const late = addPerson(s, 'Late')
  const before = structuredClone(s)
  const refuse = (id, changes, status = 400) => {
    assert.throws(() => editHistory(s, id, changes), { status })
    assert.deepEqual(s, before)
  }
  const fix = { season: 2027, previous: b, to: c }
  refuse(a, [fix, { season: 2026, previous: '', to: a }])
  refuse(
    a,
    [
      { season: 2026, previous: '', to: d },
      { ...fix, previous: d },
    ],
    409,
  )
  refuse(a, [fix, fix])
  for (const to of ['', a, 'nobody', undefined]) refuse(a, [{ ...fix, to }])
  refuse(a, [{ ...fix, from: b }])
  refuse(a, [{ ...fix, season: '2027' }])
  refuse(a, [{ ...fix, season: 2028, previous: '' }])
  refuse(late, [{ ...fix, previous: '' }])
  editHistory(s, a, [fix])
  editHistory(s, a, [{ season: 2027, previous: c, to: b }])
  assert.equal(actualPick(s, a), b)
  advanceSeason(s, 2028)
  assert.deepEqual(s.history, before.history)
})

test('a correction lapses when its pick is redrawn, held or withdrawn', () => {
  const { s, ids } = releasedRing()
  const [a, b, c, d] = ids
  editHistory(s, a, [{ season: 2027, previous: b, to: c }])
  const drawn = s.history[2027]
  s.history[2027] = { ...drawn, [a]: d }
  assert.equal(actualPick(s, a), d)
  const { [a]: gone, ...rest } = drawn
  s.history[2027] = rest
  assert.equal(actualPick(s, a), undefined)
  delete s.history[2027]
  s.phase = 'locked'
  assert.equal(actualPick(s, a), undefined)
  assert.throws(() => editHistory(s, a, [{ season: 2027, previous: '', to: c }]), { status: 400 })
  applyEdits(s)
  assert.deepEqual(s.actualGifts, { [a]: { assignedId: b, to: c } })
  advanceSeason(s, 2028)
  assert.equal(s.history[2027], undefined)
  assert.equal(s.actualGifts, undefined)
})

test('corrections decide which picks stand when a redraw is unfinished at Christmas', () => {
  const { s, ids } = releasedRing()
  const [a, b, c, d, e] = ids
  // Fox leaves. Pine was giving to Cedar instead, and Maple had named Fox.
  editHistory(s, a, [{ season: 2027, previous: b, to: d }])
  editHistory(s, c, [{ season: 2027, previous: d, to: b }])
  s.redraw = { status: 'pending', prior: s.history[2027] }
  delete s.history[2027]
  s.phase = 'locked'
  s.people[b].active = false
  advanceSeason(s, 2028)
  const kept = { [a]: b, [c]: d, [d]: e, [e]: a }
  assert.deepEqual(s.archives[2027].kept, kept)
  assert.deepEqual(s.history[2027], { ...kept, [a]: d })
  // Everyone who stayed is still protected from a repeat.
  for (const id of ids) s.people[id].active = true
  assert.equal(verify(s, ring(ids, 1)).valid, false)
  act(s, { person: a, admin: true }, 'lock', {})
  editHistory(s, e, [{ season: 2027, previous: a, to: c }])
  assert.equal(s.history[2027][e], a)
  act(s, { person: a, admin: true }, 'reopen', {})
  assert.equal(s.history[2027][e], c)
  assert.deepEqual(s.archives[2027].kept, kept)
})

test('past app seasons can be corrected and reset, waiting for reopening while closed', () => {
  const { s, ids } = releasedRing()
  const [a, b, c, d] = ids
  const admin = { person: a, admin: true }
  advanceSeason(s, 2028)
  const archive = structuredClone(s.archives[2027])
  editHistory(s, a, [{ season: 2027, previous: b, to: c }])
  assert.equal(s.history[2027][a], c)
  act(s, admin, 'lock', {})
  editHistory(s, a, [{ season: 2027, previous: c, to: d }])
  assert.equal(s.history[2027][a], c)
  assert.deepEqual(personal(s, { person: a }).past[2027], { id: d, name: 'Cedar', assignedId: b })
  act(s, admin, 'reopen', {})
  assert.equal(s.history[2027][a], d)
  const { assignedId } = personal(s, { person: a }).past[2027]
  editHistory(s, a, [{ season: 2027, previous: d, to: assignedId }])
  assert.equal(s.history[2027][a], b)
  assert.deepEqual(s.archives[2027], archive)
})

test('next year’s draw avoids the actual recipient', () => {
  for (const corrected of [false, true]) {
    const { s, ids } = releasedRing()
    const [a, b, c] = ids
    if (corrected) editHistory(s, a, [{ season: 2027, previous: b, to: c }])
    advanceSeason(s, 2028)
    for (const id of ids) s.people[id].active = true
    // This ring gives a to c, which only repeats 2027 after the correction.
    assert.equal(verify(s, ring(ids, 2)).valid, !corrected)
  }
})

test('manual sheet snapshots merge missing years, handle preferred names and report conflicts without exposing picks', async (t) => {
  const { admin, member, creds, a, b, c, d } = await setup(t)
  const header = 'Name,Email,2026 name,2025 name,2024 name,2023 name,2022 name\r\n'
  const text =
    header + 'Win Fox,mint@example.org,Maple,Cedar Tree,,,\r\nCedar Tree,,Win Fox,,,,\r\n'
  const preview = await admin('previewList', { text })
  assert.equal(preview.history.added, 3)
  assert.deepEqual(preview.history.issues, [])
  assert.equal((await admin('view')).directory.length, 4)
  await admin('loadList', { text, version: preview.version })
  await member('join', creds)
  const prior = await member('view')
  assert.equal(prior.past[2026].id, c)
  assert.equal(prior.past[2025].id, d)
  assert.equal(prior.past[2024], undefined)
  assert.deepEqual((await admin('view')).past, {})
  const again = await admin('previewList', { text })
  assert.equal(again.history.added, 0)
  assert.equal(again.history.same, 3)
  await member('reviewHistory', {
    changes: [
      { season: 2026, previous: c, to: a },
      { season: 2025, previous: d, to: '' },
    ],
  })
  await admin('loadList', { text, version: again.version }, 409)
  const later = text.replace('Cedar Tree,,,', 'Cedar Tree,Pine,,')
  const changes = await admin('previewList', { text: later })
  assert.equal(changes.history.added, 1)
  assert.equal(changes.history.issues.length, 2)
  assert.doesNotMatch(JSON.stringify(changes.history), /Maple|Cedar|Pine|@/)
  await admin('loadList', { text: later, version: changes.version })
  const next = await member('view')
  assert.equal(next.past[2026].id, a)
  assert.equal(next.past[2025], undefined)
  assert.equal(next.past[2024].id, a)
  await member('previewList', { text }, 403)
  await admin('lock')
  await admin('previewList', { text }, 400)
})

test('sheets flag ambiguous names, self-picks and both sides of a duplicate recipient without guessing', async (t) => {
  const { admin, member, creds } = await setup(t)
  await admin('person', { name: 'Maple Wood' })
  const text =
    'Name\tEmail\t2026 name\t2025 name\t2024 name\nWinter Fox\t\tPine\tMaple\tWin Fox\nCedar Tree\t\tPine\tWin\tMystery'
  const preview = await admin('previewList', { text })
  assert.equal(preview.history.issues.length, 5)
  assert.equal(preview.history.added, 1)
  await admin('loadList', { version: preview.version, text })
  await member('join', creds)
  assert.deepEqual((await member('view')).past, {})
  await admin('previewList', { text: text.replace('2026 name', '2027 name') }, 400)
})

test('best guesses become regular picks immediately and respect corrections on later imports', async (t) => {
  const { admin, member, creds, a, c, d } = await setup(t)
  const text =
    'Name,Email,2026 name,2025 name,2024 name,2023 name,2022 name\nWin Fox,,Maple S ??,Cedar (?),Maybe Pine,Maple (unsure),Cedar Tree I think'
  const plan = await admin('previewList', { text })
  assert.deepEqual(plan.history, { added: 5, same: 0, issues: [] })
  await admin('loadList', { text, version: plan.version })
  await member('join', creds)
  const prior = await member('view')
  assert.deepEqual(prior.past[2026], { id: c, name: 'Maple Stone' })
  assert.equal(prior.past[2025].id, d)
  assert.equal(prior.past[2024].id, a)
  await member('participate', { active: true })
  assert.equal((await admin('view')).health.missing, 0)
  await member('choose', { want: [c], avoid: [] })
  await member('reviewHistory', {
    changes: [
      { season: 2026, to: a, previous: c },
      { season: 2025, to: '', previous: d },
    ],
  })
  const next = await member('view')
  assert.equal(next.past[2026].id, a)
  assert.equal(next.past[2025], undefined)
  const repeat = await admin('previewList', { text })
  assert.equal(repeat.history.added, 0)
  assert.equal(repeat.history.same, 3)
  assert.equal(repeat.history.issues.length, 2)
})

test('an ambiguous, duplicated or missing name never becomes an invented pick', async (t) => {
  const { admin } = await setup(t)
  await admin('person', { name: 'Maple Wood' })
  const text =
    'Name,Email,2026 name,2025 name,2024 name,2023 name,2022 name\nWinter Fox,,Maple?,Cedar??,??,Cedar or Pine?,(Pine?)\nPine,,,Cedar,,,'
  const plan = await admin('previewList', { text })
  assert.equal(plan.history.added, 1)
  assert.equal(plan.history.issues.length, 4)
})

test('local staging and direct spreadsheet previews agree on preferred names, initials, Unicode and ambiguous recipients', async (t) => {
  const { execFileSync } = await import('node:child_process')
  const { admin } = await setup(t)
  await admin('person', { name: 'Maple Wood' })
  const text =
    'Name,Email,2026 name,2025 name,2024 name,2023 name,2022 name\nCedar Tree,,Ｗin Fox,Win F,WIN,Winter Fox?,Maple'
  const direct = await admin('previewList', { text })
  const staged = JSON.parse(
    execFileSync(
      'python3',
      [
        '-c',
        `
import csv, json, sys
from scripts.stage_history import prepare
names=['Winter\u00a0  Fox','Cedar Tree','Maple Stone','Maple Wood']
people=[{'Name':n,'Email':'','Preferred name':'Win' if n.startswith('Winter') else ''} for n in names]
print(json.dumps(prepare(people,{'aliases':{}},csv.reader(sys.stdin))))
`,
      ],
      { input: text, encoding: 'utf8' },
    ),
  )
  assert.equal(staged.picks, direct.history.added)
  assert.equal(staged.unresolved.length, direct.history.issues.length)
  assert.equal(staged.picks, 4)
  assert.equal(staged.unresolved.length, 1)
})

test('first sign-in and repeated spreadsheet imports show the same saved pick', async (t) => {
  const owner = client(await start(t)),
    pass = randomUUID()
  await register(owner, 'Oak', pass)
  const text = 'Name,Email,2026 name\nOak,oak@example.org,Cedar?\nCedar,cedar@example.org,'
  const first = await owner('previewList', { text })
  await owner('loadList', { text, version: first.version })
  await owner('logout')
  assert.equal((await owner('login', { email: 'oak@example.org', pass })).offerReview, true)
  const repeat = await owner('previewList', { text })
  assert.deepEqual(repeat.history, { added: 0, same: 1, issues: [] })
  assert.equal((await owner('view')).past[2026].name, 'Cedar')
})
