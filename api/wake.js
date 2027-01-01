import { handleCallback } from '@vercel/queue'
import handler from './[op].js'
import { domain } from '../lib/production.mjs'

// Messages carry a clock time only. A delayed or duplicated callback can
// only recheck the current event, never force a draw or select its roster.
const fetch = handleCallback(async (message) => {
  if (!Number.isFinite(message?.at)) return
  const result = await handler.fetch(
    new Request('https://' + domain + '/api/daily', {
      headers: { authorization: 'Bearer ' + process.env.CRON_SECRET },
    }),
  )
  if (!result.ok) throw Error('Calendar check unavailable')
})
export default { fetch }
