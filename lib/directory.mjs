import { site } from './config.mjs'
import { mergeHistory, firstLiveYear } from './history.mjs'
import { testEmail } from './production.mjs'
import { randomUUID, createHash } from 'node:crypto'
import {
  check,
  requireThat,
  record,
  addPerson,
  displayName,
  responseOf,
  normalize,
  checkNames,
  updateProfile,
  setPartner,
} from './common.mjs'

export function loginEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : ''
  const [local, domain, extra] = email.split('@')
  const labels = domain?.split('.') ?? []
  check(
    email.length <= 254 &&
      extra === undefined &&
      local.length <= 64 &&
      local.split('.').every((part) => /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+$/.test(part)) &&
      labels.length >= 2 &&
      labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)),
    'Enter a valid email address, such as alex@example.com.',
  )
  return email
}

export const accountFor = (s, email) => Object.values(s.accounts).find((a) => a.email === email)
export const accountOf = (s, person) => Object.values(s.accounts).find((a) => a.person === person)
export function directory(s) {
  return Object.entries(s.people).map(([id, p]) => {
    const a = accountOf(s, id)
    return {
      id,
      name: p.name,
      email: a?.email ?? '',
      linked: !!a?.proof,
      owner: !!a?.admin,
      loginId: a?.id,
    }
  })
}
export function revokeSessions(s, id) {
  for (const [key, v] of Object.entries(s.sessions)) if (v.id === id) delete s.sessions[key]
}
// An explicit super-admin correction keeps the login and its existing password.
// List imports and ordinary profile saves must continue to use reserve().
export function correctLoginEmail(s, person, loginId, input) {
  const login = accountOf(s, person)
  requireThat(
    login?.proof && !login.admin && login.id === loginId,
    'This person’s sign-in has changed. Close the profile and open it again.',
    409,
  )
  const email = loginEmail(input)
  check(!s.fictional || testEmail(email), 'Use a test email address.')
  if (email === login.email) return
  check(!accountFor(s, email), 'This email is already linked to another profile.')
  login.email = email
  record(s, 'Sign-in email updated')
}
export function reserve(s, person, input) {
  const current = accountOf(s, person)
  const email = input === '' ? '' : loginEmail(input)
  check(
    !s.fictional || !email || testEmail(email),
    'Use only fictional addresses ending in @example.org for this test.',
  )
  if ((current?.email ?? '') === email) return
  check(!current?.proof, 'This profile already has a password. Reset it before changing its email.')
  check(!accountFor(s, email), 'This email is already linked to another profile.')
  if (current) delete s.accounts[current.id]
  if (email) {
    const id = randomUUID()
    s.accounts[id] = { id, person, email, admin: false }
  }
}

