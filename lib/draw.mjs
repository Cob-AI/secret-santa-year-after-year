import { site } from './config.mjs'
import { randomInt } from 'node:crypto'

export const roster = (s) => Object.keys(s.people).filter((id) => s.people[id].active === true)
// The same switch drives the profile announcement and matching.
const themes = {
  'older-partners': ['Grandparent generation gift exchange', 'If both spouses in the grandparent generation join, they draw each other. If only one joins, the usual rules apply. A redraw keeps these pairs whenever possible.'],
  partners: ['Partner exchange', 'Partners draw each other when both take part.'],
  'same-household': ['Household exchange', 'This year everyone draws within their household.'],
  'same-generation': ['Generation exchange', 'This year everyone draws within their generation.'],
}
export function specialRule(year) {
  if(site.special?.year !== year) return null
  const [title,text]=themes[site.special.type]
  return {year,title,text}
}
export function spouseExchange(s,id) {
  if(site.special?.year!==s.year || !['partners','older-partners'].includes(site.special.type)) return null
  const p=s.people[id], partner=s.people[p?.partner]
  if(!p?.active || !partner?.active || partner.partner!==id || p.excusedFromPair || partner.excusedFromPair) return null
  if(site.special.type==='older-partners' && (p.generation!=='older'||partner.generation!=='older')) return null
  return p.partner
}
const home = person => person?.household?.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()
function groupPermits(s,g,r){
  const a=s.people[g],b=s.people[r]
  const theme=site.special?.year===s.year ? site.special.type : null
  if(theme==='same-household' && (!home(a)||home(a)!==home(b))) return false
  if(theme==='same-generation' && (!a.generation||a.generation!==b.generation)) return false
  if(site.households==='avoid' && home(a) && home(a)===home(b))
    return !!(site.partners && a.partner===r && s.choices[g]?.want.includes(r))
  return true
}
function shuffle(values) {
  const result = [...values]
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}
const unrestricted = () => false
// Marks a redraw's working copy with a function: may g keep drawing their
// spouse r? Saving drops both, so it can't come from a request or a saved draw.
export const mayKeep = Symbol('mayKeep')
// The hard rules on whether g may draw r. Ranked positions use the same
// answer, so an unavailable name never pushes a later wish down.
function eligible(s, g, r, forbid) {
  const { want = [] } = s.choices[g] || {}
  const giver = s.people[g],
    receiver = s.people[r]
  if (g === r || receiver?.active !== true || !groupPermits(s,g,r) || forbid(g, r)) return false
  for (let i = 1; i <= 2; i++) if (s.history[s.year - i]?.[g] === r) return false
  // A couple who draw each other are closed to everyone else.
  const required = spouseExchange(s, g)
  if (required || spouseExchange(s, r)) return r === required
  return !site.partners || want.includes(r) || (giver.partner !== r && receiver.partner !== g) || !!s[mayKeep]?.(g, r)
}
// What one pick adds to each objective, most important first. Preserve released
// assignments, then use as few avoided matches as possible, then maximize
// people who receive a wish. Within that tie, minimize total steps below ranked
// first choices. An unranked list treats every preferred name as a first choice.
// Repeats from three to five years ago come last.
function penalties(s, g, r, prior, wishes) {
  const { avoid = [], ranked } = s.choices[g] || {}
  const position = wishes.indexOf(r)
  return [
    Number(prior !== null && prior[g] !== r),
    Number(avoid.includes(r)),
    Number(wishes.length > 0 && position < 0),
    ranked ? Math.max(0, position) : 0,
    ...[3, 4, 5].map((i) => Number(s.history[s.year - i]?.[g] === r)),
  ]
}

// Shortest augmenting paths for the assignment problem. Index zero is a
// sentinel. An exhausted path proves that k givers share fewer than k options.
// Prices share the numeric type of zero, except Infinity for a closed pair.
function assign(rows, cols, price, zero) {
  const n = rows.length
  const zeros = (value = 0) => new Array(n + 1).fill(value)
  // u and v are row/column potentials. via links a column to its
  // predecessor while owner holds the matched row.
  const u = zeros(zero),
    v = zeros(zero),
    owner = zeros(),
    via = zeros()
  for (let i = 1; i <= n; i++) {
    owner[0] = i
    let j = 0
    const distance = zeros(Infinity),
      seen = zeros()
    do {
      seen[j] = 1
      const g = owner[j]
      let next = 0,
        step = Infinity
      for (let k = 1; k <= n; k++)
        if (!seen[k]) {
          const p = price[g - 1][k - 1],
            d = p === Infinity ? p : p - u[g] - v[k]
          if (d < distance[k]) {
            distance[k] = d
            via[k] = j
          }
          if (distance[k] < step) {
            next = k
            step = distance[k]
          }
        }
      if (step === Infinity) {
        const count = seen.reduce((a, b) => a + b, 0)
        return { picks: null, shortage: { givers: count, recipients: count - 1 } }
      }
      for (let k = 0; k <= n; k++) {
        if (seen[k]) {
          u[owner[k]] += step
          v[k] -= step
        } else if (distance[k] !== Infinity) distance[k] -= step
      }
      j = next
    } while (owner[j])
    do {
      const prev = via[j]
      owner[j] = owner[prev]
      j = prev
    } while (j)
  }
  return { picks: Object.fromEntries(cols.map((r, j) => [rows[owner[j + 1] - 1], r])) }
}

