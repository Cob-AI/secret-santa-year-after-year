import { test } from 'node:test'
import assert from 'node:assert/strict'
import { solve, verify } from '../lib/draw.mjs'
import { inspect, simulate } from '../lib/checks.mjs'

function season(n) {
  return {
    year: 2028,
    people: Object.fromEntries(
      Array.from({ length: n }, (_, i) => ['p' + i, { partner: null, active: true }]),
    ),
    choices: {},
    history: {},
    archives: { 2026: { picks: null }, 2027: { picks: null } },
  }
}
// Close pairs for one call only. Nothing is added to the season itself.
const closing = (pairs) => ({ forbid: (g, r) => !!pairs[g]?.includes(r) })
const cycle = (n) =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => ['p' + i, 'p' + ((i + 1) % n)]))

function permutations(xs) {
  return xs.length === 0
    ? [[]]
    : xs.flatMap((x) => permutations(xs.filter((v) => x !== v)).map((tail) => [x, ...tail]))
}

test('an avoided match is used only when no other draw is possible', () => {
  const s = season(6)
  s.choices.p0 = { want: [], avoid: ['p1', 'p2'] }
  const pairs = { p0: ['p4', 'p5'] },
    options = closing(pairs)
  // Avoiding a match outweighs any number of granted wishes.
  for (const id of ['p1', 'p2', 'p4', 'p5']) s.choices[id] = { want: ['p3'], avoid: [] }
  for (let i = 0; i < 10; i++) {
    const { picks, quality } = solve(s, null, options)
    assert.equal(picks.p0, 'p3')
    assert.deepEqual(quality, [0, 0, 4, 0])
  }
  s.choices = { p0: s.choices.p0 }
  pairs.p0.push('p3')
  const { picks, quality } = solve(s, null, options)
  assert.ok(['p1', 'p2'].includes(picks.p0))
  assert.deepEqual(quality, [0, 1, 0, 0])
  assert.equal(verify(s, picks, null, options).valid, true)
  const health = inspect(s, true, 2, options.forbid)
  assert.equal(health.forced, 0)
  assert.equal(health.report.avoided, 1)
  assert.equal(health.state, 'advisory')
  pairs.p0.push('p1', 'p2')
  assert.equal(inspect(s, true, 2, options.forbid).state, 'blocked')
})

test('a blocked draw suggests only rules that still exist', () => {
  const s = season(3)
  s.history = { 2027: { p0: 'p1' }, 2026: { p0: 'p2' } }
  assert.deepEqual(inspect(s).remedies, ['history'])
})

test('rehearsal limits apply to forced picks and leave the season unchanged', () => {
  const s = season(5)
  Object.values(s.people).forEach((p, i) => (p.generation = i < 2 ? 'older' : 'second'))
  s.history[2025] = { p0: 'p1' }
  const before = structuredClone(s)
  const options = { out: [], years: 2, strict: false, sameGeneration: true }
  const { health } = simulate(s, options)
  assert.equal(health.state, 'advisory')
  // The two older people have only each other. The other three can go either way.
  assert.equal(health.forced, 2)
  assert.equal(simulate(s, { ...options, years: 3 }).health.state, 'blocked')
  assert.notEqual(simulate(s, { ...options, sameGeneration: false }).health.state, 'blocked')
  assert.deepEqual(s, before)
})

test('a repair changes only permitted givers and puts fewer changes before an avoided match', () => {
  const s = season(5),
    prior = cycle(5)
  s.people.p1.active = false
  s.choices.p0 = { want: [], avoid: ['p2'] }
  const only = { allowed: new Set(['p0']) }
  const short = { p0: 'p2', p2: 'p3', p3: 'p4', p4: 'p0' }
  for (const options of [{}, only]) {
    const { picks, quality } = solve(s, prior, options)
    assert.deepEqual(picks, short)
    assert.deepEqual(quality, [1, 1, 0, 0])
  }
  s.history[2027] = { p0: 'p2' }
  assert.equal(solve(s, prior, only).picks, null)
  const both = { allowed: new Set(['p0', 'p3']) }
  const { picks, quality } = solve(s, prior, both)
  assert.deepEqual(picks, { p0: 'p4', p2: 'p3', p3: 'p2', p4: 'p0' })
  assert.deepEqual(quality, [2, 0, 0, 0])
  assert.equal(verify(s, picks, prior, both).valid, true)
  assert.equal(verify(s, picks, prior, only).valid, false)
  // Someone who comes back restores every original pick.
  s.people.p1.active = true
  s.history = {}
  assert.deepEqual(solve(s, prior, { allowed: new Set() }).picks, prior)
  // A giver without a prior pick needs permission too.
  const { p0, ...rest } = prior
  assert.equal(solve(s, rest, { allowed: new Set() }).picks, null)
  assert.equal(solve(s, rest, only).picks.p0, p0)
})

