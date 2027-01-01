import {cast, voteSummary} from './voting.mjs'
import { randomUUID } from 'node:crypto'
import { verify, roster } from './draw.mjs'
import { bestDraw, exceptions, excuse, requirements } from './redraw-plan.mjs'
import { notify } from './attendance.mjs'
import { christmasClock, afterDate } from './calendar.mjs'
import { check, requireThat, record, recordReply, displayName } from './common.mjs'

const replyTime = 48 * 60 * 60 * 1000
export const redrawOps = ['redrawReply', 'fullVote', 'openRemote', 'expandRemote', 'remoteReply']

// A redraw has to finish before the season changes, so its last check is a
// minute earlier. Rehearsals can play a season outside its own year, and
// nothing cuts those short.
const lastCheck = (s, now) =>
  christmasClock(now).year === s.year ? afterDate(s.year + '-12-25') - 60000 : Infinity

// s.redraw outlives completion. Its earlier picks, replies and votes stay in
// storage and operator backups. Only redrawView may describe them to anyone.
export const redrawing = (s) => s.redraw?.status === 'pending'
// A hold saved before redraws had their own record. Without the complete
// earlier draw it can't continue, and stays closed until the next season.
export function legacyHold(s) {
  if (s.redraw || s.phase !== 'locked' || !s.repairBlocked || !s.repairPrior) return false
  const givers = Object.keys(s.repairPrior).sort(),
    recipients = Object.values(s.repairPrior).sort()
  return givers.length > 0 && JSON.stringify(givers) === JSON.stringify(recipients)
}
// The released picks that a draw on hold set aside.
export const heldPicks = (s) =>
  redrawing(s) ? s.redraw.prior : legacyHold(s) ? s.repairPrior : undefined
const unanswered = (r) => r.invited.filter((id) => !r.replies[id])
const permitted = (r, more = []) =>
  new Set([...r.mandatory, ...r.invited.filter((id) => r.replies[id] === 'yes'), ...more])
// The super admin comes first, so handing over that role also changes the list.
export const admins = (s) =>
  Object.values(s.accounts)
    .filter((a) => a.admin || a.manager)
    .sort((a, b) => !!b.admin - !!a.admin || (a.person < b.person ? -1 : 1))
    .map((a) => a.person)

// The plans are settled once, when the redraw starts. A redraw saved before
// they were recorded excuses nobody.
function attempt(s, options, plans = s.redraw.exceptions ?? [[]]) {
  return bestDraw(s, s.redraw.prior, plans, options)
}
const attemptFull = (s) => attempt(s, { full: true }, exceptions(s, s.redraw.prior, true))
function complete(s, { picks, plan }, kind, now) {
  const r = s.redraw
  r.status = 'complete'
  r.kind = kind
  r.excused = plan
  r.changed = roster(s).filter((id) => picks[id] !== r.prior[id])
  // A second redraw must not hide the notice from the first one.
  s.drawUpdated = [...new Set([].concat(s.drawUpdated ?? [], r.changed))]
  // A correction ends with its pick, even if a later redraw brings that pick back.
  for (const id of Object.keys(s.actualGifts ?? {}))
    if (picks[id] !== r.prior[id]) delete s.actualGifts[id]
  s.history[s.year] = picks
  s.phase = 'released'
  notify(s, 'redrawn', now)
  record(s, 'Updated draw verified and released')
}
// Only people who must change or said yes can get a new pick. Before the
// deadline, wait while an unanswered person could still improve the result.
function settle(s, now) {
  const r = s.redraw
  const found = attempt(s, { allowed: permitted(r) })
  if (!found) return false
  const waiting = unanswered(r)
  if (now < r.deadline && waiting.length) {
    const best = attempt(s, { allowed: permitted(r, waiting) })
    if (JSON.stringify(best?.quality) !== JSON.stringify(found.quality)) return false
  }
  complete(s, found, 'selective', now)
  return true
}

