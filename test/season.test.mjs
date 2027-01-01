import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { start, client, register } from './helpers.mjs'
export async function family(t) {
  const base = await start(t)
  const admin = client(base),
    guest = client(base)
  await register(admin, 'Pine')
  await admin('person', { name: 'Fern', email: 'fern@example.org' })
  await guest('join', { email: 'fern@example.org', pass: randomUUID() })
  await admin('participate', { active: true })
  await guest('participate', { active: true })
  const a = (await admin('view')).id,
    b = (await guest('view')).id
  return { admin, guest, a, b, base }
}
async function attending(admin, base, name) {
  const login = { email: name.toLowerCase() + '@example.org', pass: randomUUID() }
  await admin('person', { name, email: login.email })
  const user = client(base)
  await user('join', login)
  await user('participate', { active: true })
  return user
}
test('only organizer can configure the season, the participant can sit out', async (t) => {
  const { admin, guest, a, b } = await family(t)
  await guest('person', { id: a, name: 'Mint' }, 403)
  await admin('person', { id: b, name: 'Juniper', active: true, bans: [a] }, 400)
  await admin('person', { id: b, name: 'Juniper', active: true })
  assert.equal((await guest('view')).name, 'Juniper')
  assert.equal((await guest('view')).people, undefined)
  await guest('participate', { active: false })
  const state = await admin('view')
  assert.equal(state.people[b].active, false)
  assert.equal(state.people[b].bans, undefined)
  assert.deepEqual((await guest('view')).mine.avoid, [])
  assert.equal(state.year, 2027)
  await admin('rollover', {}, 400)
})

test('only private choices are visible and historical conflicts cannot erase existing picks', async (t) => {
  const { admin, guest, a, b } = await family(t)
  await admin('person', { name: 'Berry' })
  const c = Object.keys((await admin('view')).people).find((x) => x !== a && x !== b)
  await guest('choose', { want: [a], avoid: [a] }, 400)
  await guest('choose', { want: [a], avoid: [c] })
  assert.deepEqual((await guest('view')).mine, { want: [a], avoid: [c] })
  assert.deepEqual((await admin('view')).mine, { want: [], avoid: [] })
  await guest('past', { season: 2026, to: c })
  await admin('import', { entries: [{ season: 2026, from: a, to: c }] }, 400)
  assert.equal((await guest('view')).past[2026].name, 'Berry')
  await guest('import', { entries: [] }, 403)
  await admin('lock')
  await guest('choose', { want: [], avoid: [] }, 400)
  await guest('past', { season: 2026, to: a }, 400)
})

test('private release, stale drafts and automatic yearly rollover', async (t) => {
  const { admin, guest, a, b } = await family(t)
  await guest('reveal', {}, 400)
  await admin('lock')
  await admin('generate')
  const old = (await admin('view')).draft
  assert.equal(old.report.valid, true)
  assert.equal(old.picks, undefined)
  await guest('reveal', {}, 400)
  await guest('release', { version: old.version }, 403)
  await admin('reopen')
  await admin('lock')
  await admin('generate')
  await admin('release', { version: old.version }, 400)
  const version = (await admin('view')).draft.version
  await admin('release', { version })
  await admin('release', { version }, 400)
  assert.deepEqual(await guest('reveal'), { name: 'Pine', id: a, actualId: a })
  assert.equal((await guest('view')).past[2027], undefined)
  assert.equal((await guest('view')).specialRule.year, 2027)
  await admin('rollover')
  await admin('person', { id: a, name: 'Oak' })
  const next = await guest('view')
  assert.equal(next.year, 2028)
  assert.equal(next.specialRule, null)
  assert.equal(next.response, 'pending')
  assert.equal(next.past[2027].name, 'Pine')
  await guest('reveal', {}, 400)
})

test('organizer checks detect forced picks and a simulation cannot affect real choices', async (t) => {
  const { admin, guest, a, b } = await family(t)
  const before = await admin('view')
  assert.equal(before.health.forced, 2)
  assert.equal(before.health.missing, 4)
  assert.equal((await guest('view')).health, undefined)
  const trial = await admin('simulate', { out: [a], years: 5 })
  assert.equal(trial.health.state, 'blocked')
  assert.deepEqual(trial.health.shortage, { givers: 1, recipients: 0 })
  assert.equal(trial.health.picks, undefined)
  const after = await admin('view')
  assert.deepEqual(after, before)
  await guest('choose', { want: [], avoid: [a] })
  const { health } = await admin('view')
  // A name to avoid yields to the only possible match. The two-year repeat rule does not.
  assert.equal(health.report.valid, true)
  assert.equal(health.report.avoided, 1)
  assert.ok(!JSON.stringify(health).includes(b))
  await guest('past', { season: 2026, to: a })
  const hard = (await admin('view')).health
  assert.equal(hard.state, 'blocked')
  assert.ok(hard.remedies.includes('history'))
  await admin('lock')
  await admin('generate', {}, 400)
})

