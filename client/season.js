// The season before registration opens, on either side of the yearly rollover. Past picks
// and profiles can still change. Replies and timing can't.
function beforeOpening() {
  return !!me.historyOnly || !!me.registrationClosedUntilOpen
}
function mayReply() {
  return !beforeOpening() && me.phase === 'open'
}
function mayChoose() {
  return mayReply() && !!me.active && !me.retired
}
function mayWithdraw() {
  return !!me.active && (me.phase === 'released' || !!me.repairBlocked)
}
// Home is Register until replies close, then My draw.
function registering() {
  return beforeOpening() || me.phase === 'open'
}
function canManage() {
  return me.role === 'organizer' || !!me.management
}
function dateLabel(day) {
  return new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}
// Plain text, as browser prompts use it too. Escape it in HTML.
function localTime(time, timeZone = site.timeZone) {
  return (
    new Date(time)
      .toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZone,
      })
      // Keeps AM or PM on the same line as its hour.
      .replace(/\s(?=[AP]M$)/, String.fromCharCode(160)) +
    ' ' +
    zoneTime
  )
}
// A date field already holds the group's own time, so it only needs formatting.
const fieldTime = (value) => localTime(value + 'Z', 'UTC')
// No hour left to run, because there is no countdown or it already ended.
const drawsAtOnce = (season) => !site.countdown || !!season.hourElapsed
function stageLabel(season) {
  return {
    ended: 'Season ending',
    open: season.mode === 'default' ? 'Registration is open' : 'Registration is extended',
    decision: 'Waiting for replies',
    paused: timed('Countdown cancelled', 'Scheduled draw cancelled'),
    scheduled: drawsAtOnce(season) ? 'Draw scheduled' : 'Countdown scheduled',
    countdown: 'Draw countdown',
    blocked: 'Draw blocked',
    locked: 'Registration is closed',
    draft: 'Checking the draw',
    released: 'Names have been drawn',
  }[season.stage]
}
// Plain text. The banner escapes it.
function deadlineText(season) {
  const stage = season.stage
  if (stage === 'ended')
    return (
      'There’s no ' + timed('full hour', 'time') + ' left before the next Christmas season.'
    )
  // The hour only runs once. If it ended with a reply missing, the last one draws names.
  if (stage === 'decision')
    return drawsAtOnce(season)
      ? timed('The hour is up. ', '') +
          'Names will be drawn right after the last reply, ' +
          hoursUntil(site.dayEnd) +
          '.'
      : 'The full hour starts after the last reply, ' + hoursUntil(lastStart) + '.'
  if (stage === 'paused')
    return (
      'An admin needs to ' +
      timed('start a new countdown', 'set a new draw time') +
      '. You can still change your reply.'
    )
  // The check at that time decides whether names can go out. Until then this gives the time
  // and promises nothing, in the same words for everyone, even if admins see a warning.
  if (stage === 'scheduled' && drawsAtOnce(season))
    return me.family.some((p) => p.response === 'pending')
      ? 'Names will be drawn ' + localTime(season.start) + ', once everyone has replied.'
      : 'Scheduled for ' + localTime(season.start) + '.'
  if (stage === 'scheduled')
    return (
      'Scheduled for ' +
      localTime(season.start) +
      '. ' +
      (me.family.some((p) => p.response === 'pending')
        ? 'The countdown will wait for all replies.'
        : 'The countdown ends ' + localTime(season.end) + '.')
    )
  if (stage === 'countdown')
    return me.family.some((p) => p.response === 'pending')
      ? 'The hour ends ' +
          localTime(season.end) +
          '. Names can’t be drawn until everyone has replied.'
      : 'The hour ends ' + localTime(season.end) + '. You can change your answer until then.'
  if (stage === 'blocked') return 'No names have gone out. An admin needs to review the draw.'
  if (stage === 'released') {
    if (page === 'manage') return 'Everyone taking part can open “My draw” to see who they drew.'
    // My draw says the rest itself.
    return me.active ? '' : 'This year’s draw is complete.'
  }
  if (stage !== 'open') return 'An admin will let you know when the draw is ready.'
  if (openEnded(season))
    return (
      'Open until everyone replies' +
      (season.checkInMs ? ' and the deadline on ' + dateLabel(season.deadline) : '') +
      '.'
    )
  return (
    'Register by ' +
    dateLabel(season.deadline) +
    ' at ' +
    clock(site.dueTime) +
    ' ' +
    zoneTime +
    '.'
  )
}
function remaining() {
  const seconds = Math.max(0, Math.ceil((seasonDeadline - Date.now()) / 1000))
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}
const openEnded = (season) => season.mode === 'all'
const eventYear = () => (me.historyOnly ? me.year + 1 : me.year)
// The season itself always turns over on December 26. Registration can open later.
const openingDay = (year = eventYear()) =>
  dateLabel((site.opening >= '12-26' ? year - 1 : year) + '-' + site.opening)
