import { site } from './config.mjs'
import {
  personalHistory,
  savePast,
  editHistory,
  applyEdits,
  actualPick,
  keptPicks,
} from './history.mjs'
import { inspect, simulate, checkWithdrawals } from './checks.mjs'
import {
  redrawOps,
  redrawing,
  heldPicks,
  startRedraw,
  redrawAction,
  redrawView,
  verifyRelease,
} from './redraw.mjs'
import { randomUUID } from 'node:crypto'
import { solve, verify, specialRule } from './draw.mjs'
import {
  displayName,
  responseOf,
  recordReply,
  updateProfile,
  setPartner,
  checkNames,
  addPerson,
  requireThat,
  check,
  field,
  record,
  Problem,
} from './common.mjs'
export function fresh() {
  return {
    year: site.firstYear,
    people: {},
    events: [],
    accounts: {},
    sessions: {},
    phase: 'open',
    choices: {},
    history: {},
    imported: {},
    archives: {},
  }
}

function peopleList(s, list, id) {
  check(
    Array.isArray(list) &&
      list.every((p) => typeof p === 'string' && p !== id && Object.hasOwn(s.people, p)),
    'Choose other participants from this roster.',
  )
  return [...new Set(list)]
}
const choiceTerms = ({ want, avoid, ranked }) => JSON.stringify([want, avoid, !!ranked])
// Nobody needs approval to withdraw. Admins can also record it for others.
function withdraw(s, actor, out, now) {
  requireThat(out === undefined || actor.admin || actor.manager)
  check(s.phase === 'released' || redrawing(s), 'Withdrawals open after the draw.')
  check(
    out === undefined ||
      (typeof out === 'string' && out !== actor.person && Object.hasOwn(s.people, out)),
    'Choose someone else who is taking part in this draw.',
  )
  const id = out ?? actor.person
  check(s.people[id].active === true, 'This person isn’t taking part in this draw.')
  recordReply(s, actor, id, false)
  startRedraw(s, now)
}
export function personal(s, actor, year = s.year, now = Date.now(), healthCheck = inspect) {
  const id = actor.person
  const result = {
    brand: site.signedBrand,
    specialRule: specialRule(s.year),
    phase: s.phase,
    repairBlocked: redrawing(s),
    drawUpdated:
      s.phase === 'released' &&
      s.people[id].active === true &&
      [].concat(s.drawUpdated ?? []).includes(id),
    redraw: redrawView(s, actor, now),
    active: s.people[id].active === true,
    response: responseOf(s.people[id]),
    retired: !!s.people[id].retired,
  }
  result.names = Object.fromEntries(
    Object.entries(s.people).map(([p, x]) => [p, { name: displayName(x) }]),
  )
  result.mine = s.choices[id] || { want: [], avoid: [] }
  result.receipts = (s.inbox || [])
    .filter((item) => item.author === id && item.year === year)
    .map((item) => item.receipt)
  result.past = personalHistory(s, id)
  if (actor.admin) {
    result.inbox = (s.inbox || []).map(({ author, receipt, ...item }) => item)
    result.people = s.people
    result.attendance = { in: 0, out: 0, pending: 0 }
    for (const p of Object.values(s.people)) if (!p.retired) result.attendance[responseOf(p)]++
    result.health = healthCheck(s)
    if (s.phase === 'draft')
      result.draft = {
        report: verify(s, s.draft.picks),
        version: s.draft.version,
        withdrawals: checkWithdrawals(s, s.draft.picks),
      }
    if (s.phase === 'released') result.release = verifyRelease(s)
  }
  return result
}
export function act(s, actor, op, b, year = s.year, now = Date.now()) {
  const id = actor.person
  if (b.year !== undefined)
    check(b.year === year, 'Christmas has changed. Refresh before continuing.')
  if (op === 'reveal') {
    check(
      s.phase === 'released' && s.people[id].active && s.history[s.year]?.[id],
      'Your draw isn’t ready yet.',
    )
    const pick = s.history[s.year][id]
    return { name: displayName(s.people[pick]), id: pick, actualId: actualPick(s, id) ?? pick }
  }
  if (op === 'participate') {
    check(
      s.phase === 'open' && (typeof b.active === 'boolean' || b.active === null),
      'Participation is locked. Ask an admin for help.',
    )
    requireThat(!s.people[id].retired, 'Ask the super admin to restore this profile.')
    recordReply(s, actor, id, b.active)
    return { ok: true }
  }
  if (op === 'withdraw' || redrawOps.includes(op)) {
    check(b.year === year, 'Christmas has changed. Refresh before continuing.')
    if (op === 'withdraw') withdraw(s, actor, b.out, now)
    else redrawAction(s, actor, op, b, now)
    return { ok: true }
  }
  // Older pages could join a held draw directly. An admin must now open sign-up.
  check(op !== 'volunteer', 'Refresh to see whether this draw is looking for more people.')
  if (op === 'choose') {
    check(s.phase === 'open', 'The draw has closed. You can’t change your preferences now.')
    check(s.people[id].active === true, 'Choose “I’m in” before saving preferences.')
    const want = peopleList(s, b.want, id),
      avoid = peopleList(s, b.avoid, id)
    check(!want.some((x) => avoid.includes(x)), 'Choose a name for only one list.')
    check(
      b.ranked === undefined || typeof b.ranked === 'boolean',
      'Choose whether to rank your preferred names.',
    )
    check(!b.ranked || b.want.length === want.length, 'Choose each preferred name only once.')
    const next = b.ranked && want.length > 1 ? { want, avoid, ranked: true } : { want, avoid }
    // Older pages send no baseline. Repeating a save that already landed is harmless.
    if (b.baseline !== undefined) {
      check(
        Array.isArray(b.baseline?.want) && Array.isArray(b.baseline.avoid),
        'Reload before saving your preferences.',
      )
      const saved = choiceTerms(s.choices[id] || { want: [], avoid: [] })
      requireThat(
        [b.baseline, next].some((choices) => choiceTerms(choices) === saved),
        'Your preferences changed on another device. Reload to see the saved names before editing again.',
        409,
      )
    }
    s.choices[id] = next
    return { ok: true }
  }
  if (op === 'reviewHistory') {
    editHistory(s, id, b.changes)
    return { ok: true }
  }
  if (op === 'past') {
    check(s.phase === 'open', 'History is locked while the draw is closed.')
    savePast(s, b.season, id, b.to, true)
    return { ok: true }
  }
  if (op === 'feedback') {
    const kind = field(b.kind)
    check(['Rule idea', 'Problem', 'Suggestion'].includes(kind), 'Select a feedback category.')
    s.inbox ??= []
    const receipt = b.receipt ?? randomUUID()
    check(
      typeof receipt === 'string' && /^[a-f0-9-]{36}$/.test(receipt),
      'Check the submission reference.',
    )
    if (s.inbox.some((item) => item.author === id && item.receipt === receipt)) return { ok: true }
    s.inbox.unshift({
      id: randomUUID(),
      author: id,
      receipt,
      year,
      from: s.people[id].name,
      kind,
      message: field(b.message, 1500),
      status: 'New',
    })
    record(s, 'Feedback submitted')
    return { ok: true }
  }
  requireThat(actor.admin)
  if (op === 'examples') {
    check(
      s.year === site.firstYear && s.phase === 'open' && Object.keys(s.people).length === 1,
      'Examples are available only on an empty first roster.',
    )
    const names = [
      'Flurry',
      'Twinkle',
      'Peppermint',
      'Toffee',
      'Nougat',
      'Chestnut',
      'Mittens',
      'Acorn',
      'Thistle',
      'Pudding',
      'Tinsel',
      'Frost',
      'Berry',
      'Cocoa',
      'Starling',
      'Jingle',
      'Cookie',
      'Biscuit',
      'Cinnamon',
      'Nutmeg',
    ]
    const ids = [
      id,
      ...names.map((name) =>
        addPerson(s, s.people[id].name.toLowerCase() === name.toLowerCase() ? name + ' II' : name),
      ),
    ]
    ids.forEach((person, i) => {
      updateProfile(s.people[person], {
        generation: i < 6 ? 'older' : 'second',

        retired: false,
      })
      // Rehearsal fixtures deliberately simulate a group with 19 replies.
      s.people[person].active = i < 19 ? true : null
      if ((i < 18 && i % 2 === 0) || i === 19) setPartner(s, person, ids[i + 1])
    })
    checkNames(s)
    record(s, 'Fictional rehearsal roster added')
    return { ok: true }
  }
  if (op === 'triage') {
    const item = s.inbox?.find((x) => x.id === b.id)
    check(
      item && ['New', 'Under consideration', 'Accepted', 'Declined', 'Resolved'].includes(b.status),
      'Choose an inbox entry and a valid status.',
    )
    item.status = b.status
    record(s, 'Feedback status changed')
    return { ok: true }
  }
  if (op === 'simulate') return simulate(s, b)
  // A held draw can't be redrawn or reopened by hand, including one saved
  // before redraws had their own record.
  if (['generate', 'reopen'].includes(op))
    check(
      !redrawing(s) && !s.repairBlocked,
      'This draw is on hold. It continues once everyone can be matched.',
    )
  if (op === 'generate') {
    check(s.phase === 'locked', 'Close submissions before generating a draw.')
    const { picks } = solve(s)
    check(
      picks && verify(s, picks).valid,
      'We couldn’t match everyone. Check the suggestions under Admin.',
    )
    s.draft = { picks, version: randomUUID() }
    s.phase = 'draft'
    record(s, 'Draw generated and checked')
    return { ok: true }
  }
  if (op === 'release') {
    check(
      s.phase === 'draft' && b.version === s.draft.version && verify(s, s.draft.picks).valid,
      'Something changed. Refresh and check the draw again.',
    )
    s.history[s.year] = s.draft.picks
    s.phase = 'released'
    s.draft = null
    record(s, 'Picks released')
    return { ok: true }
  }
  if (op === 'correct') {
    check(
      s.phase === 'open' &&
        b.confirmed === true &&
        Number.isInteger(b.season) &&
        b.season >= 1900 &&
        b.season < site.firstYear,
      'Confirm the year and giver for the correction.',
    )
    check(typeof b.from === 'string' && Object.hasOwn(s.people, b.from), 'Choose a giver.')
    delete s.history[b.season]?.[b.from]
    delete s.imported?.[b.season]?.[b.from]
    delete s.historyEdits?.[b.season]?.[b.from]
    record(s, 'Historical entry cleared for correction')
    return { ok: true }
  }
  if (op === 'import') {
    check(
      s.phase === 'open' && Array.isArray(b.entries) && b.entries.length,
      'Enter at least one historical pick while submissions are open.',
    )
    for (const row of b.entries) {
      check(row && typeof row === 'object', 'Check the import rows.')
      savePast(s, row.season, row.from, row.to)
    }
    record(s, 'Historical records imported')
    return { ok: true }
  }
  if (op === 'lock' || op === 'reopen') {
    check(
      op === 'lock' ? s.phase === 'open' : ['locked', 'draft'].includes(s.phase),
      'The season changed. Refresh before continuing.',
    )
    if (op === 'reopen') applyEdits(s)
    s.phase = op === 'lock' ? 'locked' : 'open'
    s.draft = null
    record(s, op === 'lock' ? 'Submissions closed' : 'Submissions reopened')
    return { ok: true }
  }
  if (op === 'person') {
    check(s.phase === 'open', 'Reopen submissions to change the roster.')
    // Older pages still send an empty list.
    check(
      b.bans === undefined || (Array.isArray(b.bans) && !b.bans.length),
      'Only the giver can choose names to avoid. Refresh before saving this profile.',
    )
    const target = b.id || addPerson(s, field(b.name))
    check(
      typeof target === 'string' && Object.hasOwn(s.people, target),
      'Choose a person to update.',
    )
    const person = s.people[target]
    updateProfile(person, b)
    checkNames(s)
    setPartner(s, target, b.partner)
    record(s, 'Roster updated')
    return { ok: true, id: target }
  }
  if (op === 'rollover') {
    check(s.phase === 'released', 'Finish this draw before opening next year.')
    advanceSeason(s, s.year + 1)
    return { ok: true }
  }
  throw new Problem('Unknown action.')
}

