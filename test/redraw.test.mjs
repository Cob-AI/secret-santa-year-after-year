import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, personal, act, advanceSeason } from '../lib/exchange.mjs'
import { checkDeadline, nextWake, manageAttendance } from '../lib/attendance.mjs'
import { rosterVersion } from '../lib/directory.mjs'
import { intact } from '../lib/redraw.mjs'

const hours = 3600000
const begin = Date.parse('2027-11-01T15:00:00Z')
const changeover = Date.parse('2027-12-26T05:00:00Z')
const original = { ash: 'birch', birch: 'cedar', cedar: 'dove', dove: 'elm', elm: 'ash' }

// Record who this giver drew in 2026, then in 2025. They can't draw them again.
const drew = (s, giver, names) =>
  names.forEach((name, i) => ((s.history[2026 - i] ??= {})[giver] = name))

// Ash drew Birch, and drew Cedar the year before. When Birch leaves, Ash can
// only be matched by trading with Dove, or with Cedar and Elm together.
function season({ ash = ['cedar'], fern = [] } = {}) {
  const s = fresh()
  for (const name of ['Ash', 'Birch', 'Cedar', 'Dove', 'Elm', 'Fern'])
    s.people[name.toLowerCase()] = {
      name,
      preferred: '',
      partner: null,
      generation: '',
      active: name !== 'Fern',
      retired: false,
    }
  drew(s, 'ash', ash)
  drew(s, 'fern', fern)
  for (const person of Object.keys(s.people))
    s.accounts[person] = {
      id: person,
      person,
      email: person + '@example.org',
      proof: 'fictional',
      admin: person === 'ash',
      manager: person === 'cedar',
    }
  s.history[2027] = { ...original }
  s.phase = 'released'
  let now = begin
  const run = (person, op, params = {}) =>
    act(s, s.accounts[person], op, { year: 2027, redrawId: s.redraw?.id, ...params }, 2027, now)
  const at = (time) => {
    now = time
    return checkDeadline(s, { year: 2027, now })
  }
  return {
    s,
    run,
    at,
    view: (person) => personal(s, s.accounts[person], 2027, now),
    calendar: () => ({ year: 2027, now, changesInMs: changeover - now }),
    after: (h) => at(begin + h * hours),
    alerts: () => s.alerts.map((a) => a.type),
    setAdmin: (person, enabled) =>
      manageAttendance(s, s.accounts.ash, 'setAdmin', {
        person,
        enabled,
        version: rosterVersion(s),
      }),
  }
}
function held(options) {
  const draw = season(options)
  draw.run('birch', 'withdraw')
  assert.equal(draw.s.redraw.status, 'pending')
  return draw
}

test('a withdrawal that only affects one giver is resolved at once without asking anyone', () => {
  const { s, view, run, alerts } = season({ ash: [] })
  run('birch', 'withdraw')
  assert.deepEqual(s.history[2027], { ash: 'cedar', cedar: 'dove', dove: 'elm', elm: 'ash' })
  assert.deepEqual(alerts(), ['redrawn'])
  const ash = view('ash')
  assert.equal(ash.phase, 'released')
  assert.equal(ash.repairBlocked, false)
  assert.equal(ash.drawUpdated, true)
  assert.equal(ash.redraw.kind, 'selective')
  assert.equal(ash.redraw.admin.invited, 0)
  assert.equal(ash.release.valid, true)
  for (const person of ['birch', 'cedar', 'dove', 'elm', 'fern']) {
    assert.equal(view(person).drawUpdated, false)
    assert.equal(view(person).redraw.changed, false)
  }
  assert.deepEqual(run('ash', 'reveal'), { name: 'Cedar', id: 'cedar', actualId: 'cedar' })
})