function eventDates(reply = '') {
  const season = me.season,
    early = beforeOpening(),
    zone = esc(zoneTime)
  if (!season && !early && !reply) return ''
  const row = (label, value, detail) =>
    '<div><dt>' +
    label +
    '</dt><dd>' +
    value +
    (detail ? '<small>' + detail + '</small>' : '') +
    '</dd></div>'
  let closes = ''
  // Once replies run late or a countdown is set, the date no longer applies.
  // Before registration opens, it's the upcoming deadline.
  if (season) {
    if (['ended', 'locked', 'draft', 'released'].includes(season.stage))
      closes = row('Registration', 'Closed')
    else if (!early && season.stage !== 'open') closes = row('Registration', 'Still open')
    else if (openEnded(season)) closes = row('Registration', 'Extended')
    else if (season.deadline)
      closes = row('Register by', dateLabel(season.deadline), clock(site.dueTime) + ' ' + zone)
  }
  return (
    '<dl class="dates">' +
    (season || early
      ? row(
          early ? 'Registration opens' : 'Registration opened',
          openingDay(),
          '12 a.m. ' + zone,
        )
      : '') +
    closes +
    (reply ? row('My&nbsp;reply', reply) : '') +
    '</dl>'
  )
}
function eventCard() {
  return (
    '<div class="card event"><h2>' +
    eventYear() +
    ' ' +
    esc(site.eventTitle) +
    '</h2>' +
    seasonBanner(true) +
    eventDates() +
    '</div>'
  )
}
// The only place a single year's exception appears. Without one, nothing shows.
function specialRule() {
  const rule = me.specialRule
  if (rule?.year !== eventYear()) return ''
  return (
    '<div class="card special-rule"><p class="season-label">' +
    esc(rule.year) +
    ' only</p><h2>' +
    esc(rule.title) +
    '</h2><p>' +
    esc(rule.text) +
    '</p></div>'
  )
}
function seasonBanner(dated = false) {
  if (me.repairBlocked)
    return (
      '<div class="season-banner attention"><strong>The draw is being updated</strong><p>Someone withdrew.' +
      (me.active
        ? (me.redraw?.invited || me.redraw?.mandatory ? '' : ' You don’t need to do anything.') +
          ' You can see your draw again once this is settled.'
        : '') +
      '</p></div>'
    )
  if (!me.season || beforeOpening() || ['history', 'before'].includes(me.season.stage)) return ''
  const stage = me.season.stage
  const alert = ['decision', 'blocked', 'paused'].includes(stage)
  // The date rows already show a fixed deadline.
  const text = dated && stage === 'open' && !openEnded(me.season) ? '' : deadlineText(me.season)
  // Before the normal deadline, the date says it all.
  const single = text && stage === 'open' && me.season.mode === 'default'
  return (
    '<div class="season-banner' +
    (alert ? ' attention' : stage === 'countdown' ? ' ticking' : '') +
    '"><strong>' +
    esc(single ? text : stageLabel(me.season)) +
    '</strong>' +
    (stage === 'countdown'
      ? '<span class="remaining" role="timer">' + remaining() + '</span>'
      : '') +
    (text && !single ? '<p>' + esc(text) + '</p>' : '') +
    '</div>'
  )
}
