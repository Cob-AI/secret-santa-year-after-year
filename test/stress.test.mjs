import test from 'node:test'
import assert from 'node:assert/strict'
import { solve } from '../lib/draw.mjs'
import { replacement } from '../lib/checks.mjs'

// Only fictional identifiers. Check the output against the scenario directly,
// without relying on the application's validator or scoring function.
function validate(s, ids, picks, closed) {
  assert.ok(picks)
  assert.equal(Object.keys(picks).length, ids.length)
  assert.deepEqual(new Set(Object.values(picks)), new Set(ids))
  for (const giver of ids) {
    const to = picks[giver]
    assert.ok(to)
    assert.notEqual(to, giver)
    assert.notEqual(to, closed[giver])
    if (s.year === 2027 && s.people[giver].generation === 'older')
      assert.equal(to, s.people[giver].partner)
    else if (to === s.people[giver].partner) assert.ok(s.choices[giver].want.includes(to))
    assert.notEqual(to, s.history[s.year - 1]?.[giver])
    assert.notEqual(to, s.history[s.year - 2]?.[giver])
  }
}

const avoided = (s, picks) => Object.keys(picks).some((g) => s.choices[g].avoid.includes(picks[g]))
const changed = (picks, prior) => Object.keys(picks).filter((g) => picks[g] !== prior[g]).length

// A repair may use an avoided match only when doing without needs more changes.
function justified(s, out, prior, repaired, closed) {
  const strict = structuredClone(s)
  strict.people[out].active = false
  const forbid = (g, r) => closed[g] === r || s.choices[g].avoid.includes(r)
  const { picks } = solve(strict, prior, { forbid })
  return !picks || changed(picks, prior) > changed(repaired, prior)
}

test('10,000 fictional seasons and 10,000 possible single withdrawals respect every hard rule', () => {
  const all = Array.from({ length: 21 }, (_, i) => 'p' + i)
  let seasons = 0,
    withdrawals = 0
  for (let run = 0; run < 500; run++) {
    const s = { people: {}, choices: {}, history: {} }
    // One more closed pair per giver, known only to the solver options.
    const closed = Object.fromEntries(all.map((id, i) => [id, all[(i + 6 + (run % 4)) % 21]]))
    const options = { forbid: (g, r) => closed[g] === r }
    for (const [i, id] of all.entries()) {
      const partner = i === 18 ? null : i === 19 ? all[20] : i === 20 ? all[19] : all[i ^ 1]
      s.people[id] = { partner, generation: i < 6 ? 'older' : 'second' }
    }
    for (let y = 0; y < 20; y++) {
      s.year = 2027 + y
      const mask = (run + y) % 4
      const ids = all.filter((_, i) => i < 19 || (i === 19 ? mask & 1 : mask & 2))
      for (const [i, id] of all.entries()) {
        const p = s.people[id]
        p.active = ids.includes(id)
        const want = []
        if ((run + i + y) % 5 === 0 && p.partner) want.push(p.partner)
        if ((run + i) % 3 === 0) want.push(all[(i + 3 + (y % 6)) % 21], all[(i + 11) % 21])
        // Include competing wishes, occasional absences and changing exclusions.
        if (i === 1 || i === 2) want.push(all[0])
        const excluded = all[(i + 14 + (y % 3)) % 21]
        s.choices[id] = { want: [...new Set(want)], avoid: [excluded] }
      }
      const { picks } = solve(s, null, options)
      validate(s, ids, picks, closed)
      assert.ok(!avoided(s, picks))
      seasons++
      if (y === 19) {
        for (const out of ids) {
          const repaired = replacement(s, out, picks, options)
          validate(
            s,
            ids.filter((id) => id !== out),
            repaired,
            closed,
          )
          if (avoided(s, repaired)) assert.ok(justified(s, out, picks, repaired, closed))
          withdrawals++
        }
        assert.ok(ids.every((id) => s.people[id].active))
      }
      s.history[s.year] = picks
    }
  }
  assert.equal(seasons, 10000)
  assert.equal(withdrawals, 10000)
})
