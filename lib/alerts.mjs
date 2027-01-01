import { check, requireThat } from './common.mjs'
import { domain } from './production.mjs'

function supportedEndpoint(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > 2048 || !URL.canParse(endpoint))
    return false
  const u = new URL(endpoint)
  return (
    u.protocol === 'https:' &&
    !u.username &&
    !u.password &&
    !u.port &&
    (['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'].includes(
      u.hostname,
    ) ||
      u.hostname.endsWith('.notify.windows.com') ||
      u.hostname.endsWith('.push.apple.com'))
  )
}

export function subscribe(s, actor, b, enabled) {
  requireThat(actor?.admin)
  if (b.disable === true) {
    delete s.devices
    return { ok: true }
  }
  const { endpoint, keys } = b.subscription || {}
  check(
    enabled &&
      supportedEndpoint(endpoint) &&
      /^[\w-]{87}$/.test(keys?.p256dh) &&
      /^[\w-]{22}$/.test(keys?.auth),
    'This browser could not enable alerts. Try another browser or use Admin notices.',
  )
  s.devices = [
    { endpoint, keys: { auth: keys.auth, p256dh: keys.p256dh }, receipts: b.receipts === true },
    ...(s.devices || []).filter((d) => d.endpoint !== endpoint),
  ].slice(0, 8)
  return { ok: true }
}

// Only delivery types and a one-use test ID cross the push boundary.
// Names and reasons stay private. Never log endpoint URLs.
export function notifyOwner(s, env, deliver, type = s.alerts[0].type) {
  return sendToDevices(s, env, type, deliver)
}

export function testAlert(s, actor, env, deliver, testId) {
  requireThat(actor?.admin === true)
  check(env.DRAW_PUSH && s.devices?.length, 'Enable alerts on your phone first, then send a test.')
  check(
    testId === undefined ||
      (typeof testId === 'string' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(testId)),
    'Refresh before sending another test.',
  )
  return sendToDevices(s, env, 'test', deliver, testId)
}

async function sendToDevices(s, env, type, deliver, testId) {
  if (!s.devices?.length || !env.DRAW_PUSH) return
  const vapidDetails = { ...JSON.parse(env.DRAW_PUSH), subject: 'https://' + domain }
  const results = await Promise.all(
    s.devices.map(async (device) => {
      if (!supportedEndpoint(device.endpoint)) return
      try {
        // Older workers interpret unknown payloads as a draw problem.
        const payload = testId && device.receipts ? 'test:' + testId : type
        await deliver(device, payload, {
          vapidDetails,
          TTL: type === 'test' ? 120 : 3600,
          timeout: 4000,
          urgency: 'high',
        })
        return true
      } catch (error) {
        console.error('Organizer push unavailable', Number(error?.statusCode) || 0)
      }
    }),
  )
  return { ok: true, accepted: results.filter(Boolean).length, total: results.length }
}