test('a member withdraws in one step after the draw and the fewest possible picks change', async (t) => {
  const { admin, guest, a, b, base } = await family(t)
  const staying = [admin]
  for (const name of ['Birch', 'Oak', 'Ash']) staying.push(await attending(admin, base, name))
  const reveals = () => Promise.all(staying.map(async (user) => (await user('reveal')).name))
  // Ensure the withdrawing person is part of a cycle of at least three.
  await guest('choose', { want: [a], avoid: [] })
  await admin('choose', { want: [], avoid: [b] })
  await guest('withdraw', { year: 2027 }, 400)
  await admin('lock')
  await guest('withdraw', { year: 2027 }, 400)
  await admin('generate')
  await guest('withdraw', { year: 2027 }, 400)
  await admin('release', { version: (await admin('view')).draft.version })
  const original = await reveals()
  assert.equal((await guest('view')).drawUpdated, false)
  await guest('withdraw', {}, 400)
  await guest('withdraw', { year: 2026 }, 400)
  assert.deepEqual(await reveals(), original)
  await guest('withdraw', { year: 2027 })
  const updated = await reveals()
  assert.equal(updated.filter((name, i) => name !== original[i]).length, 1)
  await guest('reveal', {}, 400)
  await guest('withdraw', { year: 2027 }, 400)
  const state = await admin('view')
  assert.equal(state.release.valid, true)
  assert.equal(state.release.count, 4)
  assert.equal(state.family.find((p) => p.id === b).response, 'out')
  assert.equal(state.family.find((p) => p.id === b).submittedBy, undefined)
  assert.ok(state.events.some((e) => /Fern.*I’m out.*for Fern/.test(e.action)))
  for (const user of [...staying, guest]) {
    const view = await user('view')
    const i = staying.indexOf(user)
    assert.equal(view.drawUpdated, i >= 0 && updated[i] !== original[i])
    assert.equal(view.redraw.changed, view.drawUpdated)
    assert.equal(view.repairBlocked, false)
    assert.equal(view.repair, undefined)
  }
  for (const op of ['previewRepair', 'repair', 'cancelRepair']) {
    await admin(op, { out: a }, 400)
    await guest(op, { out: a }, 403)
  }
  await admin('rollover')
  assert.equal((await admin('view')).drawUpdated, false)
  assert.equal((await guest('view')).past[2027], undefined)
  assert.equal((await admin('view')).past[2027].name, updated[0])
})

