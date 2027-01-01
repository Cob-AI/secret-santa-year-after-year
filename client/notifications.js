const alertSettings = () =>
  /Android/.test(navigator.userAgent) && /Chrome/.test(navigator.userAgent)
    ? 'Check “Settings → Apps → Chrome → Notifications”.'
    : 'Check your browser’s notification settings.'
function alertControls() {
  if (!site.push || !me.management?.owner || !me.management.pushKey) return ''
  if (alertState.owner !== me.id) alertState = { owner: me.id }
  // The page being replaced is still there, so an open section stays open.
  const open = $('.alert-controls')?.open ?? !!alertState.note
  return (
    '<details class="alert-controls" ' +
    (open ? 'open' : '') +
    '><summary>My notifications</summary>' +
    '<p>Get alerts for votes, missing replies, cancellations and draw updates.</p>' +
    '<p class="muted">Enable alerts on each phone.</p>' +
    '<p class="alert-device"></p>' +
    '<button data-notify>Enable alerts on this device</button>' +
    '<button data-test-alert>Send test notification</button>' +
    '<p class="alert-result" role="status" aria-live="polite"></p>' +
    withTip('<p class="muted">Tests go to all connected devices.</p>', 'alerts') +
    '<button class="link" data-stop-alerts>Disconnect all devices</button>' +
    '</details>'
  )
}
function showAlerts() {
  const box = $('.alert-controls')
  if (!box) return
  const { on, note = '', failed } = alertState,
    held = !!alertState.busy,
    count = me.management.devices,
    ready = !!(count || on)
  const part = (selector) => box.querySelector(selector),
    enable = part('[data-notify]'),
    test = part('[data-test-alert]'),
    stop = part('[data-stop-alerts]'),
    result = part('.alert-result')
  part('summary').textContent = 'My notifications' + (count ? ' · ' + count + ' connected' : '')
  part('.alert-device').textContent =
    typeof on !== 'boolean'
      ? ''
      : 'This device · ' +
        (on ? 'On' : window.Notification?.permission === 'denied' ? 'Blocked in browser settings' : 'Off')
  enable.disabled = stop.disabled = held
  test.disabled = held || !ready
  enable.classList.toggle('light', ready)
  test.classList.toggle('light', !ready)
  stop.hidden = !count
  result.classList.toggle('error', !!failed)
  // Writing the same text again would announce it twice.
  if (result.textContent !== note) result.textContent = note
}
function noteAlerts(state, note, failed = false) {
  Object.assign(state, { note, failed })
  if (state !== alertState) return
  showAlerts()
  $('.alert-result')?.scrollIntoView({ block: 'nearest' })
}
// Browser services can stay silent for good, so every wait on them ends.
function within(task, ms) {
  let timer
  const limit = new Promise((_, fail) => {
    timer = setTimeout(() => fail(Error('Timed out')), ms)
  })
  return Promise.race([task, limit]).finally(() => clearTimeout(timer))
}
// The same digest the server lists for each connected device.
async function deviceId({ endpoint }) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
// Only reads what this browser already has. It never asks for permission.
async function checkDevice() {
  if (!$('.alert-controls') || alertState.busy || !alertsSupported()) return
  const state = alertState,
    { deviceIds } = me.management
  let on
  try {
    const registration = await within(navigator.serviceWorker.getRegistration(), 5000)
    const subscription =
      registration && (await within(registration.pushManager.getSubscription(), 5000))
    if (!subscription || Notification.permission !== 'granted') on = false
    else if (deviceIds) on = deviceIds.includes(await deviceId(subscription))
  } catch {
    // Show no status rather than a guess.
  }
  if (state !== alertState || state.busy || me.management?.deviceIds !== deviceIds) return
  state.on = on
  showAlerts()
}
// Waits for the newest worker itself, as serviceWorker.ready never reports a failure.
async function alertWorker() {
  const registration = await navigator.serviceWorker.register('./alerts.js?receipts=1')
  const worker = registration.installing || registration.waiting || registration.active
  await new Promise((done, fail) => {
    const check = () => {
      const failed = worker.state === 'redundant'
      if (worker.state === 'activated' && worker.scriptURL.endsWith('?receipts=1')) done()
      else if (failed || worker.state === 'activated') fail(Error('Worker unavailable'))
    }
    worker.addEventListener('statechange', check)
    check()
  })
  return registration
}
// Reuse an existing subscription after a lost save or delayed test.
async function connectDevice({ pushManager }, pushKey) {
  const encoded = pushKey.replaceAll('-', '+').replaceAll('_', '/')
  const key = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
  const current = await pushManager.getSubscription()
  if (current) {
    const previous = current.options?.applicationServerKey
    if (!previous || new Uint8Array(previous).join() === key.join()) return current
    await current.unsubscribe()
  }
  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
}
// Returns what went wrong, or nothing once the server has this device.
async function saveDevice(state, subscription) {
  const id = await deviceId(subscription)
  if (busy || pendingSave || choiceSave)
    return 'Another change is saving. Enable alerts again in a moment.'
  if (state !== alertState || state.owner !== me.id || !me.management?.owner)
    return 'The page changed before alerts were saved. Enable alerts again.'
  let saved = false
  busy = true
  holdFields(true)
  try {
    try {
      await api('alerts', { subscription: subscription.toJSON(), year: me.year, receipts: true })
      saved = true
    } catch (error) {
      if (!(error instanceof ConnectionError)) return error.message
    }
    // This also settles a save whose answer was lost.
    const next = await api('view')
    if (next.id === me.id && next.year === me.year && next.management?.owner) {
      const { devices, deviceIds } = next.management
      if (deviceIds) saved = deviceIds.includes(id)
      me = { ...me, management: { ...me.management, devices, deviceIds } }
    }
    // Only the device list changes here. A normal refresh shows anything else.
    if (next.management?.version !== me.management?.version) setTimeout(refreshAttendance)
  } catch {
    // The save alone decides what to report.
  } finally {
    busy = false
    holdFields(false)
  }
  return saved
    ? ''
    : 'Couldn’t confirm that alerts are on. Check your connection, then enable alerts again.'
}
async function enableAlerts() {
  const state = alertState
  if (state.busy) return
  if (!alertsSupported())
    return noteAlerts(
      state,
      'This browser can’t show alerts. Try Chrome. On iPhone, add this site to your Home Screen first.',
      true,
    )
  const { pushKey } = me.management
  state.busy = true
  noteAlerts(state, 'Tap “Allow” if your browser asks.')
  // Always describes the step under way, ready for when it fails or takes too long.
  let problem =
    'No answer from your browser. Allow notifications in this site’s settings, then enable alerts again.'
  try {
    const permission = await within(Notification.requestPermission(), 30000)
    if (permission !== 'granted') {
      problem =
        permission === 'denied'
          ? 'Allow notifications for this site, then try again. ' +
            alertSettings()
          : 'Notifications weren’t allowed. Enable alerts again and tap “Allow”.'
      throw Error('Permission is off')
    }
    noteAlerts(state, 'Connecting this device…')
    problem = 'Alerts couldn’t start. Check your connection, then enable alerts again.'
    if (state !== alertState) return
    const registration = await within(alertWorker(), 10000)
    problem =
      'Couldn’t reach your browser’s notification service. Check your connection, then enable alerts again.'
    if (state !== alertState) return
    const subscription = await within(connectDevice(registration, pushKey), 15000)
    problem = await saveDevice(state, subscription)
  } catch {
    // The problem is already set.
  }
  state.busy = false
  if (!problem) state.on = true
  noteAlerts(
    state,
    problem || 'Alerts enabled on this device. Send a test to check.',
    !!problem,
  )
  if (problem) checkDevice()
}
// The worker reports each test it handles. Only the one under way counts.
function receiveTest({ data }) {
  if (alertTest && data?.type === 'alert-test' && data.testId === alertTest.id)
    alertTest.report(data.shown === true)
}
async function sendTestAlert() {
  const state = alertState,
    id = crypto.randomUUID()
  if (state.busy) return
  state.busy = true
  noteAlerts(state, 'Sending test…')
  let shown,
    workers,
    note,
    failed = true,
    others = ''
  // Listen first. The test can arrive before the server answers.
  const receipt = new Promise((done) => {
    alertTest = { id, report: (value) => done((shown = value)) }
  })
  try {
    workers = navigator.serviceWorker
    workers?.addEventListener('message', receiveTest)
    // An older worker can't report back, so bring this device up to date.
    if (state.on) {
      try {
        await within(alertWorker(), 5000)
      } catch {
        throw Error('Couldn’t start the test. Check your connection and enable alerts again.')
      }
    }
    if (state !== alertState) throw Error('Sign in again to send a test.')
    const { accepted, total } = await api('testAlert', { testId: id })
    if (accepted && state.on) {
      noteAlerts(state, 'Test sent. Waiting for this device…')
      await within(receipt, 10000).catch(() => {
        // No receipt. Report the service response only.
      })
    }
    failed = !accepted || !!state.on
    note = !accepted
      ? 'No device accepted the test. Enable alerts on your phone again, then retry.'
      : state.on
        ? 'No confirmation yet. Check your notifications. If nothing arrived, enable alerts again.'
        : 'Test sent. Check your phone. No banner? ' +
          alertSettings() +
          ' Enable alerts on that phone to confirm receipt.'
    if (accepted && accepted < total)
      others =
        ' Only ' +
        accepted +
        ' of ' +
        total +
        ' devices accepted it. Enable alerts again on any that missed it.'
    else if (accepted && state.on && total > 1) others = ' Check your other devices too.'
  } catch (error) {
    note =
      error instanceof ConnectionError
        ? 'Couldn’t confirm the test. Check your phone before trying again.'
        : error.message
  }
  // A report from this device says more than the server can.
  if (shown !== undefined) {
    failed = !shown
    note = shown
      ? 'Test received. Check your notifications. No banner? ' + alertSettings()
      : 'The test arrived but couldn’t be shown. ' + alertSettings()
  }
  if (alertTest?.id === id) {
    alertTest = null
    workers?.removeEventListener('message', receiveTest)
  }
  state.busy = false
  noteAlerts(state, note + others, failed)
}

// Who stopped the countdown and why. The page already says everything else itself.
function cancelNote() {
  const notice =
    me.season.stage === 'paused' &&
    me.management.alerts?.find((a) => a.type === 'cancelled' && a.year === me.year)
  return notice
    ? '<p class="cancelled">' +
        esc(notice.by) +
        timed(' cancelled the countdown. ', ' cancelled the scheduled draw. ') +
        esc(notice.reason) +
        '</p>'
    : ''
}
const replyLabels = { in: 'I’m in', out: 'I’m out', pending: 'No reply' }