test('a held draw shows each person only their own part and never the earlier picks', () => {
  const { s, view, run, calendar, alerts } = held()
  assert.equal(s.history[2027], undefined)
  assert.deepEqual(alerts(), ['redraw'])
  assert.equal(nextWake(s, calendar()), begin + 48 * hours)
  const { id } = s.redraw
  const member = {
    id,
    status: 'pending',
    deadline: begin + 48 * hours,
    remainingMs: 48 * hours,
    overdue: false,
    mandatory: false,
    displaced: false,
    invited: true,
    reply: null,
    changed: false,
    kind: null,
    remoteOffer: false,
    remoteDeclined: false,
  }
  assert.deepEqual(view('dove').redraw, member)
  assert.deepEqual(view('birch').redraw, { ...member, invited: false })
  const { admin, ...own } = view('ash').redraw
  assert.deepEqual(own, { ...member, mandatory: true, displaced: true, invited: false })
  assert.deepEqual(admin, {
    invited: 3,
    yes: 0,
    no: 0,
    pending: 3,
    valid: false,
    possible: true,
    canFull: true,
    votes: 0,
    myNo: false,
    required: 2,
    admins: 2,
    myVote: false,
    remote: 'off',
    canRemote: true,
  })
  for (const person of Object.keys(s.people)) {
    const seen = view(person)
    assert.equal(seen.phase, 'locked')
    assert.equal(seen.repairBlocked, true)
    assert.doesNotMatch(
      JSON.stringify(seen),
      /"(prior|replies|voters|declined|exceptions|excused)"/,
    )
    assert.throws(() => run(person, 'reveal'), /isn’t ready/)
  }
  for (const op of ['generate', 'reopen']) assert.throws(() => run('ash', op), /on hold/)
})

test('one yes releases the best result, changing only that person and the required giver', () => {
  const { s, view, run, alerts } = held()
  const { id } = s.redraw
  for (const person of ['ash', 'birch', 'fern'])
    assert.throws(() => run(person, 'redrawReply', { reply: 'yes' }), { status: 403 })
  assert.throws(() => run('dove', 'redrawReply', { reply: null }), { status: 400 })
  assert.throws(() => run('dove', 'redrawReply', { reply: 'yes', year: 2026 }), { status: 400 })
  assert.throws(() => run('dove', 'redrawReply', { reply: 'yes', redrawId: 'old' }), {
    status: 409,
  })
  run('dove', 'redrawReply', { reply: 'yes' })
  assert.deepEqual(s.history[2027], { ash: 'elm', cedar: 'dove', dove: 'cedar', elm: 'ash' })
  assert.deepEqual(alerts(), ['redrawn', 'redraw'])
  for (const [person, changed] of [
    ['ash', true],
    ['cedar', false],
    ['dove', true],
    ['elm', false],
  ])
    assert.equal(view(person).redraw.changed, changed)
  assert.equal(view('ash').release.valid, true)
  assert.throws(() => run('dove', 'redrawReply', { reply: 'no', redrawId: id }), { status: 409 })
})

test('a longer trade waits for someone who could improve it, until they decline', () => {
  const { s, view, run } = held()
  run('cedar', 'redrawReply', { reply: 'no' })
  run('cedar', 'redrawReply', { reply: 'yes' })
  run('elm', 'redrawReply', { reply: 'yes' })
  const { admin } = view('cedar').redraw
  assert.deepEqual([admin.yes, admin.no, admin.pending], [2, 0, 1])
  assert.equal(admin.valid, true)
  assert.equal(s.redraw.status, 'pending')
  run('dove', 'redrawReply', { reply: 'no' })
  assert.deepEqual(s.history[2027], { ash: 'dove', cedar: 'ash', dove: 'elm', elm: 'cedar' })
  assert.equal(view('dove').redraw.changed, false)
})

test('the best permitted result is released at exactly 48 hours, without counting silence as yes', () => {
  const { s, run, after, alerts } = held()
  run('cedar', 'redrawReply', { reply: 'yes' })
  run('elm', 'redrawReply', { reply: 'yes' })
  assert.equal(after(48 - 1 / hours), false)
  assert.equal(s.redraw.status, 'pending')
  assert.equal(after(48), true)
  assert.equal(s.history[2027].dove, 'elm')
  assert.deepEqual(alerts(), ['redrawn', 'redraw'])
})

