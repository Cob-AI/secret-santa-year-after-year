import { get, put } from '@vercel/blob'
import { send } from '@vercel/queue'
import { hosted } from '../lib/hosted.mjs'

async function wake(at) {
  const delaySeconds = Math.max(1, Math.ceil((at - Date.now()) / 1000))
  await send(
    'christmas-clock',
    { at },
    {
      delaySeconds,
      retentionSeconds: 604800,
      idempotencyKey: 'christmas-' + process.env.BUILD_ID + '-' + at,
    },
  )
}
export default { fetch: hosted(process.env, { get, put, wake }) }
