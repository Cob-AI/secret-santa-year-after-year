// Local operator only. These operations are intentionally outside the production HTTP router.
import { isDeepStrictEqual } from 'node:util'
import { loginEmail } from '../lib/directory.mjs'
import { applyEdits } from '../lib/history.mjs'
import { dataPath, testEmail, familySlot } from '../lib/production.mjs'
import { check, record, retireBans } from '../lib/common.mjs'
import { intact, legacyHold } from '../lib/redraw.mjs'
import { readState } from '../lib/hosted.mjs'

function formatFor(slot) {
  return familySlot(slot) ? 'family-v1' : 'fictional-v1'
}
function snapshot(state, slot) {
  check(
    state?.fictional === !familySlot(slot) &&
      state.people &&
      state.accounts &&
      state.history &&
      Number.isInteger(state.year) &&
      ['open', 'locked', 'draft', 'released'].includes(state.phase),
    'Check the event and storage mode.',
  )
  const accounts = Object.values(state.accounts)
  check(
    accounts.filter((a) => a.admin && a.proof && a.salt).length === 1 &&
      accounts.filter((a) => a.admin).length === 1 &&
      new Set(accounts.map((a) => a.email)).size === accounts.length &&
      new Set(accounts.map((a) => a.person)).size === accounts.length &&
      Object.values(state.people).every((p) => [null, true, false].includes(p.active)) &&
      accounts.every(
        (a) =>
          loginEmail(a.email) === a.email &&
          (!state.fictional || testEmail(a.email)) &&
          Object.hasOwn(state.people, a.person),
      ),
    'Check accounts before restoring.',
  )
  check(intact(state), 'The release does not validate.')
  check(
    !state.repairBlocked || (state.phase === 'locked' && !state.history[state.year]),
    'A draw on hold cannot keep its old picks.',
  )
  const clean = structuredClone(state)
  retireBans(clean)
  clean.sessions = {}
  clean.attempts = []
  delete clean.requests
  delete clean.repair
  // An older hold still needs its picks to become a redraw.
  if (!legacyHold(clean)) delete clean.repairPrior
  clean.draft = null
  if (clean.phase === 'draft') clean.phase = 'locked'
  if (clean.phase === 'open') applyEdits(clean)
  return { format: formatFor(slot), state: clean }
}
export async function saveCopy(store, slot) {
  const current = await readState(store, dataPath(slot))
  check(current, 'No state in that slot.')
  return snapshot(current.state, slot)
}
export async function restoreCopy(store, slot, copy) {
  check(copy?.format === formatFor(slot), 'The backup and destination have different modes.')
  const { state } = snapshot(copy.state, slot)
  const path = dataPath(slot)
  check(!(await readState(store, path)), 'Destination already exists. Choose an unused slot.')
  record(state, state.fictional ? 'Fictional season loaded' : 'Family season loaded')
  await store.put(path, JSON.stringify(state), {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: false,
    contentType: 'application/json',
  })
  const result = await readState(store, path)
  check(
    isDeepStrictEqual(result?.state, state),
    'Restore confirmation failed. Check the slot before retrying.',
  )
}