test('an unresolved deadline alerts once, names nonrespondents only to the super admin and stays open', () => {
  const { s, view, run, after, alerts, calendar } = held()
  run('elm', 'redrawReply', { reply: 'no' })
  assert.equal(view('ash').redraw.admin.waitingNames, undefined)
  assert.equal(after(48), true)
  assert.equal(after(49), false)
  assert.deepEqual(alerts(), ['redrawFollowup', 'redraw'])
  assert.equal(nextWake(s, calendar()), undefined)
  assert.deepEqual(view('ash').redraw.admin.waitingNames, ['Cedar', 'Dove'])
  assert.equal(view('cedar').redraw.admin.waitingNames, undefined)
  assert.equal(view('dove').redraw.admin, undefined)
  assert.equal(view('dove').redraw.overdue, true)
  assert.equal(view('dove').redraw.remainingMs, 0)
  run('dove', 'redrawReply', { reply: 'yes' })
  assert.equal(s.phase, 'released')
  assert.equal(view('ash').redraw.admin.waitingNames, undefined)
})

test('a full redraw needs every current admin, and changing the admins clears the votes', () => {
  const { s, view, run, setAdmin, alerts } = held()
  assert.throws(() => run('dove', 'fullVote', { approve: true }), { status: 403 })
  run('ash', 'fullVote', { approve: true })
  assert.equal(view('ash').redraw.admin.myVote, true)
  assert.equal(view('cedar').redraw.admin.votes, 1)
  assert.equal(alerts()[0], 'fullVote')
  // Removing and restoring the same admin must not revive an earlier vote.
  setAdmin('cedar', false)
  setAdmin('cedar', true)
  assert.equal(view('ash').redraw.admin.votes, 0)
  run('cedar', 'fullVote', { approve: true })
  run('cedar', 'fullVote', { approve: false })
  run('ash', 'fullVote', { approve: true })
  assert.equal(s.redraw.status, 'pending')
  run('cedar', 'fullVote', { approve: true })
  assert.equal(s.redraw.kind, 'full')
  for (const person of ['ash', 'cedar', 'dove', 'elm']) {
    assert.notEqual(s.history[2027][person], original[person])
    assert.equal(view(person).drawUpdated, true)
  }
  assert.equal(intact(s), true)
})

test('a full redraw cannot be approved when somebody would keep the same name', () => {
  const { s, view, run } = held()
  drew(s, 'elm', ['cedar', 'dove'])
  assert.equal(view('ash').redraw.admin.canFull, false)
  assert.throws(() => run('ash', 'fullVote', { approve: true }), /different name/)
  assert.deepEqual(s.redraw.votes, [])
})

test('only an admin can open remote sign-up, and the person who withdrew can restore every original pick', () => {
  const { s, view, run } = held()
  for (const person of ['birch', 'fern']) {
    assert.throws(() => run(person, 'volunteer'))
    assert.throws(() => run(person, 'openRemote'), { status: 403 })
    assert.throws(() => run(person, 'remoteReply', { reply: 'yes' }), { status: 403 })
  }
  run('cedar', 'openRemote')
  assert.equal(view('birch').redraw.remoteOffer, true)
  assert.equal(view('fern').redraw.remoteOffer, false)
  assert.throws(() => run('fern', 'remoteReply', { reply: 'yes' }), { status: 403 })
  run('birch', 'remoteReply', { reply: 'yes' })
  assert.deepEqual(s.history[2027], original)
  assert.equal(s.redraw.kind, 'remote')
  assert.equal(view('birch').response, 'in')
  for (const person of Object.keys(s.people)) assert.equal(view(person).drawUpdated, false)
  assert.equal(view('ash').release.valid, true)
})

test('a declined invitation opens to others, and only someone who completes the draw can join', () => {
  const { s, view, run } = held({ fern: ['cedar'] })
  run('ash', 'openRemote')
  run('birch', 'remoteReply', { reply: 'no' })
  assert.equal(view('birch').redraw.remoteOffer, false)
  assert.equal(view('birch').redraw.remoteDeclined, true)
  assert.equal(view('ash').redraw.admin.remote, 'others')
  assert.throws(() => run('birch', 'remoteReply', { reply: 'yes' }), { status: 403 })
  assert.equal(view('birch').response, 'out')
  // Fern drew Cedar last year, so joining wouldn't help yet.
  assert.equal(view('fern').redraw.remoteOffer, false)
  assert.throws(() => run('fern', 'remoteReply', { reply: 'yes' }), /nothing changed/)
  assert.equal(view('fern').response, 'out')
  assert.equal(s.redraw.status, 'pending')
  delete s.history[2026].fern
  assert.equal(view('fern').redraw.remoteOffer, true)
  run('fern', 'remoteReply', { reply: 'yes' })
  assert.deepEqual(s.history[2027], {
    ash: 'fern',
    cedar: 'dove',
    dove: 'elm',
    elm: 'ash',
    fern: 'cedar',
  })
  assert.equal(view('fern').drawUpdated, true)
})