test('an impossible withdrawal is still saved, and every pick waits until willing people can be matched', async (t) => {
  const { admin, guest, a, b, base } = await family(t)
  const spruce = await attending(admin, base, 'Spruce')
  const cloud = client(base)
  await admin('person', { name: 'Cloud', email: 'cloud@example.org' })
  await cloud('join', { email: 'cloud@example.org', pass: randomUUID() })
  // Remote volunteering is limited to people who sat out or withdrew.
  await cloud('participate', { year: 2027, active: false })
  await admin('past', { season: 2026, to: b })
  await admin('lock')
  await admin('generate')
  await admin('release', { version: (await admin('view')).draft.version })
  assert.equal((await admin('reveal')).name, 'Spruce')
  await spruce('withdraw', { year: 2027 })
  for (const user of [admin, guest, spruce, cloud]) {
    const view = await user('view')
    assert.equal(view.phase, 'locked')
    assert.equal(view.repairBlocked, true)
    assert.equal(view.drawUpdated, false)
    for (const field of ['repair', 'repairPrior', 'history', 'picks', 'draft', 'release'])
      assert.equal(view[field], undefined)
    assert.equal(view.past[2027], undefined)
    await user('reveal', {}, 400)
  }
  assert.equal((await spruce('view')).response, 'out')
  assert.equal((await guest('view')).people, undefined)

  // Nothing reopens ordinary registration, redraws by hand or enters someone else.
  const held = await admin('view')
  const waiting = held.family.find((p) => p.name === 'Cloud').id
  for (const op of ['lock', 'reopen', 'generate', 'release', 'rollover']) await admin(op, {}, 400)
  await admin('person', { id: waiting, name: 'Cloud' }, 400)
  await admin('setReply', { person: waiting, response: 'in', version: held.rosterVersion }, 400)
  await cloud('participate', { active: true }, 400)
  await guest('choose', { want: [], avoid: [] }, 400)
  assert.equal((await cloud('view')).response, 'out')
  const remote = { year: 2027, redrawId: held.redraw.id }
  assert.equal((await cloud('view')).redraw.remoteOffer, false)
  await cloud('openRemote', remote, 403)
  await admin('openRemote', remote)
  assert.equal((await spruce('view')).redraw.remoteOffer, true)
  assert.equal((await cloud('view')).redraw.remoteOffer, false)
  await spruce('remoteReply', { ...remote, reply: 'no' })
  assert.equal((await cloud('view')).redraw.remoteOffer, true)
  await cloud('remoteReply', { ...remote, reply: 'yes' })
  assert.equal((await guest('view')).phase, 'released')
  assert.equal((await guest('view')).repairBlocked, false)
  assert.equal((await guest('view')).drawUpdated, false)
  assert.equal((await admin('reveal')).name, 'Cloud')
  assert.equal((await guest('reveal')).name, 'Pine')
  assert.equal((await cloud('reveal')).name, 'Fern')
  assert.equal((await spruce('view')).redraw.remoteOffer, false)

  // More people can leave a held draw, and someone who left can choose to return.
  await cloud('withdraw', { year: 2027 })
  assert.equal((await guest('view')).drawUpdated, false)
  await guest('withdraw', { year: 2027 })
  assert.equal((await admin('view')).repairBlocked, true)
  const second = { year: 2027, redrawId: (await admin('view')).redraw.id }
  assert.notEqual(second.redrawId, remote.redrawId)
  await admin('openRemote', second)
  await admin('expandRemote', second)
  await spruce('remoteReply', { ...second, reply: 'yes' })
  assert.equal((await admin('view')).release.count, 2)
  assert.equal((await admin('reveal')).name, 'Spruce')
  assert.equal((await spruce('reveal')).name, 'Pine')
})

test('feedback is visible only in the organizer inbox and excluded from activity records', async (t) => {
  const { admin, guest } = await family(t)
  const message = '<test> More ribbons & holly'
  await guest('feedback', { kind: 'Suggestion', message })
  const state = await admin('view')
  assert.equal(state.inbox[0].message, message)
  assert.doesNotMatch(JSON.stringify(state.events), /ribbons/)
  assert.equal((await guest('view')).inbox, undefined)
  const id = state.inbox[0].id
  await guest('triage', { id, status: 'Accepted' }, 403)
  await admin('triage', { id, status: 'Accepted' })
  assert.equal((await admin('view')).inbox[0].status, 'Accepted')
})

test('rehearsal has 19 active people, ten pairs, one single person and two annual opt-ins', async (t) => {
  const admin = client(await start(t))
  await register(admin, 'Winter')
  await admin('examples')
  const { people, health } = await admin('view')
  const all = Object.values(people)
  assert.equal(all.length, 21)
  assert.equal(all.filter((x) => x.active).length, 19)
  assert.equal(all.filter((x) => x.generation === 'older').length, 6)
  assert.equal(all.filter((x) => x.generation === 'second').length, 15)
  assert.equal(all.filter((x) => x.active === null && x.generation === 'second').length, 2)
  assert.equal(all.filter((x) => x.partner).length, 20)
  for (const [id, x] of Object.entries(people))
    if (x.partner) assert.equal(people[x.partner].partner, id)
  assert.equal(health.report.valid, true)
  await admin('examples', {}, 400)
})

test('a one-season absence expires, while retirement remains until the organizer opts in', async (t) => {
  const { admin, guest, b, base } = await family(t)
  await attending(admin, base, 'Leaf')
  await admin('person', { name: 'Stone', retired: true })
  await guest('participate', { active: false })
  await admin('lock')
  await admin('generate')
  await admin('release', { version: (await admin('view')).draft.version })
  await admin('rollover')
  assert.equal((await guest('view')).response, 'pending')
  assert.equal(
    Object.values((await admin('view')).people).find((x) => x.name === 'Stone').active,
    null,
  )
})
test('organizer can deliberately correct a mistaken import without exposing prior assignments', async (t) => {
  const { admin, guest, a, b } = await family(t)
  await admin('import', { entries: [{ from: b, to: a, season: 2026 }] })
  await admin('correct', { season: 2026, from: b, confirmed: true })
  assert.deepEqual((await guest('view')).past, {})
  await admin('correct', { season: 2027, from: b, confirmed: true }, 400)
})

