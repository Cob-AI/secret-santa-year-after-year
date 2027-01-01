import test from 'node:test'
import assert from 'node:assert/strict'
import { bestDraw, exceptions, excuse, requirements } from '../lib/redraw-plan.mjs'
import { verify } from '../lib/draw.mjs'

const grans = ['gramps', 'gran'],
  nans = ['nan', 'pop']
const together = { gramps: 'gran', gran: 'gramps', nan: 'pop', pop: 'nan' }

// The givers in prior are taking part, except anyone who has since left. drew
// lists who a giver had in 2026, then in 2025, and so can't draw again.
function season(
  prior,
  { left = [], away = [], drew = {}, want = {}, couples = [grans, nans] } = {},
) {
  const s = { year: 2027, people: {}, choices: {}, history: { 2025: {}, 2026: {} } }
  for (const id of [...Object.keys(prior), ...away])
    s.people[id] = {
      partner: null,
      generation: '',
      active: ![...left, ...away].includes(id),
    }
  for (const [id, names] of Object.entries(drew))
    names.forEach((name, i) => (s.history[2026 - i][id] = name))
  for (const [a, b] of couples)
    for (const [id, partner] of [
      [a, b],
      [b, a],
    ])
      if (s.people[id]) Object.assign(s.people[id], { partner, generation: 'older' })
  for (const [id, names] of Object.entries(want)) s.choices[id] = { want: names, avoid: [] }
  return s
}
// Birch leaves Ash and Cedar, who can't be matched without a couple's help.
const stuck = { ash: 'birch', birch: 'cedar', cedar: 'ash', ...together }
const barred = { left: ['birch'], drew: { ash: ['cedar'] } }

test('a chain with one possible outcome requires each of its givers, and only those', () => {
  const prior = { ash: 'birch', birch: 'cedar', cedar: 'dove', dove: 'elm', elm: 'ash' }
  const s = season(prior, {
    left: ['birch'],
    drew: { ash: ['cedar', 'elm'], cedar: ['ash'], dove: ['ash'] },
  })
  const needs = requirements(s, prior)
  assert.deepEqual(needs, {
    exceptions: [[]],
    displaced: ['ash'],
    mandatory: ['ash', 'cedar', 'dove'],
    invited: [],
  })
  const { picks } = bestDraw(s, prior, needs.exceptions, { allowed: new Set(needs.mandatory) })
  assert.deepEqual(picks, { ash: 'dove', cedar: 'elm', dove: 'cedar', elm: 'ash' })
})

test('couples stay together and are not asked when the draw works without them', () => {
  const prior = { ash: 'birch', birch: 'cedar', cedar: 'dove', dove: 'ash', ...together }
  const s = season(prior, { left: ['birch'], want: { ash: ['gran'] } })
  const needs = requirements(s, prior)
  assert.deepEqual(needs.exceptions, [[]])
  assert.deepEqual(needs.mandatory, ['ash'])
  assert.deepEqual(needs.invited, ['cedar', 'dove'])
  const { picks, quality } = bestDraw(s, prior, needs.exceptions, { allowed: null })
  assert.deepEqual(picks, { ash: 'cedar', cedar: 'dove', dove: 'ash', ...together })
  assert.equal(quality[0], 1)
})

test('a spouse left behind rejoins the usual draw and must change', () => {
  const prior = { ash: 'birch', birch: 'cedar', cedar: 'ash', ...together }
  const s = season(prior, { left: ['gramps'] })
  assert.deepEqual(requirements(s, prior), {
    exceptions: [[]],
    displaced: ['gran'],
    mandatory: ['gran'],
    invited: ['ash', 'birch', 'cedar'],
  })
})

test('when either couple could complete the draw, all four are asked and none is required', () => {
  const s = season(stuck, barred),
    before = structuredClone(s)
  const needs = requirements(s, stuck)
  assert.deepEqual(needs, {
    exceptions: [[grans], [nans]],
    displaced: ['ash'],
    mandatory: ['ash'],
    invited: ['cedar', ...Object.keys(together)],
  })
  const found = bestDraw(s, stuck, needs.exceptions, { allowed: new Set(['ash', 'pop']) })
  assert.deepEqual(found.plan, [nans])
  assert.deepEqual(found.picks, {
    ash: 'nan',
    cedar: 'ash',
    gramps: 'gran',
    gran: 'gramps',
    nan: 'pop',
    pop: 'cedar',
  })
  assert.equal(verify(s, found.picks).valid, false)
  assert.equal(verify(excuse(s, stuck, found.plan), found.picks, stuck).valid, true)
  assert.equal(bestDraw(s, stuck, needs.exceptions, { allowed: new Set(['ash']) }), null)
  assert.deepEqual(s, before)
})