test('an admin can open sign-up to others before the first person answers', () => {
  const { view, run } = held()
  assert.throws(() => run('ash', 'expandRemote'), { status: 400 })
  run('ash', 'openRemote')
  assert.equal(view('ash').redraw.admin.canRemote, true)
  run('cedar', 'expandRemote')
  assert.equal(view('ash').redraw.admin.canRemote, false)
  for (const person of ['birch', 'fern']) assert.equal(view(person).redraw.remoteOffer, true)
})

test('remote sign-up is offered only when someone who opted out can complete the draw', () => {
  const { s, view, run } = held()
  s.people.birch.retired = true
  // Fern hasn't replied this season, which isn't the same as opting out.
  s.people.fern.active = null
  assert.equal(view('ash').redraw.admin.canRemote, false)
  assert.throws(() => run('ash', 'openRemote'), { status: 400 })
  s.people.fern.active = false
  assert.equal(view('ash').redraw.admin.canRemote, true)
  // Nobody who left can come back, so there is no first refusal to wait for.
  run('ash', 'openRemote')
  assert.equal(view('ash').redraw.admin.remote, 'others')
  assert.equal(view('fern').redraw.remoteOffer, true)
  assert.equal(view('birch').redraw.remoteOffer, false)
  s.people.fern.active = null
  assert.equal(view('fern').redraw.remoteOffer, false)
  assert.throws(() => run('fern', 'remoteReply', { reply: 'yes' }), { status: 403 })
})

test('another withdrawal starts the questions again from the original picks', () => {
  const { s, view, run, after } = season({ ash: ['cedar', 'fern'] })
  const prior = { ...original, elm: 'fern', fern: 'ash' }
  s.people.fern.active = true
  s.history[2027] = { ...prior }
  run('birch', 'withdraw')
  const { id } = s.redraw
  run('ash', 'fullVote', { approve: true })
  run('elm', 'redrawReply', { reply: 'no' })
  run('ash', 'openRemote')
  assert.equal(view('birch').redraw.remoteOffer, true)
  after(10)
  run('dove', 'withdraw')
  assert.notEqual(s.redraw.id, id)
  assert.equal(s.redraw.deadline, begin + 58 * hours)
  assert.deepEqual(s.redraw.prior, prior)
  assert.equal(view('cedar').redraw.displaced, true)
  assert.equal(view('elm').redraw.mandatory, false)
  assert.equal(view('elm').redraw.reply, null)
  assert.equal(view('ash').redraw.admin.votes, 0)
  assert.equal(view('birch').redraw.remoteOffer, false)
  for (const [person, op, params] of [
    ['elm', 'redrawReply', { reply: 'yes' }],
    ['birch', 'remoteReply', { reply: 'yes' }],
    ['ash', 'fullVote', { approve: true }],
  ])
    assert.throws(() => run(person, op, { ...params, redrawId: id }), { status: 409 })
  run('elm', 'redrawReply', { reply: 'yes' })
  assert.deepEqual(s.history[2027], { ash: 'elm', cedar: 'fern', elm: 'cedar', fern: 'ash' })
})

test('someone with no way to keep their pick is required to change without being asked', () => {
  const { s, view, run } = held()
  run('elm', 'withdraw')
  assert.deepEqual(s.history[2027], { ash: 'dove', cedar: 'ash', dove: 'cedar' })
  const seen = (person) => {
    const { mandatory, displaced, invited, changed } = view(person).redraw
    return { mandatory, displaced, invited, changed }
  }
  const required = { mandatory: true, displaced: true, invited: false, changed: true }
  assert.deepEqual(seen('dove'), required)
  assert.deepEqual(seen('cedar'), { ...required, displaced: false })
  assert.equal(intact(s), true)
})