test('simulation suppresses partner requests and checks all selected years', async (t) => {
  const { admin, guest, a, b } = await family(t)
  await admin('person', { id: a, name: 'Pine', partner: b })
  await guest('choose', { want: [a], avoid: [] })
  await admin('choose', { want: [b], avoid: [] })
  const { health } = await admin('simulate', { out: [], years: 5, strict: true })
  assert.equal(health.state, 'blocked')
  assert.equal(health.missing, 10)
  assert.equal((await admin('view')).health.forced, 2)
})
test('an imported pick cannot be silently cleared by the participant', async (t) => {
  const { admin, guest, a, b } = await family(t)
  await admin('import', { entries: [{ season: 2026, from: b, to: a }] })
  await guest('past', { season: 2026, to: '' }, 400)
  assert.equal((await guest('view')).past[2026].id, a)
})

test('simultaneous release requests apply once and ambiguous stale actions are rejected', async (t) => {
  const { admin } = await family(t)
  await admin('lock')
  await admin('generate')
  const version = (await admin('view')).draft.version
  const responses = await Promise.allSettled([
    admin('release', { version }),
    admin('release', { version }),
  ])
  assert.equal(responses.filter((x) => x.status === 'fulfilled').length, 1)
  assert.equal((await admin('view')).events.filter((x) => x.action === 'Picks released').length, 1)
  await admin('rollover')
  await admin('lock', { year: 2027 }, 400)
})

test('a feedback receipt is private and a retry cannot create two inbox items', async (t) => {
  const { admin, guest } = await family(t)
  const note = { kind: 'Suggestion', message: 'More holly', receipt: randomUUID() }
  await guest('feedback', note)
  await guest('feedback', note)
  assert.equal((await admin('view')).inbox.length, 1)
  assert.deepEqual((await admin('view')).receipts, [])
  assert.deepEqual((await guest('view')).receipts, [note.receipt])
})

test('the organizer sets one mutual partner link, changing a name preserves it and a profile cannot steal a partner', async (t) => {
  const { admin, guest, a, b } = await family(t)
  await admin('person', { id: a, name: 'Pine', partner: b, generation: 'older' })
  let s = await admin('view')
  assert.equal(s.people[b].partner, a)
  assert.equal(s.people[a].partner, b)
  assert.equal(s.people[a].generation, 'older')
  await admin('person', { id: b, name: 'Cedar' })
  await admin('person', { name: 'Birch', partner: b }, 400)
  await admin('person', { id: b, name: 'Cedar', partner: b }, 400)
  await admin('person', { id: a, name: 'Pine', generation: 'unknown' }, 400)
  s = await admin('view')
  assert.equal(s.people[a].partner, b)
  assert.equal(s.people[b].partner, a)
  assert.equal(s.health.state, 'blocked')
  assert.ok(s.health.remedies.includes('partner'))
  assert.equal((await guest('view')).names[a].partner, undefined)
  await admin('person', { id: b, name: 'Cedar', partner: '' })
  s = await admin('view')
  assert.ok(!s.people[b].partner && !s.people[a].partner)
})
test('an occasional participant can register without entering, opt in alone, then default out again', async (t) => {
  const { admin, base } = await family(t)
  const third = client(base),
    fourth = client(base)
  await admin('person', {
    name: 'Frost',
    email: 'frost@example.org',
    optIn: true,
    generation: 'second',
  })
  const three = (await admin('view')).directory.find((p) => p.name === 'Frost').id
  await admin('person', {
    name: 'Spruce',
    email: 'spruce@example.org',
    optIn: true,
    partner: three,
    generation: 'second',
  })
  await third('join', { email: 'frost@example.org', pass: randomUUID() })
  await fourth('join', { email: 'spruce@example.org', pass: randomUUID() })
  assert.equal((await third('view')).active, false)
  assert.equal((await fourth('view')).active, false)
  assert.equal((await admin('view')).health.report.count, 2)
  await third('participate', { active: true })
  assert.equal((await admin('view')).health.report.count, 3)
  assert.equal((await fourth('view')).active, false)
  await admin('lock')
  await fourth('participate', { active: true }, 400)
  await admin('generate')
  await admin('release', { version: (await admin('view')).draft.version })
  await fourth('reveal', {}, 400)
  const firstPick = await third('reveal')
  await admin('rollover')
  const next = await third('view')
  assert.equal(next.active, false)
  assert.equal(next.response, 'pending')
  assert.equal(next.past[2027].name, firstPick.name)
  assert.equal((await admin('view')).people[three].generation, 'second')
})