// One person per line. Spreadsheets copy tab-separated cells and export CSV.
function splitLine(line, separator, lineNo) {
  const cells = []
  let value = '',
    quoted = false,
    closed = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quoted) {
      if (c !== '"') value += c
      else if (line[i + 1] === '"') {
        value += '"'
        i++
      } else {
        quoted = false
        closed = true
      }
    } else if (c === separator) {
      cells.push(value.trim())
      value = ''
      closed = false
    } else if (c === '"' && !closed && !value.trim()) {
      quoted = true
      value = ''
    } else {
      check(c !== '"' && (!closed || !c.trim()), 'Check quotation marks on row ' + lineNo + '.')
      value += c
    }
  }
  check(!quoted, 'Check quotation marks on row ' + lineNo + '.')
  cells.push(value.trim())
  return cells
}
function planList(s, text) {
  check(
    typeof text === 'string' && text.trim() && text.length <= 50000,
    'Paste a list or choose a CSV file.',
  )
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r\n?|\n/)
    .filter((line) => line.trim())
  const separator = lines[0].includes('\t') ? '\t' : ','
  const first = splitLine(lines[0], separator, 1).map((x) =>
    x.toLowerCase().replace('email address', 'email'),
  )
  const header = first.includes('email') && first.includes('name')
  const keys = header ? first : ['name', 'email']
  const years = keys.filter((k) => /^\d{4} name$/.test(k))
  check(
    years.every((k) => parseInt(k) >= 1900 && parseInt(k) < firstLiveYear),
    'Use historical years before '+site.firstYear+' only.',
  )
  if (years.length) check(s.phase === 'open', 'Reopen submissions before importing history.')
  const allowed = [
    'name',
    'email',
    'preferred name',
    ...site.partners ? ['partner'] : [],
    ...site.generations ? ['generation'] : [],
    ...site.households ? ['household'] : [],
    'participation',
    ...years,
  ]
  check(
    site.households || !keys.includes('household'),
    'Households no longer determine eligibility. Replace Household with Partner and enter each partner’s full name, or omit the column.',
  )
  check(
    new Set(keys).size === keys.length && keys.every((k) => allowed.includes(k)),
    'Use Name, Email and optional profile or year columns such as '+(site.firstYear-1)+' name.',
  )
  check(
    lines.length > Number(header) && lines.length <= 100 + Number(header),
    'Use between 1 and 100 participant rows.',
  )
  const future = structuredClone({
    people: s.people,
    accounts: s.accounts,
    fictional: s.fictional,
    history: s.history,
    imported: s.imported,
    historyEdits: s.historyEdits,
  })
  const byName = new Map()
  for (const [id, p] of Object.entries(s.people)) {
    byName.set(normalize(p.name), id)
    byName.set(normalize(displayName(p)), id)
  }
  const seen = new Set(),
    entries = []
  for (const [index, line] of lines.entries()) {
    if (!index && header) continue
    const prefix = 'Row ' + (index + 1) + ' — '
    const cells = splitLine(line, separator, index + 1)
    check(
      cells.length >= 2 && cells.length <= keys.length,
      prefix + 'check the number of columns. Include a header for optional fields.',
    )
    const read = (key) => cells[keys.indexOf(key)] || ''
    const name = read('name'),
      key = normalize(name)
    check(name && name.length <= 65, prefix + 'check the full name.')
    const existing = byName.get(key)
    const id = existing ?? addPerson(future, name)
    check(!seen.has(id), prefix + 'a name appears twice.')
    seen.add(id)
    byName.set(key, id)
    const p = future.people[id]
    check(!p.retired, prefix + 'restore the retired profile first.')
    const generation = read('generation').toLowerCase()
    const participation = read('participation').toLowerCase()
    check(
      ['', 'older', 'second'].includes(generation),
      prefix + 'use Older or Second for generation.',
    )
    check(
      ['', 'annual', 'opt in'].includes(participation),
      prefix + 'use Annual or Opt in for participation.',
    )
    updateProfile(p, {
      household: read("household") || undefined,
      generation: generation || undefined,
      preferred: read('preferred name') || undefined,
    })
    const account = accountOf(s, id)
    let email = account?.email || ''
    if (read('email')) {
      let address
      try {
        address = loginEmail(read('email'))
      } catch {
        check(false, prefix + 'enter a valid email address.')
      }
      check(
        !email || email === address,
        prefix + 'this profile has another address. Edit the roster first.',
      )
      const owner = accountFor(future, address)
      check(!owner || owner.person === id, prefix + 'this email belongs to another person.')
      reserve(future, id, address)
      email = address
    }
    entries.push({
      id,
      existing,
      email,
      account,
      prefix,
      partner: read('partner'),
      row: index + 1,
      history: years.map((key) => [parseInt(key), read(key)]),
    })
  }
  // All names now have stable IDs, including partners further down the sheet.
  checkNames(future)
  for (const { id, partner, prefix } of entries) {
    if (!partner) continue
    const target = byName.get(normalize(partner))
    check(
      target && target !== id && !future.people[target].retired,
      prefix + 'use another person’s full roster name for Partner.',
    )
    const current = future.people[id].partner
    check(
      !current || current === target,
      prefix + 'this person already has a different partner. Clear that pairing in Roster first.',
    )
    setPartner(future, id, target)
  }
  const rows = entries.map(({ id, existing, email, account }) => {
    const p = future.people[id]
    const changed = existing && JSON.stringify(s.people[id]) !== JSON.stringify(p)
    const action = !existing ? 'Add' : !account && email ? 'Link' : changed ? 'Update' : 'Keep'
    return {
      id: existing,
      name: p.name,
      email,
      preferred: p.preferred,
      partner: future.people[p.partner]?.name || '',
      generation: p.generation,
      response: responseOf(p),
      active: p.active === true,
      action,
      claimed: !!account?.proof,
    }
  })
  check(
    s.phase === 'open' || JSON.stringify(s.people) === JSON.stringify(future.people),
    'Reopen the roster before changing profiles or partnerships.',
  )
  const history = years.length ? mergeHistory(future, entries) : undefined
  return { rows, future, history }
}
export function rosterVersion(s) {
  // Setting a password on a listed address does not change the roster.
  const logins = directory(s).map(({ id, email, loginId }) => [
    id,
    email,
    loginId,
    !!s.accounts[loginId]?.manager,
  ])
  return createHash('sha256')
    .update(JSON.stringify([s.year, s.phase, s.people, logins, s.hold, s.extension, s.countdown, s.hourElapsed, s.earlyVote, s.voteRules]))
    .digest('hex')
}
export function importList(s, op, b) {
  const { rows, future, history } = planList(s, b.text)
  const version = createHash('sha256')
    .update(
      JSON.stringify([
        rosterVersion(s),
        b.text,
        rows,
        history,
        history && [s.history, s.historyEdits],
      ]),
    )
    .digest('hex')
  if (op === 'previewList') return { ok: true, rows, version, history }
  requireThat(version === b.version, 'The list changed. Preview it again before saving.', 409)
  s.people = future.people
  s.accounts = future.accounts
  if (history) {
    s.history = future.history
    s.imported = future.imported
  }
  record(s, history ? 'Spreadsheet update saved' : 'Email list saved')
  return { ok: true }
}
