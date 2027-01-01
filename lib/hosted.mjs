import { sendNotification } from 'web-push'
import { notifyOwner, testAlert } from './alerts.mjs'
import { checkDeadline, earlyWarning, nextWake } from './attendance.mjs'
import { christmasClock } from './calendar.mjs'
import { createHash, timingSafeEqual } from 'node:crypto'
import { BlobPreconditionFailedError } from '@vercel/blob'
import { handle, setOrganizer, sessionActor } from './access.mjs'
import { accountFor } from './directory.mjs'
import { productionPath, testEmail, familySlot } from './production.mjs'
import { fresh, advanceSeason } from './exchange.mjs'
import { redrawing, intact, legacyHold, refreshVotes } from './redraw.mjs'
import { Problem, requireThat, check, record, retireBans } from './common.mjs'

const accessOptions = { access: 'private', addRandomSuffix: false, contentType: 'application/json' }
class StorageFailure extends Error {}
async function storageStep(step, fn) {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof BlobPreconditionFailedError) throw e
    throw new StorageFailure(step, { cause: e })
  }
}
function operator(request, env) {
  const value = request.headers.get('x-trial-control')
  requireThat(
    value &&
      /^[a-f0-9]{64}$/.test(env.OPERATOR_DIGEST || '') &&
      timingSafeEqual(
        createHash('sha256').update(value).digest(),
        Buffer.from(env.OPERATOR_DIGEST, 'hex'),
      ),
  )
}
export async function readState(store, path) {
  // A compressed representation can carry a weak ETag. Only the original,
  // current object's strong ETag is suitable for conditional updates.
  const data = await store.get(path, {
    access: 'private',
    useCache: false,
    headers: { 'Accept-Encoding': 'identity' },
  })
  if (!data) return null
  if (data.statusCode !== 200 || !data.blob.etag || data.blob.etag.startsWith('W/'))
    throw Error('Storage response incomplete')
  const state = await new Response(data.stream).json()
  if (
    !state?.people ||
    !state?.accounts ||
    !state?.sessions ||
    !state?.history ||
    !Number.isInteger(state.year)
  )
    throw Error('Unexpected state')
  return { converted: retireBans(state), state, etag: data.blob.etag }
}
function sessionKey(request) {
  return (
    request.headers.get('cookie')?.match(/(?:^|; *)__Host-draw=([a-f0-9]{64})(?:;|$)/)?.[1] || ''
  )
}
const slowDown = 'Too many attempts. Wait a minute before you try again.'
function source(request) {
  return createHash('sha256')
    .update(request.headers.get('x-real-ip') || 'local')
    .digest('hex')
}
// This bounded, per-instance limit protects storage before reads. The persistent
// per-source sign-in check below also covers attempts split across instances.
function publicView(fictional, now) {
  return {
    role: 'public',
    setup: false,
    fictional,
    ...(fictional ? { year: null } : christmasClock(now())),
  }
}
function admission(fictional, clock) {
  const recent = new Map()
  return (request, op, b) => {
    const auth = op === 'login' || op === 'join'
    const key = sessionKey(request)
    if (!fictional && op === 'participate')
      check(Number.isInteger(b.year), 'Refresh before choosing a Christmas.')
    requireThat(!['init', 'restore', 'backup', 'owner', 'examples', 'setup'].includes(op))
    // Rehearsals stay in the test harness. Use a profile for corrections
    // and the versioned spreadsheet preview for batch updates.
    if (!fictional) requireThat(!['simulate', 'correct', 'import'].includes(op))
    if (!key && op === 'view') return publicView(fictional, clock)
    requireThat(
      auth
        ? fictional
          ? testEmail(b.email)
          : typeof b.email === 'string' && b.email.length <= 254
        : !!key,
    )
    const id = (auth ? 'login:' : 'requests:') + source(request)
    const now = Date.now()
    const bucket = recent.get(id)
    if (!bucket || bucket.end <= now) {
      if (recent.size >= 1024) recent.delete(recent.keys().next().value)
      recent.set(id, { count: 1, end: now + 60000 })
    } else {
      requireThat(bucket.count < (auth ? 12 : 90), slowDown, 429)
      bucket.count++
    }
  }
}
async function run(store, path, request, env, op, b, clock, deliver, attempt = 0, previous) {
  const production = env.VERCEL_ENV === 'production'
  const key = sessionKey(request)
  const auth = op === 'login' || op === 'join'
  if (['init', 'restore', 'backup', 'owner'].includes(op)) {
    requireThat(!production)
    operator(request, env)
  }
  if (op === 'init' || op === 'restore') {
    requireThat(
      !(await storageStep('read', () => readState(store, path))),
      'Already initialized.',
      409,
    )
    const initial = op === 'restore' ? b.state : fresh()
    if (op === 'restore') {
      check(
        b.format === 1 &&
          initial?.accounts &&
          initial.people &&
          initial.history &&
          Number.isInteger(initial.year) &&
          Object.values(initial.accounts).filter((a) => a.admin).length === 1,
        'Invalid backup.',
      )
      retireBans(initial)
      check(intact(initial), 'Invalid released draw.')
      initial.sessions = {}
      delete initial.requests
      initial.draft = null
      delete initial.repair
      if (!legacyHold(initial)) delete initial.repairPrior
      if (initial.phase === 'draft') initial.phase = 'locked'
      record(initial, 'Backup restored')
    }
    await storageStep('initialize', () => store.put(path, JSON.stringify(initial), accessOptions))
    return { ok: true }
  }
  const snapshot = await storageStep('read', () => readState(store, path))
  requireThat(snapshot, 'The draw isn’t set up yet. Ask an admin for help.', 503)
  const { state, etag, converted } = snapshot
  if (production)
    requireThat(
      state.fictional === !familySlot(env.DRAW_SLOT) &&
        (!state.fictional || Object.values(state.accounts).every((a) => testEmail(a.email))),
      'The draw is unavailable. Ask an admin for help.',
      503,
    )
  if (op === 'backup')
    return {
      format: 1,
      state: {
        ...state,
        sessions: {},
        requests: undefined,
        attempts: [],
        repair: undefined,
        repairPrior: legacyHold(state) ? state.repairPrior : undefined,
      },
    }
  const actor = sessionActor(state, key)
  // A delivery test is independent of the calendar, even on the exact
  // deadline. Do not tick the draw, refresh the view or save any state.
  if (op === 'testAlert') {
    requireThat(production && !state.fictional)
    return testAlert(state, actor, env, deliver, b.testId)
  }
  const person = actor?.person
  if (production && !person && !auth && op !== 'daily') {
    if (op === 'logout') return { token: '', ok: true }
    if (op === 'view') return { ...publicView(state.fictional, clock), token: '' }
    requireThat(false)
  }
  const now = clock()
  const calendar = production && !state.fictional ? { ...christmasClock(now), now } : null
  const advanced = calendar && advanceSeason(state, calendar.year)
  const priorAlert = state.alerts?.[0]
  const previousWake = nextWake(state, calendar)
  const deadlineChanged = checkDeadline(state, calendar)
  // A different person saving is safe to retry. Never replay a change
  // across a session, season, lock or change to the same person's reply.
  // History edits also check the giver's previous value on every attempt.
  // A withdrawal is equally valid from a released or held draw, so another
  // person moving the draw between those two doesn't block its retry.
  const withdrawable = op === 'withdraw' && (state.phase === 'released' || redrawing(state))
  const before = JSON.stringify([
    state.year,
    withdrawable ? 'withdrawable' : state.phase,
    person,
    state.choices[person],
    state.people[person]?.active,
    op === 'redrawReply' && state.redraw?.replies[person],
  ])
  requireThat(
    !attempt || op === 'view' || before === previous,
    'Your sign-in or preferences changed. Refresh before saving.',
    409,
  )
  // Only a committed change from no conflict to a conflict warrants a phone alert.
  // The in-app warning is derived on every admin view, never stored as a second hold.
  const checkWarning = calendar && env.DRAW_PUSH && state.devices?.length &&
    ['participate', 'setReply', 'person', 'loadList', 'choose', 'reviewHistory', 'past', 'saveProfileHistory'].includes(op) &&
    !earlyWarning(state, calendar)
  let result, denied
  if (auth) {
    const now = Date.now()
    const peer = source(request)
    state.attempts = (state.attempts || []).filter((entry) => now - entry.time < 60000)
    requireThat(
      (production || state.attempts.length < 60) &&
        state.attempts.filter((entry) => entry.peer === peer).length < 12,
      slowDown,
      429,
    )
    state.attempts.push({ peer, time: now })
  }
  if (op === 'daily') result = { ok: true }
  else if (op === 'owner') {
    setOrganizer(state, b)
    refreshVotes(state)
    result = { ok: true }
  } else {
    try {
      result = handle(state, key, op, b, {
        localSetup: false,
        calendar,
        pushEnabled: !!env.DRAW_PUSH,
      })
      if (production && op === 'view') {
        result.fictional = state.fictional
        if (result.management?.owner && env.DRAW_PUSH) {
          result.management.pushKey = JSON.parse(env.DRAW_PUSH).publicKey
          result.management.devices = state.devices?.length || 0
          // Let this browser recognize its own registration without returning
          // any device's private push address or subscription keys.
          result.management.deviceIds = (state.devices || []).map(({ endpoint }) =>
            createHash('sha256').update(endpoint).digest('hex'),
          )
        }
      }
      if (['participate', 'setReply', 'person', 'loadList'].includes(op))
        checkDeadline(state, calendar)
    } catch (e) {
      if (!auth || !(e instanceof Problem)) throw e
      if (production && !accountFor(state, b.email.trim().toLowerCase())) throw e
      denied = e
    }
  }
  if (
    converted ||
    advanced ||
    deadlineChanged ||
    !['daily', 'view', 'reveal', 'simulate', 'previewList', 'profileHistory'].includes(op)
  ) {
    try {
      await storageStep('save', () =>
        store.put(path, JSON.stringify(state), {
          ...accessOptions,
          allowOverwrite: true,
          ifMatch: etag,
        }),
      )
    } catch (e) {
      if (!(e instanceof BlobPreconditionFailedError)) throw e
      // Retry only explicit conflicts, never ambiguous network errors or releases.
      if (
        attempt < 3 &&
        [
          'view',
          'daily',
          'reveal',
          'simulate',
          'previewList',
          'join',
          'login',
          'logout',
          'choose',
          'feedback',
          'participate',
          'withdraw',
          'redrawReply',
          'remoteReply',
          'reviewHistory',
          'profileHistory',
          'saveProfileHistory',
        ].includes(op)
      ) {
        return run(store, path, request, env, op, b, clock, deliver, attempt + 1, before)
      }
      throw new Problem(
        'Another change was saved first. Refresh and check before trying again.',
        409,
      )
    }
  }
  if (checkWarning && earlyWarning(state, calendar)) await notifyOwner(state, env, deliver, 'attention')
  else if (calendar && state.alerts?.[0] !== priorAlert) await notifyOwner(state, env, deliver)
  const wake = nextWake(state, calendar)
  if (store.wake && wake && (op === 'daily' || wake !== previousWake)) {
    try {
      await store.wake(wake)
    } catch {
      // The committed state is authoritative even on queue failure.
      // Daily checks and all signed-in requests run the same transition.
      console.error('Could not schedule a draw check', env.BUILD_ID)
      if (op === 'daily') throw new Problem('Calendar check unavailable.', 503)
      result.schedulingDelayed = true
    }
  }
  if (denied) throw denied
  return result
}

