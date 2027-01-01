import test from 'node:test'
import assert from 'node:assert/strict'
import { makeCalendar } from '../lib/calendar.mjs'
import { settings } from '../lib/config.mjs'

test('changing timezone changes the season boundary, deadline and hours together',()=>{
  const c=makeCalendar(settings({timeZone:'Asia/Kathmandu',zoneLabel:'Nepal',opening:'04-01',deadline:'11-15',dueTime:'18:00',dayStart:'09:30',dayEnd:'19:00'}))
  assert.equal(c.christmasClock(Date.parse('2027-12-25T18:14:59Z')).year,2027)
  assert.equal(c.christmasClock(Date.parse('2027-12-25T18:15:00Z')).year,2028)
  assert.equal(c.replyDate(2027),'2027-11-15')
  assert.equal(c.opens(2027),Date.parse('2027-03-31T18:15:00Z'))
  assert.equal(c.nextStart(Date.parse('2027-11-15T12:15:01Z')),Date.parse('2027-11-16T03:45:00Z'))
})
test('a skipped or ambiguous time cannot be scheduled',()=>{
  const c=makeCalendar(settings({timeZone:'America/New_York'}))
  assert.ok(Number.isNaN(c.localTime('2027-03-14T02:30')))
  assert.ok(Number.isNaN(c.localTime('2027-11-07T01:30')))
  assert.equal(c.localTime('2027-10-12T19:00'),Date.parse('2027-10-12T23:00Z'))
})
