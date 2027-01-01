// Browser alerts contain no names, draw results or cancellation text.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
// A new version replaces the old one at once. It never handles page requests.
self.addEventListener('install', () => self.skipWaiting())
// Tell the waiting page whether the browser accepted the display request.
async function reportTest(testId, shown) {
  if (!uuid.test(testId)) return
  const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  for (const page of pages) page.postMessage({ type: 'alert-test', testId, shown })
}
self.addEventListener('push', (event) => {
  const text = event.data?.text() ?? '',
    type = text.startsWith('test:') ? 'test' : text,
    testId = type === 'test' ? text.slice(5) : ''
  const body =
    type === 'test'
      ? 'Test notification received. This device can receive ' + site.brand + ' alerts.'
      : type === 'cancelled'
        ? 'An admin cancelled the ' +
          (site.countdown ? 'countdown' : 'scheduled draw') +
          '. Sign in to see why.'
        : type === 'missing'
          ? 'A reply was missing at the draw check. See the latest replies.'
          : type === 'redraw'
            ? 'Someone withdrew. Sign in to see the redraw status.'
            : type === 'redrawFollowup'
              ? 'No valid draw after 48 hours. Sign in to see your options.'
              : type === 'redrawn'
                ? 'The draw was updated. Sign in to share the news.'
                : type === 'earlyVote'
                  ? 'An admin suggested an early ' +
                    (site.countdown ? 'countdown' : 'draw') +
                    '. Sign in and open “Admin” to vote.'
                  : type === 'fullVote'
                    ? 'An admin suggested a full redraw. Sign in and open “Admin” to vote.'
                    : 'The draw needs attention. Sign in and open “Admin”.'
  event.waitUntil(
    self.registration
      .showNotification(site.brand + (type === 'test' ? ' · Test' : ''), {
        body,
        tag: 'christmas-' + type,
        // A repeated test alerts again instead of quietly replacing the last one.
        renotify: type === 'test',
      })
      .then(
        () => reportTest(testId, true),
        (error) => {
          if (!uuid.test(testId)) throw error
          return reportTest(testId, false)
        },
      ),
  )
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(self.clients.openWindow(self.location.origin + '/'))
})
