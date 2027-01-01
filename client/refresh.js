// A long timeout overflows in browsers. Wake locally in chunks, with no
// polling, then ask the server for the new season when the boundary arrives.
let seasonTimer, seasonDeadline, redrawDeadline
function scheduleSeasonRefresh() {
  clearTimeout(seasonTimer)
  const now = Date.now(),
    // An overdue redraw has no boundary left to wait for.
    replies = redrawing() && me.redraw.remainingMs > 0 ? me.redraw.remainingMs : Infinity,
    season = me.changesInMs ? Math.min(me.season?.checkInMs || Infinity, me.changesInMs) : Infinity,
    next = Math.min(season, replies)
  redrawDeadline = replies === Infinity ? 0 : now + replies
  seasonDeadline = next === Infinity ? 0 : now + next
  checkSeasonTime()
}
function checkSeasonTime() {
  if (!seasonDeadline) return
  clearTimeout(seasonTimer)
  const left = seasonDeadline - Date.now()
  if (left > 0) seasonTimer = setTimeout(checkSeasonTime, Math.min(left, 2_000_000_000))
  else if (busy || pendingSave || choiceSave || $('.help-sheet form[data-dirty], .profile-sheet'))
    seasonTimer = setTimeout(checkSeasonTime, 250)
  else {
    seasonDeadline = 0
    perform('refresh')
  }
}
setInterval(() => {
  if (document.hidden) return
  if (me.season?.stage === 'countdown')
    for (const timer of document.querySelectorAll('.remaining')) timer.textContent = remaining()
  for (const timer of document.querySelectorAll('.redraw-left')) timer.textContent = redrawLeft()
}, 1000)
// Refresh only a visible signed-in page. Never overwrite an unfinished
// form. A private reveal stays until something changes, then it is hidden.
let checking = false
// Preferences keep their own draft, so they never hold back a new season stage.
const occupied = () =>
  busy ||
  pendingSave ||
  choiceSave ||
  document.hidden ||
  // An open vote updates in place.
  $('dialog:not(.picker, .vote-sheet)') ||
  $('form[data-dirty]:not([data-op=choose])')
async function refreshAttendance() {
  if (checking || !me.id || (!me.season && me.phase === 'open')) return
  if (page === 'history' || occupied()) return
  const original = me,
    { mine } = me
  checking = true
  try {
    const next = await api('view')
    // A save that finished meanwhile is newer than this view.
    if (me !== original || me.mine !== mine || occupied()) return
    const signature = (v) =>
      JSON.stringify([
        v.id,
        v.year,
        v.phase,
        v.active,
        !!v.repairBlocked,
        v.drawUpdated,
        // The time left always differs, so it says nothing new.
        v.redraw && { ...v.redraw, remainingMs: 0 },
        v.season?.stage,
        v.season?.start,
        v.season?.deadline,
        v.season?.extensionFrom,
        v.season?.mode,
        v.season?.dueAt,
        v.season?.beforeDue,
        v.season?.hourElapsed,
        v.management?.version,
        v.management?.earlyVote,
        v.management?.adminCount,
        v.voteRules,
        v.management?.contacts && Object.values(v.management.contacts).map((p) => p.linked),
        v.directory?.map((p) => p.linked),
        v.rosterVersion,
        v.management?.devices,
        v.management?.deviceIds,
        v.family,
        v.mine && choiceTerms(v.mine),
      ])
    const warned = (v) => JSON.stringify(v.management?.drawWarning)
    if (signature(next) === signature(original)) {
      if (warned(next) === warned(original)) return
      // Only the early warning changed. Away from Admin nothing else needs drawing again,
      // so whatever is in use stays as it is.
      if (page !== 'manage') {
        me.management.drawWarning = next.management.drawWarning
        return showVotes()
      }
    }
    const revealed = $('.answer')
    const expanded = Array.from(
      document.querySelectorAll('details[open]>summary'),
      (el) => el.textContent,
    )
    showView(next, true)
    if (revealed) {
      window.scrollTo(0, 0)
      main.focus({ preventScroll: true })
    }
    for (const el of document.querySelectorAll('details>summary'))
      if (expanded.includes(el.textContent)) el.parentElement.open = true
  } catch {
    message(
      'Couldn’t refresh replies. Check your connection and refresh before making a change.',
      true,
    )
  } finally {
    checking = false
  }
}
// Spend private reads only on an active page. A pending timer still
// refreshes at its exact boundary even after the page has been idle.
let lastInteraction = Date.now()
for (const event of ['pointerdown', 'keydown'])
  document.addEventListener(event, () => {
    lastInteraction = Date.now()
  })
setInterval(() => {
  if (
    (!beforeOpening() || page === 'manage') &&
    (['open', 'released'].includes(me.phase) || me.repairBlocked) &&
    (Date.now() - lastInteraction < 900000 || me.season?.stage === 'countdown' || $('.answer'))
  )
    refreshAttendance()
}, 60000)
const channel =
  typeof BroadcastChannel === 'function' ? new BroadcastChannel('christmas-access') : null
// Another account may be signed in now, so nothing may hold up this reload.
function startOver() {
  choiceDraft = null
  $('.profile-sheet')?.remove()
  window.location.reload()
}
channel?.addEventListener('message', startOver)
window.addEventListener('online', () => {
  if (choiceDraft && $('form[data-op=choose]')) saveChoices()
})
window.addEventListener('beforeunload', (e) => {
  if (choicesAtRisk() || unsavedProfile() || $('.profile-sheet')?.past?.edits.size)
    e.preventDefault()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) closeTip()
  if (document.hidden && $('.answer')) render()
  if (!document.hidden) {
    lastInteraction = Date.now()
    checkSeasonTime()
    refreshAttendance()
  }
})
window.addEventListener('pagehide', () => {
  clearTimeout(seasonTimer)
  seasonDeadline = 0
  pendingFeedback.clear()
  closeTip()
  releasePicker()
  choiceDraft = choiceBaseline = lostPicker = replyOrder = null
  choiceUnsure = []
  alertState = {}
  main.replaceChildren()
  $('header').replaceChildren()
  message('')
  me = {}
  showVotes()
})
// Module scripts run after parsing. Start sign-in without waiting for the artwork.
// A back/forward cache restore needs its own session check after pagehide.
window.addEventListener('pageshow', (event) => {
  if (event.persisted) perform('refresh')
})
perform('refresh')