// Two older couples draw each other, beside Ash, Birch and Cedar. Once Birch
// leaves, Ash and Cedar can only be matched if somebody in a couple changes.
const paired = {
  ash: 'birch',
  birch: 'cedar',
  cedar: 'ash',
  dove: 'elm',
  elm: 'dove',
  fern: 'gale',
  gale: 'fern',
}
function couples() {
  const draw = season(),
    { s } = draw
  s.people.gale = { ...s.people.fern, name: 'Gale' }
  s.accounts.gale = { ...s.accounts.fern, id: 'gale', person: 'gale', email: 'gale@example.org' }
  for (const person of ['dove', 'elm', 'fern', 'gale'])
    Object.assign(s.people[person], {
      partner: paired[person],
      generation: 'older',
      active: true,
    })
  s.history[2027] = { ...paired }
  return draw
}

test('one consenting spouse completes the draw and the other couple stays together', () => {
  const { s, view, run } = couples()
  run('birch', 'withdraw')
  for (const person of ['dove', 'elm', 'fern', 'gale']) {
    const own = view(person).redraw
    assert.deepEqual([own.invited, own.mandatory, own.displaced], [true, false, false])
    assert.doesNotMatch(JSON.stringify(view(person)), /"(exceptions|excused)"/)
  }
  run('dove', 'redrawReply', { reply: 'no' })
  run('elm', 'redrawReply', { reply: 'yes' })
  const picks = { ash: 'dove', cedar: 'ash', dove: 'elm', elm: 'cedar', fern: 'gale', gale: 'fern' }
  assert.deepEqual(s.history[2027], picks)
  assert.equal(view('elm').redraw.invited, false)
  assert.equal(view('elm').redraw.reply, null)
  const { admin } = view('ash').redraw
  assert.deepEqual([admin.invited, admin.yes, admin.no], [5, 1, 1])
  assert.equal(view('ash').release.valid, true)
  assert.equal(s.people.elm.partner, 'dove')
  assert.equal(s.people.elm.generation, 'older')
  const copy = JSON.parse(JSON.stringify(s))
  assert.equal(intact(copy), true)
  copy.redraw.excused = []
  assert.equal(intact(copy), false)

  // The separated couple is the starting point for another redraw.
  run('fern', 'withdraw')
  assert.equal(view('gale').redraw.displaced, true)
  assert.equal(view('elm').redraw.mandatory, false)
  run('elm', 'redrawReply', { reply: 'yes' })
  assert.deepEqual(s.history[2027], {
    ash: 'dove',
    cedar: 'ash',
    dove: 'elm',
    elm: 'gale',
    gale: 'cedar',
  })
  assert.equal(intact(s), true)
})

test('refusals and silence leave the draw on hold without requiring anyone else', () => {
  const { s, view, run, after, alerts } = couples()
  run('birch', 'withdraw')
  for (const person of ['dove', 'elm', 'fern']) run(person, 'redrawReply', { reply: 'no' })
  assert.equal(view('ash').redraw.admin.possible, true)
  assert.equal(after(48), true)
  assert.equal(s.phase, 'locked')
  assert.deepEqual(alerts(), ['redrawFollowup', 'redraw'])
  assert.equal(view('gale').redraw.mandatory, false)
  run('gale', 'redrawReply', { reply: 'no' })
  assert.equal(view('ash').redraw.admin.possible, false)
  assert.equal(view('cedar').redraw.mandatory, false)
})

test('a full redraw separates the couples so that everyone changes', () => {
  const { s, view, run } = couples()
  run('birch', 'withdraw')
  run('ash', 'fullVote', { approve: true })
  run('cedar', 'fullVote', { approve: true })
  assert.equal(s.redraw.kind, 'full')
  for (const [person, pick] of Object.entries(s.history[2027]))
    assert.notEqual(pick, paired[person])
  assert.equal(view('ash').release.valid, true)
  assert.equal(intact(s), true)
})

test('a withdrawn spouse can return to the same couple', () => {
  const { s, view, run } = couples()
  run('elm', 'withdraw')
  assert.equal(view('dove').redraw.displaced, true)
  for (const person of ['fern', 'gale']) {
    const own = view(person).redraw
    assert.deepEqual([own.invited, own.mandatory], [false, false])
    assert.throws(() => run(person, 'redrawReply', { reply: 'yes' }), { status: 403 })
  }
  run('ash', 'openRemote')
  run('elm', 'remoteReply', { reply: 'yes' })
  assert.deepEqual(s.history[2027], paired)
  assert.equal(intact(s), true)
})

