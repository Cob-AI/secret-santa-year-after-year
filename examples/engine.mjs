// Run from the repository root with node examples/engine.mjs.
// All records are fictional IDs. This code runs on the trusted side.
import assert from 'node:assert/strict'
import { solve, verify } from '../lib/draw.mjs'
import { requirements, bestDraw } from '../lib/redraw-plan.mjs'

const prior = { a: 'b', b: 'c', c: 'd', d: 'e', e: 'a' }
const group = {
  year: 2030,
  people: Object.fromEntries(Object.keys(prior).map(id => [id, { active: true }])),
  choices: Object.fromEntries(Object.entries(prior).map(([id,to]) => [id, { want: [to], avoid: [] }])),
  history: { 2029: { a: 'c' } },
}
const draw = solve(group)
assert.ok(verify(group, draw.picks).valid)
assert.deepEqual(draw.picks, prior)

// b withdraws. Passing b's recipient straight to a would repeat last year.
group.people.b.active = false
const plan = requirements(group, draw.picks)
assert.deepEqual(plan.mandatory, ['a'])
const allowed = new Set(plan.mandatory)
const repair = () => bestDraw(group, draw.picks, plan.exceptions, { allowed })
assert.equal(repair(), null)

// d has now agreed. Keep every other volunteer's assignment unchanged.
assert.ok(plan.invited.includes('d'))
allowed.add('d')
const result = repair()
assert.ok(verify(group, result.picks, draw.picks, { allowed }).valid)
assert.deepEqual(result.picks, { a:'e', c:'d', d:'c', e:'a' })
console.log('Verified the draw and the two necessary changes. No identities disclosed.')
