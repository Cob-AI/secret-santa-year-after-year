import {site} from './config.mjs'
import { requireThat } from './common.mjs'

export const project = process.env.SANTA_PROJECT
export const domain = site.publicUrl ? new URL(site.publicUrl).host : ''
export const testEmail = (value) =>
  typeof value === 'string' && /^[^@\s]+@example\.org$/i.test(value.trim())
export const familySlot = (slot) => typeof slot === 'string' && slot.startsWith('family-')
export function dataPath(slot) {
  requireThat(/^[a-z0-9-]{1,48}$/.test(slot || ''))
  return (familySlot(slot) ? 'family/' : 'fictional/') + slot + '/state.json'
}

export function productionPath(env, url, signedClock = false) {
  requireThat(
    !!project && !!domain && env.VERCEL_PROJECT_ID === project &&
      (url.origin === 'https://' + domain ||
        (signedClock && env.VERCEL_URL && url.origin === 'https://' + env.VERCEL_URL)) &&
      /^[a-f0-9]{40}$/.test(env.BUILD_ID || '') &&
      !env.TRIAL_ID &&
      !env.OPERATOR_DIGEST,
  )
  return dataPath(env.DRAW_SLOT)
}