test('one half of a couple can be required while the other keeps their pick', () => {
  const { nan, pop, ...prior } = stuck
  const s = season(prior, { ...barred, drew: { ash: ['cedar'], gran: ['cedar'] } })
  const needs = requirements(s, prior)
  assert.deepEqual(needs.exceptions, [[grans]])
  assert.deepEqual(needs.mandatory, ['ash', 'gramps'])
  assert.equal(needs.invited.includes('gran'), true)
  const { picks } = bestDraw(s, prior, needs.exceptions, { allowed: new Set(needs.mandatory) })
  assert.deepEqual(picks, { ash: 'gran', cedar: 'ash', gramps: 'cedar', gran: 'gramps' })
})

test('results from different couples are compared by the same wishes', () => {
  const s = season(stuck, { ...barred, want: { ash: ['nan'] } })
  const plans = exceptions(s, stuck)
  const one = bestDraw(s, stuck, plans, { allowed: new Set(['ash', 'gran']) })
  const all = bestDraw(s, stuck, plans, { allowed: null })
  assert.deepEqual(one.quality, [2, 0, 1, 0])
  assert.deepEqual(all.quality, [2, 0, 0, 0])
  assert.equal(all.picks.ash, 'nan')
})

test('an impossible draw requires nobody beyond the giver whose recipient left', () => {
  const prior = { ash: 'birch', birch: 'cedar', cedar: 'ash' }
  assert.deepEqual(requirements(season(prior, barred), prior), {
    exceptions: [],
    displaced: ['ash'],
    mandatory: ['ash'],
    invited: ['cedar'],
  })
})

test('a couple already separated stays excused, with no new picks between them', () => {
  const prior = { ...together, ash: 'gramps', cedar: 'ash', gran: 'cedar' }
  const s = season(prior, { left: ['nan'] })
  const needs = requirements(s, prior)
  assert.deepEqual(needs.exceptions, [[grans]])
  assert.deepEqual(needs.mandatory, ['pop'])
  const rules = excuse(s, prior, [grans])
  assert.equal(rules.people.gran.partner, 'gramps')
  assert.equal(s.people.gran.generation, 'older')
  // Gramps may keep the pick they had. Gran would be drawing Gramps anew.
  const kept = { ash: 'gramps', cedar: 'ash', gramps: 'gran', gran: 'pop', pop: 'cedar' }
  const drawn = { ash: 'pop', cedar: 'ash', gramps: 'cedar', gran: 'gramps', pop: 'gran' }
  assert.equal(verify(rules, kept).valid, true)
  assert.equal(verify(rules, drawn).valid, false)
  rules.choices.gran = { want: ['gramps'], avoid: [] }
  assert.equal(verify(rules, drawn).valid, true)
  // A saved copy loses the permission.
  assert.equal(verify(JSON.parse(JSON.stringify(rules)), kept).valid, false)
})

test('a full redraw separates every couple that was together', () => {
  const s = season(stuck, barred)
  const plans = exceptions(s, stuck, true)
  assert.deepEqual(plans, [[grans, nans]])
  const { picks } = bestDraw(s, stuck, plans, { full: true })
  for (const id of Object.keys(picks)) assert.notEqual(picks[id], stuck[id])
})

test('three couples in a family of 21 that mostly sat out excuse only one couple', () => {
  const prior = { ...stuck, oma: 'opa', opa: 'oma' }
  const s = season(prior, {
    ...barred,
    away: Array.from({ length: 12 }, (_, i) => 'p' + i),
    couples: [grans, nans, ['oma', 'opa']],
  })
  assert.equal(Object.keys(s.people).length, 21)
  const needs = requirements(s, prior)
  assert.equal(needs.exceptions.length, 3)
  assert.equal(
    needs.exceptions.every((plan) => plan.length === 1),
    true,
  )
  assert.deepEqual(needs.mandatory, ['ash'])
  assert.equal(needs.invited.length, 7)
  // One spouse trades with Ash. Everyone else keeps their pick.
  const { plan, quality } = bestDraw(s, prior, needs.exceptions, { allowed: null })
  assert.equal(plan.length, 1)
  assert.deepEqual(quality, [2, 0, 0, 0])
})
