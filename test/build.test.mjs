import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
const buildCommand='node lib/build.mjs'
const run = (env) =>
  spawnSync(buildCommand, { shell: true, env: { PATH: process.env.PATH,SANTA_SETTINGS:"examples/test.json",SANTA_PROJECT:"prj_fictional",SANTA_PREVIEW_PROJECT:"prj_preview", ...env } }).status
test('publication is limited to the configured project and explicitly selected fictional data', () => {
  const env = {
    VERCEL_ENV: 'production',
    VERCEL_PROJECT_ID: 'prj_fictional',
    DRAW_SLOT: 'fictional-check',
    BUILD_ID: 'a'.repeat(40),
  }
  assert.equal(run(env), 0)
  for (const bad of [
    { VERCEL_PROJECT_ID: 'other' },
    { DRAW_SLOT: '' },
    { BUILD_ID: '' },
    { TRIAL_ID: 'preview' },
    { VERCEL_ENV: 'development' },
  ])
    assert.notEqual(run({ ...env, ...bad }), 0)
  assert.equal(
    run({ VERCEL_ENV: 'preview', VERCEL_PROJECT_ID: 'prj_preview' }),
    0,
  )
})