// Call after recording a withdrawal. Another one during a redraw keeps the
// original picks, but replies and votes start over under a new ID.
export function startRedraw(s, now) {
  const prior = heldPicks(s) ?? s.history[s.year]
  s.redraw = {
    id: randomUUID(),
    status: 'pending',
    deadline: Math.min(now + replyTime, lastCheck(s, now)),
    // A year-end wake can settle a draw early, never reveal outstanding names early.
    followUpAt: now + replyTime,
    kind: null,
    prior,
    ...requirements(s, prior),
    replies: {},
    votes: [],
    voters: admins(s),
    remote: 'off',
    declined: [],
  }
  delete s.history[s.year]
  delete s.repair
  delete s.repairBlocked
  delete s.repairPrior
  s.phase = 'locked'
  if (settle(s, now)) {
    // Nobody had to be asked.
    s.redraw.invited = []
    return
  }
  notify(s, 'redraw', now)
  record(s, 'Draw on hold. Waiting for replies about a redraw.')
}
export function checkRedraw(s, now = Date.now()) {
  if (legacyHold(s)) {
    startRedraw(s, now)
    return true
  }
  const r = s.redraw
  if (!redrawing(s) || now < r.deadline || r.followedUp) return false
  if (!settle(s, now)) {
    r.followedUp = true
    // In the season's last minute there is no time left to follow up.
    if (now < lastCheck(s, now)) {
      notify(s, 'redrawFollowup', now)
      record(s, 'Redraw deadline passed without a valid draw')
    }
  }
  return true
}
// Unanimity means the current admins, so any change to them clears the votes.
export function refreshVotes(s) {
  const voters = admins(s)
  if (s.earlyVote && JSON.stringify(voters) !== JSON.stringify(s.earlyVote.voters))
    delete s.earlyVote
  if (!redrawing(s)) return
  if (JSON.stringify(voters) === JSON.stringify(s.redraw.voters)) return
  s.redraw.voters = voters
  s.redraw.votes = []
  s.redraw.against = []
}

// Only someone who opted out can join, and a no is final for this redraw.
const canJoin = (s, id) =>
  s.people[id].active === false && !s.people[id].retired && !s.redraw.declined.includes(id)
const withdrew = (s, id) => Object.hasOwn(s.redraw.prior, id)
function offered(s, id) {
  const { remote } = s.redraw
  return (
    redrawing(s) &&
    canJoin(s, id) &&
    (remote === 'others' || (remote === 'first' && withdrew(s, id)))
  )
}
// The best draw if this person joined now, using only the permissions already given.
function joining(s, id) {
  const { prior } = s.redraw
  const joined = { ...s, people: { ...s.people, [id]: { ...s.people[id], active: true } } }
  const options = { allowed: permitted(s.redraw, [id]) }
  const plans = exceptions(joined, prior)
  // Put a couple back together when that works without anyone else's permission.
  const reunited = plans.map((plan) => plan.filter((couple) => !couple.includes(id)))
  return attempt(joined, options, reunited) ?? attempt(joined, options, plans)
}
// Whether anyone who left this draw, or anyone who was never in it, could complete it.
const hasVolunteer = (s, first) =>
  Object.keys(s.people).some((id) => canJoin(s, id) && withdrew(s, id) === first && joining(s, id))
function canInvite(s) {
  const { remote } = s.redraw
  return (
    redrawing(s) &&
    remote !== 'others' &&
    ((remote === 'off' && hasVolunteer(s, true)) || hasVolunteer(s, false))
  )
}

