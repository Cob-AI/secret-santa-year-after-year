import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

test('redraw alerts distinguish progress, follow-up and completion without naming anyone', async () => {
  const listeners = {},
    notices = []
  const self = {
    addEventListener(type, fn) {
      listeners[type] = fn
    },
    registration: {
      async showNotification(title, { body, tag }) {
        notices.push({ title, body, tag })
      },
    },
  }
  runInNewContext(readFileSync(new URL('../dist/alerts.js', import.meta.url), 'utf8'), { self })
  for (const type of [
    'redraw',
    'redrawFollowup',
    'redrawn',
    'earlyVote',
    'fullVote',
    'Private Name and a private recipient',
  ]) {
    let shown
    listeners.push({
      data: { text: () => type },
      waitUntil: (p) => {
        shown = p
      },
    })
    await shown
  }
  assert.match(notices[0].body, /withdrew/i)
  assert.match(notices[1].body, /48 hours/)
  assert.match(notices[2].body, /updated/i)
  assert.match(notices[3].body, /early countdown/)
  assert.match(notices[4].body, /full redraw/)
  assert.doesNotMatch(notices.map((n) => n.body).join(' '), /Private Name|recipient/)
  assert.equal(new Set(notices.slice(0, 5).map((n) => n.tag)).size, 5)
})

test('a test receipt belongs to a single push and reveals no device or draw data', async () => {
  const listeners = {}, notices = [], receipts = []
  let blocked = false
  const self = {
    addEventListener(type, fn) {
      listeners[type] = fn
    },
    registration: {
      async showNotification(title, options) {
        notices.push({ title, ...options })
        if (blocked) throw Error('display failed')
      },
    },
    clients: {
      async matchAll({ type, includeUncontrolled }) {
        assert.equal(type, 'window')
        assert.equal(includeUncontrolled, true)
        return [{ postMessage(message) { receipts.push({ ...message }) } }]
      },
    },
  }
  runInNewContext(readFileSync(new URL('../dist/alerts.js', import.meta.url), 'utf8'), { self })
  async function push(payload) {
    let done
    listeners.push({ data: { text: () => payload }, waitUntil(p) { done = p } })
    assert.ok(done)
    await done
  }
  const testId = 'b4e8eba0-c256-4cbb-8520-587b420f8439'
  await push('test')
  await push('missing')
  assert.deepEqual(receipts, [])
  await push('test:' + testId)
  assert.deepEqual(receipts, [{ type: 'alert-test', testId, shown: true }])
  assert.equal(notices[2].tag, 'christmas-test')
  assert.equal(notices[2].renotify, true)
  assert.match(notices[2].title, /Test/)
  assert.ok(!JSON.stringify(notices).includes(testId))
  blocked = true
  await push('test:' + testId)
  assert.deepEqual(receipts[1], { type: 'alert-test', testId, shown: false })
})