test('preferred first names appear in choices and the reveal while the organizer keeps full names', async (t) => {
  const { admin, guest, b } = await family(t)
  await admin('person', { id: b, name: 'Winter Fox', preferred: 'Win' })
  assert.equal((await admin('view')).people[b].name, 'Winter Fox')
  assert.equal((await admin('view')).names[b].name, 'Win Fox')
  assert.equal((await guest('view')).name, 'Win Fox')
  await admin('lock')
  await admin('generate')
  await admin('release', { version: (await admin('view')).draft.version })
  assert.equal((await admin('reveal')).name, 'Win Fox')
})

test('generation rules are rehearsal only, with clear errors if a label is missing', async (t) => {
  const { admin, a, b } = await family(t)
  const trial = { out: [], years: 2, sameGeneration: true }
  await admin('simulate', trial, 400)
  await admin('person', { id: a, name: 'Pine', generation: 'older' })
  await admin('person', { id: b, name: 'Fern', generation: 'second' })
  assert.equal((await admin('simulate', trial)).health.state, 'blocked')
  assert.equal((await admin('view')).health.report.valid, true)
  await admin('lock')
  await admin('generate')
  assert.equal((await admin('view')).draft.report.valid, true)
})

test('a stale organizer screen cannot undo an opt-in or close a different roster', async (t) => {
  const { admin, guest, b } = await family(t)
  await guest('participate', { active: false })
  const { rosterVersion } = await admin('view')
  assert.ok(rosterVersion)
  assert.equal((await guest('view')).rosterVersion, undefined)
  await guest('participate', { active: true })
  await admin('person', { id: b, name: 'Spruce', optIn: true, active: false, rosterVersion }, 409)
  await admin('lock', { rosterVersion }, 409)
  assert.equal((await guest('view')).active, true)
  await admin('lock', { rosterVersion: (await admin('view')).rosterVersion })
})

test('a draft automatically checks each possible single withdrawal without changing the draw', async (t) => {
  const { admin, guest, a, b, base } = await family(t)
  await attending(admin, base, 'Spruce')
  // Two of the remaining pairs could exchange gifts. Losing Spruce leaves a forbidden pair.
  await admin('past', { season: 2026, to: b })
  await admin('lock')
  await admin('generate')
  const first = await admin('view')
  assert.deepEqual(first.draft.withdrawals, { checked: 3, blocked: 1 })
  assert.equal(first.repair, undefined)
  assert.equal((await guest('view')).draft, undefined)
  assert.deepEqual((await admin('view')).draft, first.draft)
  await admin('release', { version: first.draft.version })
  assert.equal((await admin('reveal')).name, 'Spruce')
  assert.equal((await guest('reveal')).name, first.names[a].name)
})

test('registration, history review and sign-in never opt anyone in, and only yes enters this year', async (t) => {
  const base = await start(t),
    admin = client(base),
    guest = client(base)
  await register(admin, 'Oak')
  const creds = { email: 'star@example.org', pass: randomUUID() }
  const text =
    'Name,Email,Participation\nStar,star@example.org,Annual\nCloud,cloud@example.org,Opt in'
  const { version } = await admin('previewList', { text })
  await admin('loadList', { version, text })
  await guest('join', { ...creds, active: true })
  await guest('reviewHistory', { changes: [] })
  await guest('logout')
  await guest('login', creds)
  const member = await guest('view')
  assert.equal(member.response, 'pending')
  assert.equal(member.active, false)
  assert.equal((await admin('view')).response, 'pending')
  assert.equal((await admin('view')).directory.length, 3)
  await admin('person', { id: member.id, name: 'Star', active: true })
  assert.equal((await guest('view')).response, 'pending')
  await guest('participate', { active: false, year: 2027 })
  assert.equal((await guest('view')).response, 'out')
  await admin('participate', { active: true, year: 2027 })
  await guest('participate', { active: true, year: 2027 })
  assert.equal((await guest('view')).response, 'in')
  const again = await admin('previewList', { text })
  await admin('loadList', { text, version: again.version })
  const before = await admin('view')
  assert.equal(before.health.report.count, 2)
  assert.deepEqual(before.attendance, { in: 2, out: 0, pending: 1 })
  assert.equal((await guest('view')).attendance, undefined)
  for (const profile of Object.values((await guest('view')).names))
    assert.deepEqual(Object.keys(profile), ['name'])
  await admin('lock')
  await admin('generate')
  await admin('release', { version: (await admin('view')).draft.version })
  assert.equal((await guest('reveal')).name, 'Oak')
  await admin('rollover')
  assert.deepEqual((await admin('view')).attendance, { in: 0, out: 0, pending: 3 })
  await guest('participate', { active: true, year: 2027 }, 400)
  assert.equal((await guest('view')).response, 'pending')
  assert.equal((await guest('view')).past[2027].name, 'Oak')
})