export function redrawAction(s, actor, op, b, now) {
  const r = s.redraw,
    id = actor.person
  if (['fullVote', 'openRemote', 'expandRemote'].includes(op))
    requireThat(actor.admin || actor.manager)
  requireThat(
    redrawing(s) && b.redrawId === r.id,
    'This redraw has changed. Refresh before continuing.',
    409,
  )
  if (op === 'redrawReply') {
    requireThat(r.invited.includes(id))
    check(['yes', 'no'].includes(b.reply), 'Choose yes or no.')
    r.replies[id] = b.reply
    settle(s, now)
  } else if (op === 'fullVote') {
    check(typeof b.approve === 'boolean', 'Choose whether to approve a full redraw.')
    refreshVotes(s)
    const found = b.approve && attemptFull(s)
    check(!b.approve || found, 'A full redraw can’t give everyone a different name.')
    const proposed = b.approve && r.votes.length === 0
    if (cast(s, r, 'full', id, b.approve) === 'passed') complete(s, found, 'full', now)
    else if (proposed) notify(s, 'fullVote', now, actor)
  } else if (op === 'openRemote') {
    check(r.remote === 'off', 'Remote sign-up is already open.')
    check(canInvite(s), 'Nobody who opted out can complete the draw right now.')
    // People who left this draw are asked first, if one of them could complete it.
    r.remote = hasVolunteer(s, true) ? 'first' : 'others'
    record(s, 'Remote sign-up opened')
  } else if (op === 'expandRemote') {
    check(
      r.remote === 'first' && canInvite(s),
      'Remote sign-up can’t be opened to more people now.',
    )
    r.remote = 'others'
    record(s, 'Remote sign-up opened to everyone not taking part')
  } else remoteReply(s, actor, b.reply, now)
}
function remoteReply(s, actor, reply, now) {
  const r = s.redraw,
    id = actor.person
  requireThat(offered(s, id), 'Remote sign-up isn’t open to you.')
  check(['yes', 'no'].includes(reply), 'Choose yes or no.')
  if (reply === 'no') {
    r.declined.push(id)
    if (!hasVolunteer(s, true)) r.remote = 'others'
    return
  }
  // Try the larger roster first. An offer that can't finish the draw changes nothing.
  const found = joining(s, id)
  check(found, 'Thanks for offering. Joining now wouldn’t complete the draw, so nothing changed.')
  r.volunteer = id
  recordReply(s, actor, id, true)
  complete(s, found, 'remote', now)
}

// A redraw is checked against the picks and permissions it started from, and
// the couples it had to excuse.
export function verifyRelease(s) {
  const r = s.redraw,
    picks = s.history[s.year]
  if (!r) return verify(s, picks)
  const options =
    r.kind === 'full' ? { full: true } : { allowed: permitted(r, r.volunteer ? [r.volunteer] : []) }
  return verify(excuse(s, r.prior, r.excused ?? []), picks, r.prior, options)
}
// A saved draw is either released and valid, or on hold with its picks set aside.
export function intact(s) {
  if (s.phase === 'released') return !redrawing(s) && verifyRelease(s).valid
  return (
    !s.redraw || (redrawing(s) && s.phase === 'locked' && !!s.redraw.prior && !s.history[s.year])
  )
}

// Each person learns only about themselves. Admins also get totals, and only
// the super admin sees who hasn't replied once the deadline has passed.
export function redrawView(s, actor, now) {
  const r = s.redraw
  if (!r) return null
  const id = actor.person,
    pending = redrawing(s)
  const result = {
    id: r.id,
    status: r.status,
    deadline: r.deadline,
    remainingMs: pending ? Math.max(0, r.deadline - now) : 0,
    overdue: pending && now >= (r.followUpAt ?? r.deadline),
    mandatory: r.mandatory.includes(id),
    displaced: !!r.displaced?.includes(id),
    invited: pending && r.invited.includes(id),
    reply: pending ? (r.replies[id] ?? null) : null,
    changed: !pending && r.changed.includes(id),
    kind: r.kind,
    remoteOffer: offered(s, id) && !!joining(s, id),
    remoteDeclined: pending && r.declined.includes(id),
  }
  if (!actor.admin && !actor.manager) return result
  const waiting = unanswered(r)
  const count = (reply) => r.invited.filter((p) => r.replies[p] === reply).length
  result.admin = {
    invited: r.invited.length,
    yes: count('yes'),
    no: count('no'),
    pending: waiting.length,
    ...(actor.admin && result.overdue
      ? { waitingNames: waiting.map((p) => displayName(s.people[p])) }
      : {}),
    valid: !pending || !!attempt(s, { allowed: permitted(r) }),
    possible: !pending || !!attempt(s, { allowed: permitted(r, waiting) }),
    canFull: pending && !!attemptFull(s),
    ...voteSummary(s,r,'full',id),
    admins: r.voters.length,
    remote: r.remote,
    canRemote: canInvite(s),
  }
  return result
}