test('a joining spouse never moves a partner who has not agreed to change', () => {
  const { s, run } = season()
  Object.assign(s.people.elm, { partner: 'fern', generation: 'older' })
  Object.assign(s.people.fern, { partner: 'elm', generation: 'older' })
  run('birch', 'withdraw')
  run('ash', 'openRemote')
  run('ash', 'expandRemote')
  run('fern', 'remoteReply', { reply: 'yes' })
  assert.deepEqual(s.history[2027], {
    ash: 'fern',
    cedar: 'dove',
    dove: 'elm',
    elm: 'ash',
    fern: 'cedar',
  })
  assert.equal(intact(s), true)
})

test('a held draw survives a saved copy, an altered one is refused and Christmas clears it', () => {
  const { s, run } = held()
  run('elm', 'redrawReply', { reply: 'no' })
  const copy = JSON.parse(JSON.stringify(s))
  assert.deepEqual(copy.redraw, s.redraw)
  assert.equal(intact(copy), true)
  copy.history[2027] = { ...original }
  assert.equal(intact(copy), false)
  run('dove', 'redrawReply', { reply: 'yes' })
  assert.equal(intact(s), true)
  // Cedar never agreed to change.
  const altered = structuredClone(s)
  altered.history[2027] = { ash: 'dove', cedar: 'elm', dove: 'cedar', elm: 'ash' }
  assert.equal(intact(altered), false)
  advanceSeason(s, 2028)
  assert.equal(s.redraw, undefined)
  assert.equal(s.drawUpdated, undefined)
})

test('a late redraw is settled a minute before the season changes', () => {
  const early = season()
  early.at(changeover - 49 * hours)
  early.run('birch', 'withdraw')
  assert.equal(early.s.redraw.deadline, changeover - hours)

  const { s, run, at, calendar, alerts } = season()
  at(changeover - 12 * hours)
  run('birch', 'withdraw')
  assert.equal(s.redraw.deadline, changeover - 60000)
  assert.equal(nextWake(s, calendar()), changeover - 60000)
  run('cedar', 'redrawReply', { reply: 'yes' })
  run('elm', 'redrawReply', { reply: 'yes' })
  assert.equal(at(changeover - 60001), false)
  assert.equal(at(changeover - 60000), true)
  assert.deepEqual(alerts(), ['redrawn', 'redraw'])
  const picks = { ash: 'dove', cedar: 'ash', dove: 'elm', elm: 'cedar' }
  assert.deepEqual(s.history[2027], picks)
  advanceSeason(s, 2028)
  assert.deepEqual(s.archives[2027].picks, picks)
  assert.deepEqual(s.history[2027], picks)
})

test('a redraw still unresolved at Christmas keeps only the released picks that stood', () => {
  const { s, run, at, alerts } = season()
  // Fern isn't in the draw, but Dove can still give to them. Birch then leaves.
  run('dove', 'reviewHistory', { changes: [{ season: 2027, previous: 'elm', to: 'fern' }] })
  run('elm', 'reviewHistory', { changes: [{ season: 2027, previous: 'ash', to: 'birch' }] })
  at(changeover - 12 * hours)
  run('birch', 'withdraw')
  run('ash', 'fullVote', { approve: true })
  assert.equal(at(changeover - 60000), true)
  assert.equal(at(changeover - 1), false)
  assert.equal(s.redraw.status, 'pending')
  assert.deepEqual(alerts(), ['fullVote', 'redraw'])
  // A shortened matching window must never shorten the privacy window.
  const owner = personal(s, s.accounts.ash, 2027, changeover - 1)
  assert.equal(owner.redraw.overdue, false)
  assert.equal(owner.redraw.admin.waitingNames, undefined)

  advanceSeason(s, 2028)
  const kept = { cedar: 'dove', dove: 'elm', elm: 'ash' }
  assert.equal(s.phase, 'open')
  assert.equal(s.redraw, undefined)
  assert.equal(s.actualGifts, undefined)
  assert.equal(s.archives[2027].picks, undefined)
  assert.deepEqual(s.archives[2027].kept, kept)
  assert.deepEqual(s.history[2027], { ...kept, dove: 'fern' })
  const past = (person) => personal(s, s.accounts[person]).past[2027]
  assert.deepEqual(past('dove'), { id: 'fern', name: 'Fern', assignedId: 'elm' })
  for (const person of ['ash', 'birch']) assert.equal(past(person), undefined)
  run('cedar', 'reviewHistory', { changes: [{ season: 2027, previous: 'dove', to: 'elm' }] })
  assert.equal(past('cedar').id, 'elm')
  assert.deepEqual(s.archives[2027].kept, kept)
  assert.throws(
    () => run('ash', 'reviewHistory', { changes: [{ season: 2027, previous: '', to: 'elm' }] }),
    { status: 400 },
  )
})

