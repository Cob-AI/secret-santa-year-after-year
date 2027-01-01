import {cast, voteSummary, voteRules} from './voting.mjs'
import { site } from './config.mjs'
import { randomUUID } from 'node:crypto'
import { roster, solve, verify } from './draw.mjs'
import { drawStatus } from './checks.mjs'
import { boundary, opens, replyDate, afterDate, localTime, nextStart, localMinute } from './calendar.mjs'
import {
  responseOf,
  displayName,
  recordReply,
  check,
  requireThat,
  record,
  field,
} from './common.mjs'
import { accountOf, rosterVersion } from './directory.mjs'
import { firstLiveYear } from './history.mjs'
import { admins, redrawing, checkRedraw, refreshVotes } from './redraw.mjs'

export function familyList(s, year) {
  return Object.entries(s.people)
    .filter(([, person]) => !person.retired)
    .map(([id, person]) => {
      const account = accountOf(s, id)
      return {
        id,
        name: displayName(person),
        ...(year >= firstLiveYear && person.recordedBy
          ? { submittedBy: displayName(s.people[person.recordedBy]) }
          : {}),
        response: year < firstLiveYear ? null : responseOf(person),
        role: account?.admin ? 'owner' : account?.manager ? 'admin' : 'member',
      }
    })
}

// Reuse the existing diagnostics. Before release expose only categories that
// can help an admin correct the draw, never picks, private requests or counts.
export function earlyWarning(s, calendar, health) {
  if (!calendar || calendar.year < firstLiveYear || calendar.now < opens(s.year) ||
      s.phase !== 'open' || s.hold === 'blocked' || s.hold === 'ended' ||
      !Object.values(s.people).some(p => !p.retired) || unanswered(s).length) return
  const report = health ?? drawStatus(s)
  if (report.state !== 'blocked') return
  const size = roster(s).length
  if (size < 2) return [size ? 'single' : 'empty']
  if (report.spouseConflict) return ['paired']
  const causes = report.remedies.filter(r => ['partner', 'household', 'history'].includes(r))
  const theme = site.special?.year === s.year && site.special.type
  if (theme === 'same-generation' || theme === 'same-household') {
    // Keep every other rule in force and test just the grouping on a copy.
    const copy = structuredClone(s)
    const generation = theme === 'same-generation'
    for (const person of Object.values(copy.people)) {
      if (generation) person.generation = 'older'
      else person.household = 'One group'
    }
    if (solve(copy).picks) causes.push(generation ? 'group' : 'household')
  }
  return causes.length ? causes : ['rules']
}

export function management(s, actor, calendar, health) {
  if (!actor.admin && !actor.manager) return undefined
  const vote = s.earlyVote
  return {
    owner: !!actor.admin,
    drawWarning: earlyWarning(s, calendar, health),
    adminCount: admins(s).length,
    ...(vote && { earlyVote: {
      id: vote.id,
      by: displayName(s.people[vote.votes[0]]),
      start: vote.start,
      ...voteSummary(s,vote,'early',actor.person),
      voters: vote.voters.length,
    } }),
    // Only unclaimed addresses are editable here. Never include login IDs,
    // password records or the addresses of people who have signed in.
    ...(!actor.admin && {
      contacts: Object.fromEntries(
        Object.entries(s.people)
          .filter(([, p]) => !p.retired)
          .map(([id, { name, preferred }]) => {
            const login = accountOf(s, id)
            return [id, {
              name, preferred, linked: !!login?.proof,
              ...(!login?.proof && { email: login?.email || '' }),
            }]
          }),
      ),
    }),
    version: rosterVersion(s),
    alerts: s.alerts || [],
    ...(!actor.admin && s.hold === 'blocked' ? { health: drawStatus(s) } : {}),
  }
}

