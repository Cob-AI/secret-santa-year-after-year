import { site } from './config.mjs'
import { randomUUID } from 'node:crypto'
export class Problem extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}
export function requireThat(ok, message = 'You do not have access to this action.', status = 403) {
  if (!ok) throw new Problem(message, status)
}
export function check(ok, message) {
  requireThat(ok, message, 400)
}
export function field(value, max = 65) {
  check(
    typeof value === 'string' && value.trim().length && value.length <= max,
    'Check the length of the highlighted fields and try again.',
  )
  return value.trim()
}
export function addPerson(s, name) {
  const id = randomUUID()
  s.people[id] = {
    name,
    preferred: '',
    partner: null,
    generation: '',
    // A new profile has not answered for this Christmas.
    active: null,
    retired: false,
  }
  return id
}
// Older records kept some personal preferences on the roster as bans. Move
// them to the giver's own avoided names for this season, unless the giver has
// since asked for that person. Every load runs this before anything else reads
// the state. Nothing is logged, because the event list is visible to admins.
export function retireBans(s) {
  let found = false
  for (const [id, person] of Object.entries(s.people)) {
    if (!Object.hasOwn(person, 'bans')) continue
    const { want = [], avoid = [] } = s.choices?.[id] ?? {}
    const names = []
      .concat(person.bans)
      .filter(
        (r) =>
          typeof r === 'string' &&
          r !== id &&
          Object.hasOwn(s.people, r) &&
          !want.includes(r) &&
          !avoid.includes(r),
      )
    if (names.length) {
      s.choices ??= {}
      s.choices[id] = { ...s.choices[id], want, avoid: [...avoid, ...new Set(names)] }
    }
    delete person.bans
    found = true
  }
  for (const { people = {} } of Object.values(s.archives ?? {}))
    for (const person of Object.values(people))
      if (Object.hasOwn(person, 'bans')) {
        delete person.bans
        found = true
      }
  return found
}
export function record(s, action) {
  s.events.unshift({ year: s.year, action, time: Date.now() })
}

export function displayName(p) {
  return p.preferred ? p.preferred + p.name.replace(/^\S+/, '') : p.name
}
export function checkNames(s) {
  const names = new Map()
  for (const [id, p] of Object.entries(s.people)) {
    for (const label of [p.name, displayName(p)]) {
      const key = normalize(label)
      check(
        !names.has(key) || names.get(key) === id,
        'Add an initial so each full and preferred name identifies just one person.',
      )
      names.set(key, id)
    }
  }
}
export const normalize = (name) => name.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ')
export function updateProfile(person, input) {
  if (input.name !== undefined) person.name = field(input.name)
  if (input.preferred !== undefined)
    person.preferred = input.preferred === '' ? '' : field(input.preferred)
  if (site.households && input.household !== undefined)
    person.household = input.household === '' ? '' : field(input.household,50)
  if (site.generations && input.generation !== undefined) {
    check(
      ['', 'older', 'second'].includes(input.generation),
      'Choose an older or second generation, or leave it blank.',
    )
    person.generation = input.generation
  }
  if (input.retired !== undefined) {
    check(typeof input.retired === 'boolean', 'Check profile access.')
    person.retired = input.retired
    if (person.retired) {
      person.active = null
      delete person.recordedBy
    }
  }
  delete person.home
}
export function setPartner(s, id, target) {
  const p = s.people[id]
  if (!site.partners || target === undefined) return
  if (target !== '' && target !== null) {
    check(
      typeof target === 'string' && target !== id && Object.hasOwn(s.people, target),
      'Choose another person from the roster as partner.',
    )
    check(
      !s.people[target].partner || s.people[target].partner === id,
      'This person already has a partner. Clear that pairing first.',
    )
  }
  if (p.partner && s.people[p.partner]?.partner === id) s.people[p.partner].partner = null
  p.partner = target || null
  if (target) s.people[target].partner = id
}

export function responseOf(person) {
  if (person.active === true) return 'in'
  return person.active === false ? 'out' : 'pending'
}

// Store the actor against the individual reply, never against the household.
export function recordReply(s, actor, id, answer) {
  const person = s.people[id]
  person.active = answer
  if (actor.person === id) delete person.recordedBy
  else person.recordedBy = actor.person
  const change =
    answer === null ? 'cleared the reply' : answer ? 'recorded “I’m in”' : 'recorded “I’m out”'
  record(s, displayName(s.people[actor.person]) + ' ' + change + ' for ' + displayName(person))
}