export function hosted(env, store, clock = Date.now, deliver = sendNotification) {
  const admit = admission(!familySlot(env.DRAW_SLOT), clock)
  return async (request) => {
    let operation = 'route'
    const headers = new Headers({
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      'x-draw-build': env.BUILD_ID || 'unknown',
    })
    try {
      const url = new URL(request.url)
      const production = env.VERCEL_ENV === 'production'
      const op = url.pathname.match(/^\/api\/([a-zA-Z]+)$/)?.[1]
      requireThat(op)
      const scheduled = ['daily', 'morning', 'evening'].includes(op)
      if (scheduled) {
        requireThat(
          production &&
            familySlot(env.DRAW_SLOT) &&
            request.method === 'GET' &&
            env.CRON_SECRET?.length >= 24 &&
            request.headers.get('authorization') === 'Bearer ' + env.CRON_SECRET,
        )
      }
      let path
      if (production) path = productionPath(env, url, scheduled)
      else {
        requireThat(
          env.VERCEL_ENV === 'preview' &&
            !!env.BUILD_ID &&
            url.protocol === 'https:' &&
            [env.VERCEL_URL, env.VERCEL_BRANCH_URL].includes(url.host) &&
            /^[a-z0-9-]{1,48}$/.test(env.TRIAL_ID || ''),
        )
        path = 'trials/' + env.TRIAL_ID + '/state.json'
      }
      operation = [
        'init',
        'owner',
        'backup',
        'restore',
        'login',
        'join',
        'view',
        'release',
        'withdraw',
      ].includes(op)
        ? op
        : 'action'
      const origin = request.headers.get('origin')
      let b = {}
      if (scheduled) {
        const done = await run(store, path, request, env, 'daily', {}, clock, deliver)
        return Response.json(done, { headers })
      }
      if (request.method === 'GET') {
        requireThat(
          op === 'view' &&
            (!origin || origin === url.origin) &&
            ['same-origin', null].includes(request.headers.get('sec-fetch-site')) &&
            ['empty', null].includes(request.headers.get('sec-fetch-dest')),
        )
      } else {
        requireThat(
          request.method === 'POST' &&
            origin === url.origin &&
            request.headers.get('content-type') === 'application/json',
        )
        const raw = await request.text()
        check(raw.length <= (op === 'restore' ? 2000000 : 100000), 'Submission too large.')
        try {
          b = JSON.parse(raw)
        } catch {
          throw new Problem('Invalid submission.')
        }
        check(b && typeof b === 'object' && !Array.isArray(b), 'Invalid submission.')
      }
      const guest = production && admit(request, op, b)
      const result = guest || (await run(store, path, request, env, op, b, clock, deliver))
      // Public operator credit is intentional copy. Never infer it from an account.
      if (op === 'view' && production && familySlot(env.DRAW_SLOT) && env.DRAW_OPERATOR_NAME)
        result.operatorName = env.DRAW_OPERATOR_NAME
      if (Object.hasOwn(result, 'token')) {
        headers.set(
          'set-cookie',
          '__Host-draw=' +
            result.token +
            '; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=' +
            (result.token ? '43200' : '0'),
        )
        delete result.token
      }
      return Response.json(result, { headers })
    } catch (e) {
      if (e instanceof Problem)
        return Response.json({ error: e.message }, { status: e.status, headers })
      const storage = e instanceof StorageFailure
      const kind = storage ? e.cause?.constructor?.name : e.constructor?.name
      console.error(
        'Draw request failed',
        env.BUILD_ID,
        operation,
        storage ? e.message : 'internal',
        /^[A-Za-z]{1,50}$/.test(kind) ? kind : 'Error',
      )
      return Response.json(
        {
          error: storage
            ? 'Storage is unavailable. Reconnect and check before repeating a change.'
            : 'The draw could not complete this action. Refresh and check before retrying.',
        },
        { status: storage ? 503 : 500, headers },
      )
    }
  }
}