export function manageAttendance(s, actor, op, b, calendar) {
  requireThat(actor.admin || (actor.manager && op !== 'setAdmin'))
  requireThat(
    b.version === rosterVersion(s),
    'Replies or settings changed. Refresh before trying again.',
    409,
  )
  if (op === 'setVoteRule') {
    requireThat(actor.admin)
    check(calendar && s.phase === 'open' && !s.countdown && !s.earlyVote && !redrawing(s),
      'Voting rules are locked while a draw or vote is in progress.')
    check(['early','full'].includes(b.kind) && ['all','majority'].includes(b.rule),'Choose a voting rule.')
    s.voteRules = {...voteRules(s),[b.kind]:b.rule}
    record(s,'Voting rule updated')
    return {ok:true}
  }
  if (op === 'setWindow') {
    check(calendar && s.phase === 'open', 'Participation is already closed.')
    changeWindow(s, actor, b, calendar)
    return { ok: true }
  }
  const id = b.person
  check(
    typeof id === 'string' && Object.hasOwn(s.people, id) && !s.people[id].retired,
    'Choose a current family member.',
  )
  const person = s.people[id]
  if (op === 'setAdmin') {
    const login = accountOf(s, id)
    check(
      !login?.admin && typeof b.enabled === 'boolean',
      'The super admin role cannot be reassigned.',
    )
    check(login?.proof, 'Ask this person to set up their password first.')
    login.manager = b.enabled
    refreshVotes(s)
    record(s, displayName(person) + (b.enabled ? ' is now an admin' : ' is no longer an admin'))
  } else {
    check(
      s.phase === 'open' && ['in', 'out', 'pending'].includes(b.response),
      'Choose a reply while participation is open.',
    )
    recordReply(s, actor, id, b.response === 'pending' ? null : b.response === 'in')
  }
  return { ok: true }
}

function unanswered(s) {
  return Object.keys(s.people).filter(
    (id) => !s.people[id].retired && responseOf(s.people[id]) === 'pending',
  )
}

const hour = site.countdown ? 3600000 : 0
export function notify(s, type, now, actor, reason) {
  const alert = {
    type,
    time: now,
    year: s.year,
    by: actor ? displayName(s.people[actor.person]) : undefined,
    reason,
  }
  ;(s.alerts ??= []).unshift(alert)
  s.alerts.length = Math.min(s.alerts.length, 50)
}
function start(s, when, now) {
  delete s.earlyVote
  when = nextStart(when)
  if (when >= afterDate(s.year + '-12-25')) {
    delete s.countdown
    s.hold = 'ended'
    return
  }
  delete s.hold
  delete s.hourElapsed
  if (!hour && when <= now) return finishDraw(s, now)
  s.countdown = { start: when, end: when + hour, scheduled: when > now }
  record(s, hour ? 'One-hour countdown set' : 'Draw scheduled')
}
function voteEarly(s, actor, b, now) {
  const vote = s.earlyVote
  requireThat(
    vote && vote.id === b.proposalId && vote.voters.includes(actor.person) &&
      JSON.stringify(vote.voters) === JSON.stringify(admins(s)) &&
      now < due(s) && (vote.start === null || vote.start > now),
    'This proposal has changed. Refresh to see the current timing.', 409,
  )
  const approval = b.mode === 'approveEarly'
  requireThat(!approval || !vote.votes.includes(actor.person), 'You already approved this time.',409)
  const outcome = cast(s, vote, 'early', actor.person, approval)
  if (outcome === 'closed') {
    delete s.earlyVote
    record(s,'Early countdown proposal closed')
  } else if (outcome === 'passed') {
    check(vote.start !== null || !unanswered(s).length, 'Everyone must reply before the countdown starts.')
    start(s, vote.start ?? now, now)
  } else record(s,'Early countdown vote recorded')
}
function changeWindow(s, actor, b, calendar) {
  check(calendar.now>=opens(s.year),'Registration is not open yet.')
  if (b.mode === 'cancel') {
    check(s.countdown, 'There is no countdown to cancel.')
    const reason = field(b.reason, 400)
    delete s.countdown
    delete s.hourElapsed
    s.hold = 'paused'
    notify(s, 'cancelled', calendar.now, actor, reason)
    record(s, 'Countdown cancelled')
    return
  }
  check(!s.countdown, 'Cancel the current countdown first.')
  if (b.mode === 'approveEarly' || b.mode === 'declineEarly')
    return voteEarly(s, actor, b, calendar.now)
  check(!s.earlyVote, 'Close the current proposal before changing the timing.')
  if (['start', 'schedule'].includes(b.mode)) {
    const when = b.mode === 'start' ? nextStart(calendar.now) : localTime(b.start)
    check(
      Number.isFinite(when) &&
        nextStart(when) === when &&
        (b.mode === 'start' || when > calendar.now) &&
        when + hour < calendar.now + calendar.changesInMs,
      'Choose a valid time inside this season’s draw window.',
    )
    check(
      b.mode === 'schedule' || !unanswered(s).length,
      'Everyone must reply before you can start the countdown. Record any missing replies first.',
    )
    const voters = admins(s)
    if (when < due(s) && voters.length > 1) {
      s.earlyVote = {
        id: randomUUID(), start: b.mode === 'schedule' ? when : null,
        voters, votes: [actor.person],
      }
      notify(s, 'earlyVote', calendar.now, actor)
      record(s, 'Early countdown proposed')
    } else start(s, when, calendar.now)
  } else extend(s, b, calendar)
}
function finishDraw(s, now) {
  delete s.hourElapsed
  delete s.countdown
  const { picks } = solve(s)
  if (!picks || !verify(s, picks).valid) {
    s.hold = 'blocked'
    notify(s, 'blocked', now)
    record(s, 'Draw blocked. Review attendance and restrictions.')
    return
  }
  s.history[s.year] = picks
  s.phase = 'released'
  delete s.hold
  record(s, 'Picks verified and released')
}