test('a full redraw changes everyone and is impossible while a couple must draw each other', () => {
  const s = season(6)
  Object.assign(s.people.p0, { generation: 'older', partner: 'p1' })
  Object.assign(s.people.p1, { generation: 'older', partner: 'p0' })
  s.year = 2027
  const prior = solve(s).picks
  assert.equal(prior.p0, 'p1')
  assert.equal(solve(s, prior, { full: true }).picks, null)
  assert.equal(verify(s, prior, prior, { full: true }).valid, false)
  assert.deepEqual(solve(s, prior).picks, prior)
  s.year = 2028
  const { picks, quality } = solve(s, prior, { full: true })
  assert.ok(Object.keys(prior).every((g) => picks[g] !== prior[g]))
  assert.equal(quality[0], 6)
  assert.equal(verify(s, picks, prior, { full: true }).valid, true)
})

test('repairs agree with an independent ranking of every possible outcome', () => {
  let seed = 7,
    solved = 0,
    impossible = 0
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n
  for (let run = 0; run < 200; run++) {
    const s = season(6),
      all = Object.keys(s.people)
    s.people.p0.partner = 'p1'
    s.people.p1.partner = 'p0'
    s.history[2027] = {}
    const pairs = {},
      { forbid } = closing(pairs)
    for (const id of all) {
      const others = permutations(all.filter((x) => x !== id))[random(120)]
      if (random(3) === 0) pairs[id] = [others[random(5)]]
      if (random(3) === 0) s.history[2027][id] = others[random(5)]
      s.choices[id] = {
        want: others.slice(0, random(4)),
        avoid: others.slice(3, 3 + random(3)),
        ranked: random(2) === 0,
      }
    }
    const prior = solve(s, null, { forbid }).picks
    if (!prior) continue
    s.people.p5.active = false
    const ids = all.slice(0, 5)
    const open = (g, r) =>
      r !== 'p5' &&
      r !== g &&
      !pairs[g]?.includes(r) &&
      s.history[2027][g] !== r &&
      (s.people[g].partner !== r || s.choices[g].want.includes(r))
    const score = (seq) => {
      const total = [0, 0, 0, 0]
      ids.forEach((g, i) => {
        const { want, avoid, ranked } = s.choices[g]
        const wishes = want.filter((r) => open(g, r)),
          position = wishes.indexOf(seq[i])
        if (seq[i] !== prior[g]) total[0]++
        if (avoid.includes(seq[i])) total[1]++
        if (wishes.length && position < 0) total[2]++
        if (ranked && position > 0) total[3] += position
      })
      return total
    }
    const valid = permutations(ids).filter((seq) => seq.every((r, i) => open(ids[i], r)))
    const allowed = new Set(ids.filter((g) => prior[g] === 'p5' || random(2) === 0))
    const cases = [
      [{ forbid }, () => true],
      [{ forbid, allowed }, (g, r) => allowed.has(g) || prior[g] === r],
      [{ forbid, full: true }, (g, r) => prior[g] !== r],
    ]
    for (const [options, permitted] of cases) {
      const best = valid
        .filter((seq) => seq.every((r, i) => permitted(ids[i], r)))
        .map(score)
        .sort((a, b) => a.reduce((cmp, v, i) => cmp || v - b[i], 0))[0]
      const { picks, quality } = solve(s, prior, options)
      if (!best) {
        assert.equal(picks, null)
        impossible++
        continue
      }
      assert.deepEqual(quality, best)
      assert.deepEqual(score(ids.map((g) => picks[g])), best)
      assert.equal(verify(s, picks, prior, options).valid, true)
      solved++
    }
  }
  assert.ok(solved > 0 && impossible > 0)
})

test('a family too large for ordinary number precision still gets the exact optimum', () => {
  const s = season(150),
    ids = Object.keys(s.people)
  // Everyone ranks everyone in the same order. Moving each giver one place
  // down that order is the only draw with the fewest steps.
  for (const g of ids) s.choices[g] = { want: ids.filter((r) => r !== g), avoid: [], ranked: true }
  const { picks, quality } = solve(s)
  assert.deepEqual(picks, cycle(150))
  assert.deepEqual(quality, [0, 0, 0, (149 * 148) / 2])
  const redraw = solve(s, picks, { full: true })
  assert.equal(redraw.quality[0], 150)
  assert.equal(verify(s, redraw.picks, picks, { full: true }).valid, true)
})