// A shared transition for the automatic family calendar and manual rehearsals.
export function advanceSeason(s, year) {
  if (year <= s.year) return false
  // An unfinished redraw never gets new picks after the fact. Its archive has
  // no completed draw, only the earlier picks that still stood.
  const held = heldPicks(s)
  const kept = held && keptPicks(s, held)
  s.archives[s.year] = {
    phase: s.phase,
    people: structuredClone(s.people),
    ...(s.phase === 'released' ? { picks: s.history[s.year] } : {}),
    ...(kept ? { kept: kept.assigned } : {}),
  }
  for (const p of Object.values(s.people)) {
    p.active = null
    delete p.recordedBy
  }
  applyEdits(s)
  if (kept) s.history[s.year] = kept.actual
  delete s.hold
  delete s.extension
  delete s.countdown
  delete s.hourElapsed
  delete s.earlyVote
  s.year = year
  s.phase = 'open'
  // Names to avoid stay until their owner removes them. Preferred names start fresh.
  s.choices = Object.fromEntries(
    Object.entries(s.choices ?? {})
      .filter(([, choice]) => Array.isArray(choice?.avoid) && choice.avoid.length)
      .map(([id, { avoid }]) => [id, { want: [], avoid: [...avoid] }]),
  )
  s.draft = null
  delete s.redraw
  delete s.repair
  delete s.repairBlocked
  delete s.repairPrior
  delete s.drawUpdated
  record(s, 'New season opened')
  return true
}