function extend(s, b, calendar) {
  const mode = b.mode
  check(mode === 'date' || mode === 'all', 'Refresh to choose a later date or wait for everyone to reply.')
  if (mode === 'date') {
    const day = b.date
    const first = extensionFrom(s, calendar.now)
    check(
      typeof day === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(day) &&
        Number.isFinite(Date.parse(day)) &&
        new Date(day).toISOString().slice(0, 10) === day &&
        first !== null && day >= first && day <= s.year + '-12-24',
      'Choose a later date with a reply deadline still ahead, through December 24.',
    )
    s.extension = { mode, date: day }
  } else {
    check(unanswered(s).length, 'Everyone has replied. Choose a later date.')
    s.extension = { mode }
  }
  delete s.hourElapsed
  delete s.hold
  record(s, 'Participation extended')
}
function timing(s) {
  const { mode = 'default', date } = s.extension || {}
  // Previous versions could wait for a subset before flagging missing replies.
  // Retain all answers and wait for the whole roster when reading an old extension.
  return { mode: mode === 'people' ? 'all' : mode, deadline: date || replyDate(s.year) }
}

const replyDeadline = day => boundary(day + 'T' + site.dueTime)
function due(s) {
  return replyDeadline(timing(s).deadline)
}

// The server sets both the date picker's lower bound and the save-time check.
// A day is still available only while its local reply deadline is in the future.
function extensionFrom(s, now) {
  const { deadline } = timing(s)
  const today = localMinute(now).slice(0, 10)
  const first = today <= deadline
    ? localMinute(afterDate(deadline)).slice(0, 10)
    : now < replyDeadline(today) ? today : localMinute(afterDate(today)).slice(0, 10)
  return first <= s.year + '-12-24' ? first : null
}

