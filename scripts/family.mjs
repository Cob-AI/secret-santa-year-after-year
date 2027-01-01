// Local only. Turn reviewed spreadsheet text and a single existing organizer
// verifier into a new event, without copying any test IDs, sessions or draws.
import { fresh } from '../lib/exchange.mjs'
import { importList, accountOf } from '../lib/directory.mjs'
import { check } from '../lib/common.mjs'

export function familyCopy(update, policy, { salt, proof }) {
  check(/^[a-f0-9]{32}$/.test(salt) && /^[a-f0-9]{128}$/.test(proof), 'Invalid organizer verifier.')
  check(update.unresolved?.length === 0, 'Resolve unmatched spreadsheet cells first.')
  const { exclude } = policy
  check(
    !exclude || (typeof exclude === 'object' && !Object.keys(exclude).length),
    'Exclusions are no longer supported. Remove “exclude” from the policy. Each giver chooses names to avoid.',
  )
  const state = { ...fresh(), fictional: false }
  const { text } = update
  const plan = importList(state, 'previewList', { text })
  check(
    plan.rows.length === update.profiles &&
      plan.history?.added === update.picks &&
      !plan.history.issues.length,
    'Check import counts and conflicts.',
  )
  importList(state, 'loadList', { text, version: plan.version })
  const ids = new Map(Object.entries(state.people).map(([id, p]) => [p.name, id]))
  const account = accountOf(state, ids.get(policy.organizer))
  check(
    account && Object.keys(state.accounts).length === update.emails,
    'Check the organizer and listed accounts.',
  )
  Object.assign(account, { salt, proof, admin: true })
  check(
    Object.values(state.people).every((p) => p.active === null),
    'A new year must have no responses.',
  )
  return { format: 'family-v1', state }
}
