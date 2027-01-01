import {voteRules} from './voting.mjs'
import { site } from './config.mjs'
import { opens } from './calendar.mjs'
import { drawStatus } from './checks.mjs'
import { subscribe } from './alerts.mjs'
import { familyList, management, manageAttendance, seasonInfo } from './attendance.mjs'
import { randomBytes, randomUUID, createHash, scryptSync, timingSafeEqual } from 'node:crypto'
import {
  check,
  requireThat,
  field,
  record,
  addPerson,
  displayName,
  updateProfile,
  checkNames,
} from './common.mjs'
import { testEmail } from './production.mjs'
import { editHistory, firstLiveYear, personalHistory } from './history.mjs'
import { personal, act } from './exchange.mjs'
import { refreshVotes } from './redraw.mjs'
const digest = (key) => createHash('sha256').update(key).digest('hex')
const derive = (pass, salt) =>
  scryptSync(pass, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
const lifetime = 12 * 60 * 60 * 1000

import {
  accountFor,
  accountOf,
  directory,
  loginEmail,
  reserve,
  correctLoginEmail,
  revokeSessions,
  importList,
  rosterVersion,
} from './directory.mjs'

function password(pass) {
  check(
    typeof pass === 'string' && pass.length >= 12 && pass.length <= 200,
    'Choose a password with 12 to 200 characters.',
  )
  const salt = randomBytes(16).toString('hex')
  return { salt, proof: derive(pass, salt).toString('hex') }
}
export function setOrganizer(s, b) {
  const email = loginEmail(b.email)
  check(!s.fictional || testEmail(email), 'Use a test email address.')
  const current = Object.values(s.accounts).find((a) => a.admin)
  check(
    current ? current.email === email : Object.keys(s.accounts).length === 0,
    'Check the super admin account.',
  )
  const credentials = password(b.pass)
  const id = current?.id ?? randomUUID()
  const person = current?.person ?? addPerson(s, field(b.name))
  revokeSessions(s, id)
  s.accounts[id] = { id, email, person, admin: true, ...credentials }
  record(s, current ? 'Organizer password changed' : 'Organizer set up')
  return s.accounts[id]
}
function authorize(s, actor, key, setup = false) {
  const token = randomBytes(32).toString('hex')
  delete s.sessions[key]
  s.sessions[digest(token)] = { id: actor.id, end: Date.now() + lifetime }
  if (setup) return { token, ok: true }
  const offered = (s.historyOffered ??= {})
  const offerReview = !offered[actor.person]
  offered[actor.person] = true
  return { token, ok: true, offerReview }
}
function view(s, actor, localSetup, calendar) {
  const shared = {
    year: s.year,
    ...(calendar ? { year: calendar.year, changesInMs: calendar.changesInMs } : {}),
    ...(site.operatorName ? {operatorName:site.operatorName}:{}),
    setup: localSetup && !Object.keys(s.accounts).length,
    role: 'public',
  }
  if (!actor) return shared
  const admin = actor.admin
    ? { rosterVersion: rosterVersion(s), directory: directory(s), events: s.events.slice(0, 75) }
    : {}
  const own = personal(s, actor, shared.year, calendar?.now, calendar ? drawStatus : undefined)
  const result = {
    ...shared,
    role: actor.admin ? 'organizer' : 'member',
    id: actor.person,
    name: displayName(s.people[actor.person]),
    // Signed-in people can reach the super admin. No other address is shared.
    contactEmail: Object.values(s.accounts).find((a) => a.admin)?.email,
    ...own,
    registrationClosedUntilOpen: !!calendar && calendar.now < opens(s.year),
    family: familyList(s, shared.year),
    management: management(s, actor, calendar, own.health),
    voteRules: voteRules(s),
    season: seasonInfo(s, calendar),
    ...(calendar ? { historyOnly: calendar.year < firstLiveYear } : {}),
    ...admin,
  }
  // Keep group preference statistics in offline diagnostics only. Even a
  // single aggregate can be identifying in a small exchange.
  if (calendar) {
    const safeHealth = (report) => {
      if (report.state === 'blocked') return report
      // An advisory alone can reveal that a private request was missed.
      return { state: report.state === 'incomplete' ? 'incomplete' : 'feasible' }
    }
    if (result.health) result.health = safeHealth(result.health)
    if (result.management?.health) result.management.health = safeHealth(result.management.health)
    if (result.release) {
      const { valid, count } = result.release
      result.release = { valid, count }
    }
    if (result.draft) delete result.draft.report
  }
  return result
}
function usable(s, a) {
  return !!(a?.proof && s.people[a.person] && (a.admin || !s.people[a.person].retired))
}
export function sessionActor(s, key) {
  const session = s.sessions[digest(key)]
  if (!session || session.end <= Date.now()) return
  const actor = s.accounts[session.id]
  if (usable(s, actor)) return actor
}
function saveProfileEmail(s, actor, id, b) {
  if (b.changeLoginId !== undefined) {
    correctLoginEmail(s, id, b.changeLoginId, b.email)
  } else if (b.email !== undefined) {
    const login = accountOf(s, id)
    // A first sign-in can claim a login without changing the roster version.
    if (!actor.admin)
      requireThat(
        !login?.proof && typeof b.email === 'string' && (!login || !!b.email.trim()),
        'Only the super admin can change an email someone signs in with.',
      )
    reserve(s, id, b.email)
  }
}

export function handle(
  s,
  key,
  op,
  b,
  { localSetup = true, calendar = null, pushEnabled = false } = {},
) {
  for (const [k, v] of Object.entries(s.sessions)) if (v.end <= Date.now()) delete s.sessions[k]
  const hash = digest(key),
    actor = sessionActor(s, key)
  if (op === 'view') return view(s, actor, localSetup, calendar)
  if (op === 'logout') {
    delete s.sessions[hash]
    return { token: '', ok: true }
  }
  if (op === 'setup') {
    requireThat(localSetup && !Object.keys(s.accounts).length)
    return authorize(s, setOrganizer(s, b), hash, true)
  }
  if (op === 'login') {
    const found = accountFor(s, loginEmail(b.email))
    check(typeof b.pass === 'string' && b.pass.length <= 200, 'Enter your password.')
    const candidate = derive(b.pass, found?.salt || 'no-such-user')
    requireThat(
      usable(s, found) && timingSafeEqual(candidate, Buffer.from(found.proof, 'hex')),
      'Check your email address and password.',
    )
    return authorize(s, found, hash)
  }
  if (op === 'join') {
    const account = accountFor(s, loginEmail(b.email))
    const credentials = password(b.pass)
    requireThat(
      account &&
        !account.admin &&
        !account.proof &&
        s.people[account.person] &&
        !s.people[account.person].retired,
      'We couldn’t set up this address. If you already have a password, sign in. Otherwise check your email address with the super admin.',
    )
    Object.assign(account, credentials)
    record(s, 'Participant set a password')
    return authorize(s, account, hash)
  }
  requireThat(actor)
  const year = calendar?.year ?? s.year
  if (op === 'profileHistory' || op === 'saveProfileHistory') {
    requireThat(actor.admin || actor.manager)
    check(b.year === year, 'Christmas has changed. Refresh before continuing.')
    const id = b.person
    check(typeof id === 'string' && Object.hasOwn(s.people, id), 'Choose a family member.')
    requireThat(actor.admin || !s.people[id].retired)
    // Storage already points to 2027 during the offline 2026 Christmas.
    // Keep live picks and corrections off both profile operations, even for the owner.
    const through = s.year - 1
    if (op === 'saveProfileHistory') {
      check(
        Array.isArray(b.changes) && b.changes.length > 0 &&
          b.changes.every((row) => Number.isInteger(row?.season) && row.season <= through),
        'Only completed years can be changed here.',
      )
      editHistory(s, id, b.changes, { inProfile: true })
      record(
        s,
        displayName(s.people[actor.person]) + ' updated past picks for ' + displayName(s.people[id]),
      )
    }
    const past = Object.fromEntries(
      Object.entries(personalHistory(s, id)).map(([season, { id, name }]) => [season, { id, name }]),
    )
    return { ok: true, through, past }
  }
  if (calendar) {
    check(b.year === year, 'Christmas has changed. Refresh before continuing.')
    check(op !== 'rollover', 'Christmas changes automatically on December 26.')
    // The first app draw is already staged. This Christmas was drawn offline.
    if (calendar.now < opens(s.year)) check(!['participate','setWindow','setReply','choose'].includes(op), 'Registration is not open yet.')
    if (year < firstLiveYear)
      check(
        [
          'reviewHistory',
          'past',
          'feedback',
          'triage',
          'manageAccess',
          'setAdmin',
          'setVoteRule',
          'alerts',
          'person',
          'previewList',
          'loadList',
          'correct',
          'import',
        ].includes(op),
        'This Christmas was drawn outside the app. Check the registration date.',
      )
  }
  if (op === 'alerts') return subscribe(s, actor, b, pushEnabled)
  if (calendar && ['simulate','import','correct','examples'].includes(op)) requireThat(false)
  if (calendar && ['lock', 'generate', 'release'].includes(op))
    check(false, 'Use the draw timing controls.')
  if (op === 'setVoteRule' || op === 'setAdmin' || op === 'setReply' || op === 'setWindow')
    return manageAttendance(s, actor, op, b, calendar)
  if (op === 'manageAccess') {
    requireThat(actor.admin && typeof b.person === 'string' && b.person !== actor.person)
    const account = accountOf(s, b.person)
    requireThat(
      account && account.id === b.loginId && !account.admin,
      'This login changed. Refresh before continuing.',
      409,
    )
    check(
      b.action === 'remove' || (b.action === 'reset' && account.proof),
      'Choose a valid access change.',
    )
    revokeSessions(s, account.id)
    delete s.accounts[account.id]
    if (b.action === 'reset') reserve(s, b.person, account.email)
    refreshVotes(s)
    record(s, b.action === 'reset' ? 'Password setup reopened' : 'Login removed')
    return { ok: true }
  }
  if (op === 'previewList' || op === 'loadList') {
    requireThat(actor.admin)
    return importList(s, op, b)
  }
  // Name and roster changes close with registration. Correcting an email
  // remains possible so a member can still sign in to see a released draw.
  if (op === 'person' && b.changeLoginId !== undefined) {
    requireThat(actor.admin && typeof b.id === 'string' && b.id.length)
    requireThat(b.id !== actor.person, 'You can’t change your own sign-in email here.')
    requireThat(b.rosterVersion !== undefined, 'Refresh before changing a login.', 409)
  }
  if (op === 'person' && (!actor.admin || s.phase !== 'open')) {
    requireThat(actor.admin || actor.manager)
    const person = typeof b.id === 'string' && Object.hasOwn(s.people, b.id) && s.people[b.id]
    requireThat(person && (actor.admin || !person.retired))
    const allowed = ['year', 'id', 'email', 'rosterVersion', 'changeLoginId']
    if (s.phase === 'open') {
      allowed.push('name', 'preferred')
      requireThat(Object.keys(b).every((key) => allowed.includes(key)))
    } else {
      check(
        b.year === year && typeof b.email === 'string' &&
          Object.keys(b).every((key) => allowed.includes(key)),
        'Only the email address can change after registration closes.',
      )
      check(b.email.trim(), 'Enter an email address.')
    }
    requireThat(
      b.rosterVersion === rosterVersion(s),
      'The roster changed. Refresh and try again.',
      409,
    )
    if (s.phase === 'open') {
      updateProfile(person, b)
      checkNames(s)
    }
    saveProfileEmail(s, actor, b.id, b)
    record(s, displayName(s.people[actor.person]) + ' updated a profile')
    return { ok: true }
  }
  if (['person', 'lock'].includes(op) && b.rosterVersion !== undefined) {
    requireThat(actor.admin)
    requireThat(
      b.rosterVersion === rosterVersion(s),
      'The roster changed. Refresh and check who is taking part before saving.',
      409,
    )
  }
  if (op === 'person') {
    requireThat(actor.admin)
    const { id } = act(s, actor, op, b, year)
    saveProfileEmail(s, actor, id, b)
    const account = accountOf(s, id)
    if (account && !account.admin && s.people[id].retired) {
      delete account.manager
      revokeSessions(s, account.id)
      refreshVotes(s)
    }
    return { ok: true }
  }
  return act(s, actor, op, b, year, calendar?.now)
}
