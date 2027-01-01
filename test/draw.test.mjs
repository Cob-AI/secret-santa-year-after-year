import { test } from 'node:test'
import assert from 'node:assert/strict'
import { solve, verify, specialRule, spouseExchange } from '../lib/draw.mjs'

function season(n) {
  return {
    year: 2027,
    people: Object.fromEntries(
      Array.from({ length: n }, (_, i) => ['p' + i, { partner: null, active: true }]),
    ),
    choices: {},
    history: {},
  }
}
// Close pairs for one call only. Nothing is added to the season itself.
const closing = (pairs) => ({ forbid: (g, r) => !!pairs[g]?.includes(r) })
test('a requested partner exception is one-way and cannot override a recent pick', () => {
  const s = season(4)
  s.people.p0.partner = 'p1'
  s.people.p1.partner = 'p0'
  s.choices.p0 = { want: ['p1'], avoid: [] }
  const { picks } = solve(s)
  assert.equal(picks.p0, 'p1')
  assert.notEqual(picks.p1, 'p0')
  assert.equal(verify(s, picks).valid, true)
  assert.equal(verify(s, { ...picks, p1: 'p0' }).valid, false)
  const closed = closing({ p0: ['p1'] })
  assert.notEqual(solve(s, null, closed).picks.p0, 'p1')
  assert.equal(verify(s, picks, null, closed).valid, false)
  s.history[2025] = { p0: 'p1' }
  assert.notEqual(solve(s).picks.p0, 'p1')
  assert.equal(verify(s, picks).valid, false)
  s.history[2026] = { p0: 'p2' }
  s.choices.p0.avoid = ['p3']
  const last = solve(s).picks
  assert.equal(last.p0, 'p3')
  assert.equal(verify(s, last).avoided, 1)
  assert.equal(solve(s, null, closing({ p0: ['p3'] })).picks, null)
})

function permutations(xs) {
  return xs.length === 0
    ? [[]]
    : xs.flatMap((x) => permutations(xs.filter((v) => x !== v)).map((tail) => [x, ...tail]))
}
test('exhaustive independent ranking of all 720 outcomes for a six-person Christmas', () => {
  const s = season(6),
    ids = Object.keys(s.people)
  s.choices.p0 = { want: ['p2', 'p3'], avoid: [] }
  s.choices.p1 = { want: ['p2'], avoid: ['p4'] }
  for (let k = 1; k <= 5; k++) s.history[2027 - k] = { p4: ids[(4 + k) % 6] }
  s.history[2026].p3 = 'p0'
  s.history[2024].p5 = 'p2'
  s.history[2023].p0 = 'p3'
  const all = permutations(ids).filter(
    (p) => p.every((v, i) => v !== ids[i]) && p[3] !== 'p0' && !['p5', 'p0'].includes(p[4]),
  )
  const score = (p) =>
    [
      Number(p[1] === 'p4'),
      Number(!['p2', 'p3'].includes(p[0])) + Number(p[1] !== 'p2'),
      Number(p[4] === 'p1') + Number(p[5] === 'p2'),
      Number(p[4] === 'p2') + Number(p[0] === 'p3'),
      Number(p[4] === 'p3'),
    ].join('')
  const optimum = all.map(score).sort()[0]
  for (let i = 0; i < 20; i++) {
    const { picks } = solve(s)
    const result = ids.map((g) => picks[g])
    assert.ok(all.some((p) => p.join() === result.join()))
    assert.equal(score(result), optimum)
  }
})

test('avoids any past five pickups across twenty complete seasons when feasible', () => {
  const s = season(19)
  for (let i = 0; i < 18; i++) s.people['p' + i].partner = 'p' + (i ^ 1)
  const closed = closing({ p0: ['p8'] })
  for (let year = 2027; year <= 2046; year++) {
    s.year = year
    const { picks } = solve(s, null, closed)
    const report = verify(s, picks, null, closed)
    assert.equal(report.valid, true)
    assert.equal(report.count, 19)
    assert.deepEqual(report.repeats, [0, 0, 0])
    s.history[year] = picks
  }
})

test('a former reciprocal pair cannot be repaired by assigning the survivor to themselves', () => {
  const s = season(5)
  s.people.p1.active = false
  const prior = { p0: 'p1', p1: 'p0', p2: 'p3', p3: 'p4', p4: 'p2' }
  const { picks } = solve(s, prior)
  assert.equal(verify(s, picks).valid, true)
  assert.equal(Object.keys(picks).filter((g) => picks[g] !== prior[g]).length, 2)
})

test('a collective shortage blocks a draw even though every giver has an option', () => {
  const s = season(5)
  s.history[2026] = { p0: 'p1', p1: 'p2', p2: 'p0' }
  s.history[2025] = { p0: 'p2', p1: 'p0', p2: 'p1' }
  const result = solve(s)
  assert.equal(result.picks, null)
  assert.deepEqual(result.shortage, { givers: 3, recipients: 2 })
})

