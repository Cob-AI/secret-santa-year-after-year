import { randomInt } from 'node:crypto'
import { solve, verify, roster, spouseExchange, mayKeep } from './draw.mjs'

// A plan lists the couples a redraw excuses from the season's special rule.
// Everything here reads the season without changing it.
const couples = (s) =>
  roster(s)
    .map((id) => [id, spouseExchange(s, id)])
    .filter(([a, b]) => b && a < b)
const together = (prior, [a, b]) => prior[a] === b && prior[b] === a
const subsets = (list, size) =>
  size === 0
    ? [[]]
    : list.flatMap((x, i) => subsets(list.slice(i + 1), size - 1).map((rest) => [x, ...rest]))

// Outside the older generation, an excused couple follows the usual rules. Either
// of them may keep the other, but can't newly draw them unless they asked to.
export function excuse(s, prior, plan) {
  if (!plan.length) return s
  const excused = plan.flat(),
    people = { ...s.people }
  for (const id of excused) people[id] = { ...s.people[id], generation: '', excusedFromPair: true }
  return { ...s, people, [mayKeep]: (g, r) => excused.includes(g) && prior[g] === r }
}

// Every plan that excuses the fewest couples, supposing anyone else may change.
// Couples the earlier draw already separated stay excused. A full redraw has to
// separate the ones it finds together. No plans means no valid draw exists.
export function exceptions(s, prior, full = false) {
  const all = couples(s)
  const excused = all.filter((couple) =>
    full ? couple.some((id, i) => prior[id] === couple[1 - i]) : !together(prior, couple),
  )
  const bound = all.filter((couple) => !excused.includes(couple))
  for (let size = 0; size <= bound.length; size++) {
    const plans = subsets(bound, size)
      .map((more) => [...excused, ...more])
      .filter((plan) => solve(excuse(s, prior, plan), prior, { full }).picks)
    if (plans.length) return plans
  }
  return []
}

// Who has to change, and who could. Only the rules decide this. Preferences,
// replies and the cheapest result never make a change compulsory.
export function requirements(s, prior) {
  const ids = roster(s),
    plans = exceptions(s, prior)
  const displaced = ids.filter((id) => !ids.includes(prior[id]))
  const others = ids.filter((id) => !displaced.includes(id))
  if (!plans.length) {
    const paired = couples(s)
      .filter((couple) => together(prior, couple))
      .flat()
    const invited = others.filter((id) => !paired.includes(id))
    return { exceptions: plans, displaced, mandatory: displaced, invited }
  }
  const works = (options) =>
    plans.some((plan) => solve(excuse(s, prior, plan), prior, options).picks)
  const canKeep = (id) => works({ allowed: new Set(ids.filter((other) => other !== id)) })
  const canChange = (id) => works({ forbid: (g, r) => g === id && prior[g] === r })
  const forced = others.filter((id) => !canKeep(id))
  return {
    exceptions: plans,
    displaced,
    mandatory: ids.filter((id) => displaced.includes(id) || forced.includes(id)),
    invited: others.filter((id) => !forced.includes(id) && canChange(id)),
  }
}

function compare(a, b) {
  const i = a.findIndex((x, j) => x !== b[j])
  return i < 0 ? 0 : a[i] - b[i]
}
// The best verified result across the plans. Wishes are judged by the same
// rules under each plan, so quality is comparable. Equal plans are left to chance.
export function bestDraw(s, prior, plans, options) {
  const wishRules = excuse(s, prior, plans.flat())
  let best = []
  for (const plan of plans) {
    const rules = excuse(s, prior, plan)
    const { picks, quality } = solve(rules, prior, { ...options, wishRules })
    const report = verify(rules, picks, prior, options)
    if (!report.valid) continue
    const found = { picks, quality, plan, score: [...quality, ...report.repeats] }
    const order = best.length ? compare(found.score, best[0].score) : -1
    if (order < 0) best = [found]
    else if (order === 0) best.push(found)
  }
  return best.length ? best[randomInt(best.length)] : null
}