function waitForReplies(s, now) {
  delete s.countdown
  s.hold = 'decision'
  notify(s, 'missing', now)
  record(s, 'Waiting for missing replies.')
  return true
}
export function checkDeadline(s, calendar) {
  // Redraws also run in rehearsals, which have no family calendar.
  if (checkRedraw(s, calendar?.now)) return true
  if (!calendar || calendar.year < firstLiveYear || s.phase !== 'open') return false
  const now = calendar.now
  if (now < opens(s.year)) return false
  // A proposal must never postpone the ordinary deadline or silently start late.
  if (s.earlyVote && (now >= due(s) || (s.earlyVote.start !== null && now >= s.earlyVote.start))) {
    delete s.earlyVote
    checkDeadline(s, calendar)
    return true
  }
  if (s.countdown) {
    if (now < s.countdown.start) return false
    // A future reservation only becomes a live hour once everyone has replied.
    // A reply edited after that instant cannot change the agreed finish time.
    const starting = !!s.countdown.scheduled
    if (starting && unanswered(s).length) return waitForReplies(s, now)
    if (starting) s.countdown.scheduled = false
    if (now < s.countdown.end) return starting
    if (unanswered(s).length) {
      s.hourElapsed = true
      return waitForReplies(s, now)
    }
    finishDraw(s, now)
    return true
  }
  if (
    s.hold === 'ended' ||
    s.hold === 'paused' ||
    s.hold === 'blocked' ||
    (now < due(s) && s.hold !== 'decision')
  )
    return false
  const pending = unanswered(s)
  const { mode } = timing(s)
  if (pending.length) {
    if (mode === 'all') return false
    if (s.hold === 'decision') return false
    return waitForReplies(s, now)
  }
  if (s.hourElapsed) {
    const release = nextStart(now, 0)
    if (release === now) finishDraw(s, now)
    else {
      delete s.hold
      if (release >= afterDate(s.year + '-12-25')) s.hold = 'ended'
      else s.countdown = { start: release, end: release }
    }
    return true
  }
  // If the cutoff passed while offline, honour its scheduled time. A late
  // final reply always gets a new full hour, starting with that reply.
  const when = s.hold === 'decision' || mode === 'all' ? now : due(s)
  start(s, when, now)
  if (s.countdown && now >= s.countdown.end) finishDraw(s, now)
  return true
}

export function seasonInfo(s, calendar) {
  if (!calendar) return undefined
  const { mode, deadline } = timing(s)
  const timer = s.countdown,
    now = calendar.now
  const stage =
    calendar.year < firstLiveYear
      ? 'history'
      : now < opens(s.year) ? 'before' : timer
        ? timer.start > now
          ? 'scheduled'
          : 'countdown'
        : s.hold || s.phase
  const dueAt = due(s)
  const next = timer ? (timer.start > now ? timer.start : timer.end) : stage === 'before' ? opens(s.year) : stage === 'open' ? dueAt : 0
  return {
    stage,
    mode,
    deadline,
    extensionFrom: extensionFrom(s, now),
    hourElapsed: !!s.hourElapsed,
    dueAt,
    beforeDue: now < dueAt,
    dueLocal: localMinute(dueAt),
    nextAllowed: nextStart(now) > now ? nextStart(now) : null,
    start: timer?.start,
    end: timer?.end,
    checkInMs: Math.max(0, next - now),
  }
}

// Queue delivery has a seven-day limit. Chain distant manual schedules
// in five-day steps. Seasonal daily checks prime the normal deadline.
export function nextWake(s, calendar) {
  if (calendar && redrawing(s))
    return s.redraw.deadline > calendar.now ? s.redraw.deadline : undefined
  if (!calendar || calendar.year < firstLiveYear || s.phase !== 'open' || s.hold) return
  const when = s.countdown
    ? calendar.now < s.countdown.start
      ? s.countdown.start
      : s.countdown.end
    : due(s)
  const now = calendar.now,
    limit = Math.floor(now / 86400000) * 86400000 + 5 * 86400000
  if (when <= now) return
  if (when > limit) return s.countdown || s.extension?.date || site.deadline !== 'thanksgiving' ? limit : undefined
  return when
}