test('sharing a home does not restrict a child and parents, but partners are excluded', () => {
  const s = season(4)
  s.people.p0.partner = 'p1'
  s.people.p1.partner = 'p0'
  for (const id of ['p0', 'p1', 'p2']) s.people[id].home = 'shared'
  for (const expected of [
    { p0: 'p2', p2: 'p0', p1: 'p3', p3: 'p1' },
    { p1: 'p2', p2: 'p1', p0: 'p3', p3: 'p0' },
  ])
    assert.equal(verify(s, expected).valid, true)
  assert.equal(verify(s, { p0: 'p1', p1: 'p0', p2: 'p3', p3: 'p2' }).valid, false)
  assert.ok(solve(s).picks)
})

function threeCouples() {
  const s = season(10)
  for (let i = 0; i < 6; i++)
    Object.assign(s.people['p' + i], { generation: 'older', partner: 'p' + (i ^ 1) })
  s.people.p6.partner = 'p7'
  s.people.p7.partner = 'p6'
  return s
}
test('only in 2027 do all three grandparent couples exchange directly, despite other wishes', () => {
  const s = threeCouples()
  s.choices.p0 = { want: ['p6'], avoid: [] }
  s.choices.p6 = { want: ['p1'], avoid: [] }
  const expected = {
    p0: 'p1',
    p1: 'p0',
    p2: 'p3',
    p3: 'p2',
    p4: 'p5',
    p5: 'p4',
    p6: 'p8',
    p7: 'p9',
    p8: 'p6',
    p9: 'p7',
  }
  assert.ok(verify(s, expected).valid)
  for (let i = 0; i < 20; i++) {
    const picks = solve(s).picks
    for (const id of ['p0', 'p1', 'p2', 'p3', 'p4', 'p5']) assert.equal(picks[id], expected[id])
    assert.notEqual(picks.p6, 'p7')
    assert.notEqual(picks.p7, 'p6')
    assert.ok(verify(s, picks).valid)
  }
  assert.equal(verify(s, { ...expected, p0: 'p6', p8: 'p1' }).valid, false)
  s.year = 2028
  assert.equal(verify(s, expected).valid, false)
  assert.equal(solve(s).picks.p0, 'p6')
})

test('the grandparent announcement and the matching exception exist only for 2027', () => {
  const s = threeCouples()
  assert.equal(specialRule(2027).year, 2027)
  assert.equal(specialRule(2027).title, 'Grandparent generation gift exchange')
  assert.equal(spouseExchange(s, 'p0'), 'p1')
  for (const year of [2025, 2026, 2028, 2029, 2037]) {
    s.year = year
    assert.equal(specialRule(year), null)
    assert.equal(spouseExchange(s, 'p0'), null)
  }
})

test('2027 diagnostics count the three planned exchanges separately and block a hard conflict', async () => {
  const { inspect } = await import('../lib/checks.mjs')
  const s = threeCouples()
  s.archives = {}
  const original = solve(s).picks
  const report = inspect(s)
  assert.equal(report.spousePairs, 3)
  assert.equal(report.forced, 0)
  for (const year of [2025, 2026]) {
    const conflict = structuredClone(s)
    conflict.history[year] = { p1: 'p0' }
    assert.equal(solve(conflict).picks, null)
    assert.equal(verify(conflict, original).valid, false)
    assert.equal(inspect(conflict).spouseConflict, true)
  }
  // A personal avoid is a preference, so the planned exchange still goes ahead.
  s.choices.p1 = { want: [], avoid: ['p0'] }
  assert.equal(solve(s).picks.p1, 'p0')
  assert.equal(verify(s, original).valid, true)
  assert.equal(inspect(s).report.avoided, 1)
})

test('one missing spouse leaves the other in the regular pool without disturbing the remaining couples', async () => {
  const { replacement } = await import('../lib/checks.mjs')
  const s = threeCouples()
  const prior = solve(s).picks
  const repaired = replacement(s, 'p1', prior)
  s.people.p1.active = false
  for (const picks of [solve(s).picks, repaired]) {
    assert.equal(verify(s, picks).valid, true)
    assert.equal(picks.p1, undefined)
    assert.ok(['p6', 'p7', 'p8', 'p9'].includes(picks.p0))
    assert.equal(picks.p2, 'p3')
    assert.equal(picks.p3, 'p2')
    assert.equal(picks.p4, 'p5')
    assert.equal(picks.p5, 'p4')
  }
})