test('a correction ends when a redraw changes its pick and stays with an unchanged one', () => {
  const { s, run } = season({ ash: [] })
  run('ash', 'reviewHistory', { changes: [{ season: 2027, previous: 'birch', to: 'elm' }] })
  run('dove', 'reviewHistory', { changes: [{ season: 2027, previous: 'elm', to: 'fern' }] })
  run('birch', 'withdraw')
  assert.equal(run('ash', 'reveal').actualId, 'cedar')
  assert.equal(run('dove', 'reveal').actualId, 'fern')
  assert.deepEqual(s.actualGifts, { dove: { assignedId: 'elm', to: 'fern' } })
})

test('handing over the super admin role clears the votes even when the same people are admins', () => {
  const { s, run } = held()
  run('ash', 'fullVote', { approve: true })
  Object.assign(s.accounts.ash, { admin: false, manager: true })
  Object.assign(s.accounts.cedar, { admin: true, manager: false })
  run('cedar', 'fullVote', { approve: true })
  assert.equal(s.redraw.status, 'pending')
  assert.deepEqual(s.redraw.votes, ['cedar'])
})

function olderHold(prior) {
  const draw = season(),
    { s } = draw
  delete s.history[2027]
  s.people.birch.active = false
  Object.assign(s, { phase: 'locked', repairBlocked: true, repairPrior: prior })
  return draw
}
test('a hold saved with its earlier picks becomes a redraw at the next check', () => {
  const { s, view, run, after } = olderHold({ ...original })
  assert.equal(after(0), true)
  assert.equal(s.redraw.status, 'pending')
  assert.equal(s.redraw.deadline, begin + 48 * hours)
  assert.deepEqual(s.redraw.prior, original)
  for (const key of ['repairBlocked', 'repairPrior']) assert.equal(Object.hasOwn(s, key), false)
  assert.equal(view('dove').redraw.invited, true)
  run('dove', 'redrawReply', { reply: 'yes' })
  assert.equal(view('ash').release.valid, true)

  // Christmas can come before that check does.
  const late = olderHold({ ...original }).s
  advanceSeason(late, 2028)
  assert.deepEqual(late.history[2027], { cedar: 'dove', dove: 'elm', elm: 'ash' })
})

test('a hold with incomplete earlier picks is never drawn or released', () => {
  for (const prior of [undefined, {}, { ash: 'birch' }]) {
    const { s, after } = olderHold(prior)
    assert.equal(after(0), false)
    assert.equal(s.phase, 'locked')
    assert.equal(s.redraw, undefined)
    advanceSeason(s, 2028)
    assert.equal(s.history[2027], undefined)
  }
})

test('a hold saved before redraws had a record stays closed', () => {
  const { s, view, run } = season()
  delete s.history[2027]
  s.phase = 'locked'
  s.repairBlocked = true
  assert.equal(view('ash').repairBlocked, false)
  assert.equal(view('ash').redraw, null)
  for (const op of ['generate', 'reopen', 'withdraw', 'reveal'])
    assert.throws(() => run('ash', op), { status: 400 })
  assert.throws(() => run('dove', 'redrawReply', { reply: 'yes' }), { status: 409 })
})

test('an explicit objection ends a full redraw vote and keeps selective repair open', () => {
  const {s,view,run}=held()
  run('ash','fullVote',{approve:true})
  run('cedar','fullVote',{approve:false})
  assert.equal(view('ash').redraw.admin.votes,0)
  assert.equal(s.redraw.status,'pending')
  run('cedar','fullVote',{approve:true})
  assert.equal(s.redraw.status,'pending')
})
