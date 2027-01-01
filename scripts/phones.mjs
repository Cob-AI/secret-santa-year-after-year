// This local program receives only the approved password verifier on stdin.
// The preview roster, identities and session records never enter the new file.
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { fresh, act } from '../lib/exchange.mjs'
import { reserve, importList } from '../lib/directory.mjs'
import { addPerson, check } from '../lib/common.mjs'

export function phoneFixture({ salt, proof }, { review = false } = {}) {
  check(
    /^[a-f0-9]{32}$/.test(salt) && /^[a-f0-9]{128}$/.test(proof),
    'Expected one valid password verifier.',
  )
  const state = { ...fresh(), fictional: true }
  const person = addPerson(state, 'Snowfall')
  const owner = {
    id: randomUUID(),
    person,
    admin: true,
    email: 'organizer@example.org',
    salt,
    proof,
  }
  state.accounts[owner.id] = owner
  act(state, owner, 'examples', {})
  for (const [id, p] of Object.entries(state.people)) {
    if (id !== person)
      reserve(
        state,
        id,
        p.name.toLowerCase() + '-' + randomBytes(6).toString('hex') + '@example.org',
      )
  }
  if (review) {
    // Synthetic manual update, with different known and unknown years for each tester.
    const text = [
      'Name,Email,2026 name,2025 name,2024 name,2023 name,2022 name',
      'Snowfall,,Nougat,Twinkle,,Cookie?,',
      'Flurry,,Chestnut,,Frost?,,Berry',
      'Twinkle,,Mittens,,Berry,,',
      'Peppermint,,Acorn,,Thistle,,',
    ].join('\n')
    const plan = importList(state, 'previewList', { text })
    check(plan.history.added === 10 && !plan.history.issues.length, 'Check the fictional history.')
    importList(state, 'loadList', { text, version: plan.version })
    return { format: 'fictional-v1', state }
  }
  act(state, owner, 'lock', {})
  act(state, owner, 'generate', {})
  act(state, owner, 'release', { version: state.draft.version })
  return { format: 'fictional-v1', state }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const copy = phoneFixture(JSON.parse(readFileSync(0, 'utf8')), {
      review: process.argv[2] === '--review',
    })
    const file = 'fictional-' + randomUUID() + '.json'
    writeFileSync(new URL('../private/' + file, import.meta.url), JSON.stringify(copy), {
      flag: 'wx',
      mode: 0o600,
    })
    console.log(file)
  } catch {
    console.error(
      'Could not create the test fixture. Check the source account and local directory.',
    )
    process.exitCode = 1
  }
}