test('ranking is optional and cannot override exclusions, two recent years, or more granted wishes', () => {
  const s = season(6)
  s.choices.p0 = { want: ['p1', 'p2', 'p3', 'p4', 'p5'], avoid: [] }
  // Without ranking the only preference among these names is to avoid older repeats.
  s.history[2024] = { p0: 'p1' }
  s.history[2023] = { p0: 'p2' }
  s.history[2022] = { p0: 'p3' }
  for (let i = 0; i < 10; i++) assert.ok(['p4', 'p5'].includes(solve(s).picks.p0))
  s.choices.p0.ranked = true
  assert.equal(solve(s).picks.p0, 'p1')
  s.choices.p4 = { want: ['p1'], avoid: [] }
  const most = solve(s).picks
  assert.equal(most.p4, 'p1')
  assert.equal(most.p0, 'p2')
  s.history[2026] = { p0: 'p2' }
  s.history[2025] = { p0: 'p3' }
  assert.equal(solve(s, null, closing({ p0: ['p4'] })).picks.p0, 'p5')
  const fixed = solve(s).picks
  assert.equal(fixed.p0, 'p4')
  s.choices.p0.want.reverse()
  assert.deepEqual(solve(s, fixed).picks, fixed)
})

test('ranked steps count only the names this giver is allowed to draw', () => {
  // p5 must go to p2, so p0 and p1 share p3 and p4. Counting p6 for p0 would
  // tie the two outcomes, and the older repeat would then keep p1 from p3.
  const contest = () => {
    const s = season(8)
    s.choices = {
      p0: { want: ['p3', 'p6', 'p4'], avoid: [], ranked: true },
      p1: { want: ['p3', 'p5', 'p4'], avoid: [], ranked: true },
      p2: { want: ['p5'], avoid: [] },
    }
    s.history[2024] = { p1: 'p3' }
    return s
  }
  const marry = (s) => {
    Object.assign(s.people.p6, { generation: 'older', partner: 'p7' })
    Object.assign(s.people.p7, { generation: 'older', partner: 'p6' })
  }
  const closed = {
    absent: (s) => (s.people.p6.active = false),
    forbidden: () => closing({ p0: ['p6'] }),
    excluded: (s) => (s.choices.p0.avoid = ['p6']),
    recent: (s) => (s.history[2026] = { p0: 'p6' }),
    spouse: marry,
  }
  for (const [reason, close] of Object.entries(closed)) {
    const s = contest()
    const change = close(s),
      options = reason === 'forbidden' ? change : {}
    const { picks } = solve(s, null, options)
    assert.equal(verify(s, picks, null, options).valid, true, reason)
    assert.deepEqual([picks.p0, picks.p1, picks.p2], ['p4', 'p3', 'p5'], reason)
  }
  // An allowed name still counts when someone else receives it.
  const taken = contest()
  taken.choices.p7 = { want: ['p6'], avoid: [] }
  const { picks } = solve(taken)
  assert.deepEqual([picks.p0, picks.p1, picks.p2, picks.p7], ['p3', 'p4', 'p5', 'p6'])
  // The same couple rejoins the regular draw a year later.
  const later = contest()
  marry(later)
  later.year = 2028
  assert.equal(solve(later).picks.p0, 'p6')
})

test('ranked ties agree with an independent comparison of every valid six-person draw', () => {
  const s = season(7)
  s.people.p6.active = false
  s.choices = {
    p0: { want: ['p1', 'p4', 'p2'], avoid: ['p3'], ranked: true },
    p1: { want: ['p4', 'p5', 'p0'], avoid: [], ranked: true },
    p2: { want: ['p4', 'p5'], avoid: [] },
    p3: { want: ['p6', 'p1', 'p0', 'p2'], avoid: [], ranked: true },
    p4: { want: ['p0'], avoid: ['p5'] },
  }
  s.history[2026] = { p0: 'p4' }
  s.history[2025] = { p1: 'p4' }
  s.history[2024] = { p3: 'p1' }
  s.history[2023] = { p2: 'p4' }
  s.history[2022] = { p5: 'p0' }
  const ids = Object.keys(s.people).slice(0, 6)
  // Written out by hand from the fixture, independently of the solver.
  const closed = { p0: ['p4'], p1: ['p4'], p3: ['p6'] }
  const score = (seq) => {
    let misses = 0,
      steps = 0
    for (const [i, g] of ids.entries()) {
      const choice = s.choices[g]
      if (!choice) continue
      const position = choice.want.filter((r) => !closed[g]?.includes(r)).indexOf(seq[i])
      if (position < 0) misses++
      else if (choice.ranked) steps += position
    }
    return [
      Number(seq[0] === 'p3') + Number(seq[4] === 'p5'),
      misses,
      steps,
      Number(seq[3] === 'p1'),
      Number(seq[2] === 'p4'),
      Number(seq[5] === 'p0'),
    ]
  }
  const valid = permutations(ids).filter((p) =>
    p.every((v, i) => v !== ids[i] && !closed[ids[i]]?.includes(v)),
  )
  const best = valid.map(score).sort((a, b) => a.reduce((cmp, v, i) => cmp || v - b[i], 0))[0]
  for (let i = 0; i < 32; i++) {
    const { picks, quality } = solve(s)
    assert.equal(verify(s, picks).valid, true)
    assert.deepEqual(score(ids.map((g) => picks[g])), best)
    assert.deepEqual(quality, [0, ...best.slice(0, 3)])
  }
})
