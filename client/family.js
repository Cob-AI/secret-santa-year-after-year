function familyReplies() {
  if (!me.family) return ''
  const groups = beforeOpening()
    ? [[null, 'Everyone']]
    : [
        ['in', replyLabels.in],
        ['out', replyLabels.out],
        ['pending', replyLabels.pending],
      ]
  const group = (response, label) => {
    const list = me.family.filter((p) => !response || p.response === response).sort(byName)
    return (
      '<div class="reply-group"><h3>' +
      label +
      ' · ' +
      list.length +
      '</h3>' +
      (list.length
        ? '<ul class="card">' +
          list
            .map(
              (p) =>
                '<li><span>' +
                esc(p.name) +
                (p.id === me.id ? ' (you)' : '') +
                submittedBy(p) +
                '</span>' +
                (roleName[p.role] ? '<small>' + roleName[p.role] + '</small>' : '') +
                '</li>',
            )
            .join('') +
          '</ul>'
        : '') +
      '</div>'
    )
  }
  return (
    '<div class="family-list">' +
    groups.map(([value, label]) => group(value, label)).join('') +
    '</div><p class="foot">Only signed-in ' +
    kin('family', 'members') +
    ' can see this. Preferences are private, and only admins can see your past picks.</p>' +
    btn('refresh', 'Refresh list', 'light')
  )
}
// During a redraw, “replies” would sound like answers to the private question.
const familyTitle = () =>
  beforeOpening()
    ? esc(groupTab) + ' roster'
    : redrawing()
      ? 'Who’s taking part'
      : esc(groupTab) + ' replies'
// The first day replies could still move to, or null once none is left. An older server
// doesn't say, so there it's the day after the current deadline.
function extensionStart() {
  const { deadline, extensionFrom } = me.season
  if (extensionFrom !== undefined) return extensionFrom
  const next = new Date(deadline + 'T12:00:00Z')
  next.setUTCDate(next.getUTCDate() + 1)
  return next.toISOString().slice(0, 10)
}
function extensionFields(mode) {
  if (mode === 'all')
    return '<p class="muted">Everyone on the roster needs an answer. Admins can reply for them.</p>'
  return (
    field(
      'New deadline',
      'date',
      'date',
      'min="' + extensionStart() + '" max="' + me.year + '-12-24"',
    ) +
    '<p class="muted">Replies are due by ' +
    clock(site.dueTime) +
    ' ' +
    esc(zoneTime) +
    '.</p>'
  )
}
function extensionNote(mode) {
  if (mode === 'all' || !me.family.some((p) => p.response === 'pending')) return ''
  return '<p class="muted">People can still reply late. The draw waits for everyone.</p>'
}
function seasonManagement() {
  const checks =
      mayReply() && me.season?.stage === 'blocked' ? me.management.health || me.health : null,
    problem = drawProblem(checks),
    // The final check has its own message, so the early warning steps aside for it.
    warning = problem ? '' : drawWarning(),
    timing = voteBeside('early') + attendanceControls() + cancelCountdown()
  // The problem has the same heading, so it stands in for the banner until it's fixed.
  // With a reply missing, nothing can say yet that a draw will work.
  const banner = problem
    ? ''
    : !checks || warning
      ? seasonBanner()
      : me.family.some((p) => p.response === 'pending')
        ? '<div class="season-banner attention"><strong>Waiting for replies</strong><p>Once everyone has replied, you’ll see here if a draw can work.</p></div>'
        : '<div class="season-banner"><strong>Ready to try again</strong><p>A draw can work now. ' +
          timed('Start a new countdown', 'Start the draw again') +
          ' when you’re ready.</p></div>'
  return (
    (beforeOpening()
      ? '<div class="season-banner"><strong>Christmas ' +
        eventYear() +
        ' registration opens ' +
        openingDay() +
        '.</strong><p>Draw timing controls appear here that day.</p></div>'
      : redrawStatus() ||
        problem +
          warning +
          // What changes the timing sits right under it.
          (timing
            ? '<div class="card list docked" id="draw-timing">' + banner + timing + '</div>'
            : banner)) + adminRoster()
  )
}