test('a ranking stays private, keeps the submitted order, and can return to equal priority', async (t) => {
  const { admin, guest, a, b, base } = await family(t)
  await attending(admin, base, 'Mist')
  const third = (await admin('view')).directory.find((p) => p.name === 'Mist').id
  const choice = { want: [third, a], avoid: [], ranked: true }
  await guest('choose', choice)
  assert.deepEqual((await guest('view')).mine, choice)
  assert.deepEqual((await admin('view')).mine, { want: [], avoid: [] })
  await guest('choose', { ...choice, ranked: 'true' }, 400)
  await guest('choose', { ...choice, want: [a, a] }, 400)
  await guest('choose', { ...choice, want: [third, b] }, 400)
  await guest('choose', { ...choice, avoid: [a] }, 400)
  assert.deepEqual((await guest('view')).mine, choice)
  await guest('choose', { ...choice, ranked: false })
  assert.deepEqual((await guest('view')).mine, { want: [third, a], avoid: [] })
  await guest('choose', choice)
  await admin('lock')
  await admin('generate')
  await admin('release', { version: (await admin('view')).draft.version })
  assert.equal((await guest('reveal')).name, 'Mist')
  await admin('rollover')
  assert.deepEqual((await guest('view')).mine, { want: [], avoid: [] })
})

test('only a current admin can withdraw someone else, without seeing anyone’s draw, account or wishes', async (t) => {
  const { admin, guest, base, a, b } = await family(t)
  const rowanUser = await attending(admin, base, 'Rowan')
  const iceUser = await attending(admin, base, 'Ice')
  const rowan = (await admin('view')).directory.find((x) => x.name === 'Rowan').id
  const delegate = async (enabled) =>
    admin('setAdmin', { person: b, enabled, version: (await admin('view')).rosterVersion })
  await admin('lock')
  await admin('generate')
  await admin('release', { version: (await admin('view')).draft.version })
  for (const out of [a, b, rowan, null]) await guest('withdraw', { year: 2027, out }, 403)
  await delegate(true)
  await guest('withdraw', { out: rowan }, 400)
  await guest('withdraw', { year: 2026, out: rowan }, 400)
  for (const out of [b, 'missing', '__proto__', null, [rowan]])
    await guest('withdraw', { year: 2027, out }, 400)
  await delegate(false)
  await guest('withdraw', { year: 2027, out: rowan }, 403)
  assert.equal((await admin('view')).release.count, 4)
  await delegate(true)
  assert.deepEqual(await guest('withdraw', { year: 2027, out: rowan }), { ok: true })
  await guest('withdraw', { year: 2027, out: rowan }, 400)
  const consent = async () => {
    for (const user of [admin, guest, iceUser]) {
      const { redraw } = await user('view')
      if (redraw?.status === 'pending' && redraw.invited)
        await user('redrawReply', { year: 2027, redrawId: redraw.id, reply: 'yes' })
    }
  }
  await consent()
  const view = await guest('view')
  assert.equal(view.drawUpdated, view.redraw.changed)
  for (const field of ['people', 'directory', 'inbox', 'choices', 'history', 'picks', 'release'])
    assert.equal(view[field], undefined)
  await rowanUser('reveal', {}, 400)
  const changed = await admin('view')
  assert.equal(changed.release.valid, true)
  assert.equal(changed.release.count, 3)
  assert.equal(changed.family.find((p) => p.id === rowan).submittedBy, 'Fern')
  assert.ok(changed.events.some((e) => /Fern.*I’m out.*for Rowan/.test(e.action)))
  // The super admin has the same choice, for others and personally.
  await admin('withdraw', { year: 2027, out: a }, 400)
  await admin('withdraw', { year: 2027 })
  await consent()
  assert.equal((await guest('reveal')).name, 'Ice')
})