// allowed is the Set of givers whose prior pick may change. full closes every
// prior pick. Neither affects wishes, so quality is comparable between them:
// [changed, avoided, wishes missed, ranked steps], where lower is better.
// forbid(g, r) closes more pairs for a rehearsal or diagnostic. It is a
// function, so it can never come from a request or a saved draw.
// wishRules is the season that decides which wishes count. Sharing one keeps
// quality comparable between redraws that excuse different couples.
export function solve(
  s,
  prior = null,
  { allowed = null, full = false, forbid = unrestricted, wishRules = s } = {},
) {
  const ids = roster(s)
  if (!ids.length) return { picks: null, empty: true }
  const wishes = Object.fromEntries(
    ids.map((g) => {
      const { want = [], avoid = [] } = s.choices[g] || {}
      return [g, want.filter((r) => eligible(wishRules, g, r, forbid) && !avoid.includes(r))]
    }),
  )
  // The entire family's ranking penalties must weigh less than one
  // additional wish.
  const rankSpan = ids.reduce(
    (total, g) => total + (s.choices[g]?.ranked ? Math.max(0, wishes[g].length - 1) : 0),
    1,
  )
  // Each span exceeds the family's total for its objective. Larger families
  // need BigInt to keep every objective exact.
  const base = ids.length + 1,
    spans = [base, base, base, rankSpan, base, base, base]
  const unit = spans.reduce((a, b) => a * b, base) <= Number.MAX_SAFE_INTEGER ? Number : BigInt
  const weights = spans.map(unit)
  const cost = (g, r) => {
    const closed = prior?.[g] === r ? full : allowed && !allowed.has(g)
    if (closed || !eligible(s, g, r, forbid)) return Infinity
    return penalties(s, g, r, prior, wishes[g]).reduce(
      (value, x, i) => value * weights[i] + unit(x),
      unit(0),
    )
  }
  const rows = shuffle(ids),
    cols = shuffle(ids)
  const result = assign(
    rows,
    cols,
    rows.map((g) => cols.map((r) => cost(g, r))),
    unit(0),
  )
  if (!result.picks) return result
  const quality = [0, 0, 0, 0]
  for (const g of ids) {
    const added = penalties(s, g, result.picks[g], prior, wishes[g])
    quality.forEach((_, i) => (quality[i] += added[i]))
  }
  return { picks: result.picks, quality }
}

// Validate from the recorded rules independently of the optimizer and costs.
export function verify(
  s,
  picks,
  prior = null,
  { allowed = null, full = false, forbid = unrestricted } = {},
) {
  const ids = roster(s),
    receivers = new Set()
  const bad = { valid: false }
  if (!ids.length || !picks || Object.keys(picks).length !== ids.length) return bad
  let requested = 0,
    granted = 0,
    avoided = 0
  const repeats = [0, 0, 0]
  for (const g of ids) {
    const r = picks[g],
      prefs = s.choices[g]
    if (!ids.includes(r) || r === g || receivers.has(r)) return bad
    receivers.add(r)
    if (allowed && !allowed.has(g) && prior?.[g] !== r) return bad
    if (full && prior?.[g] === r) return bad
    const wanted = prefs?.want.includes(r)
    if (!groupPermits(s,g,r) || forbid(g, r)) return bad
    const spouse = spouseExchange(s, g)
    if (spouse) {
      if (r !== spouse || picks[r] !== g) return bad
    } else if (
      site.partners && (s.people[g].partner === r || s.people[r].partner === g) &&
      !wanted &&
      !s[mayKeep]?.(g, r)
    )
      return bad
    if (prefs?.want.length) requested++
    if (prefs?.avoid.includes(r)) avoided++
    else if (wanted) granted++
    for (let i = 1; i <= 5; i++)
      if (s.history[s.year - i]?.[g] === r) {
        if (i <= 2) return bad
        repeats[i - 3]++
      }
  }
  return { valid: true, count: receivers.size, requested, granted, avoided, repeats }
}
