import { solve, verify, roster, spouseExchange } from './draw.mjs'
import { check } from './common.mjs'

function remedies(s) {
  const result = []
  const experiments = {
    household: (copy) => {
      for (const p of Object.values(copy.people)) p.household = ''
    },
    partner: (copy) =>
      Object.values(copy.people).forEach((p) => {
        p.partner = null
      }),
    history: (copy) => {
      copy.history = {}
    },
    roster: (copy) =>
      Object.values(copy.people).forEach((p) => {
        p.active = !p.retired && p.active !== false
      }),
  }
  for (const [name, alter] of Object.entries(experiments)) {
    const copy = structuredClone(s)
    alter(copy)
    if (solve(copy).picks) result.push(name)
  }
  return result
}
export function inspect(s, trial = false, years = 2, forbid = () => false) {
  return checkDraw(s, { trial, years, forbid, details: true })
}

// Live checks stop at the first verified solution. Only offline analysis
// needs the additional searches for forced matches and preference totals.
export function drawStatus(s) {
  return checkDraw(s, { years: 2, forbid: () => false, details: false })
}

function checkDraw(s, { trial, years, forbid, details }) {
  const ids = roster(s)
  let missing = 0
  for (const id of ids)
    for (let gap = 1; gap <= years; gap++) {
      const year = s.year - gap,
        archived = s.archives[year]
      if (archived && (!archived.picks || !archived.people[id]?.active)) continue
      if (!s.history[year]?.[id]) missing++
    }
  const fixed = ids.filter((id) => spouseExchange(s, id))
  const { picks, shortage } = solve(s, null, { forbid })
  if (!picks) {
    const spouseConflict = fixed.some((id) => {
      const spouse = s.people[id].partner
      return forbid(id, spouse) || [1, 2].some((gap) => s.history[s.year - gap]?.[id] === spouse)
    })
    return {
      state: 'blocked',
      shortage,
      missing,
      years,
      spouseConflict,
      remedies: trial ? [] : remedies(s),
    }
  }
  const report = verify(s, picks, null, { forbid })
  check(report.valid, 'The independent check found an invalid draw. Release is blocked.')
  if (!details) return { state: missing ? 'incomplete' : 'feasible' }
  const without = (id) => (g, r) => forbid(g, r) || (g === id && r === picks[id])
  const forced = ids.filter(
    (id) => !fixed.includes(id) && !solve(s, null, { forbid: without(id) }).picks,
  ).length
  const advisory =
    forced > 0 ||
    report.avoided > 0 ||
    report.granted < report.requested ||
    report.repeats.some((x) => x > 0)
  return {
    state: missing ? 'incomplete' : advisory ? 'advisory' : 'ready',
    forced,
    spousePairs: fixed.length / 2,
    missing,
    years,
    report,
  }
}

export function simulate(s, { out, years, strict, sameGeneration }) {
  const trial = structuredClone(s)
  check(
    Array.isArray(out) && out.every((p) => typeof p === 'string' && Object.hasOwn(s.people, p)),
    'Select participants from the roster.',
  )
  check([2, 3, 4, 5].includes(years), 'Choose a repeat window from two to five years.')
  for (const [id, p] of Object.entries(trial.people)) {
    if (out.includes(id)) p.active = false
    if (sameGeneration && p.active)
      check(
        p.generation,
        'Set a generation for everyone taking part in this rehearsal. Check each profile in Roster.',
      )
    if (strict && trial.choices[id]) {
      trial.choices[id].want = trial.choices[id].want.filter((r) => p.partner !== r)
    }
  }
  // These limits exist only while this rehearsal runs.
  const forbid = (g, r) => {
    if (sameGeneration && trial.people[g].generation !== trial.people[r].generation) return true
    for (let i = 3; i <= years; i++) if (s.history[s.year - i]?.[g] === r) return true
    return false
  }
  return { health: inspect(trial, true, years, forbid) }
}

// Each possible single withdrawal has its own smaller roster. Use the same
// solver as a real repair, without storing replacement picks or changing state.
export function replacement(s, out, prior, options) {
  const smaller = { ...s, people: { ...s.people, [out]: { ...s.people[out], active: false } } }
  const { picks } = solve(smaller, prior, options)
  if (!picks) return null
  check(
    verify(smaller, picks, prior, options).valid,
    'The independent check failed for a replacement. Review the roster before proceeding.',
  )
  return picks
}

export function checkWithdrawals(s, prior) {
  const ids = roster(s)
  const blocked = ids.filter((id) => !replacement(s, id, prior)).length
  return { checked: ids.length, blocked }
}
