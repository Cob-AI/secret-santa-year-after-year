function cancelCountdown() {
  if (!mayReply() || !timingSet()) return ''
  // With no hour left to run, only the draw itself is left to cancel.
  const label = drawsAtOnce(me.season) ? 'Cancel scheduled draw' : 'Cancel countdown'
  return (
    '<details class="timer-controls"><summary>' +
    label +
    '</summary>' +
    form(
      'setWindow',
      '<input name="mode" type="hidden" value="cancel">' +
        field('Why are you cancelling?', 'reason', 'text', 'maxlength="400"') +
        '<small>Only admins see the reason.' +
        timed(' Restarting gives everyone a full hour.', '') +
        '</small>',
      label,
    ) +
    '</details>'
  )
}
// A countdown that would start before replies are due is only a suggestion to the other
// admins. A later one never is, even when it's chosen early. Nothing may say it has
// started until the season itself does.
const mayNeedVote = () => !!me.season.beforeDue && me.management.adminCount > 1
// Without a time, this means starting now, or at the next allowed hour.
function needsVote(start) {
  const { dueLocal, dueAt, nextAllowed } = me.season
  if (!mayNeedVote()) return false
  // The field and dueLocal are both the group's time in one format, so they compare as text.
  if (start) return start < dueLocal
  return !nextAllowed || new Date(nextAllowed) < new Date(dueAt)
}
const scheduleLabel = (start) =>
  start && needsVote(start) ? 'Suggest this time' : timed('Schedule start', 'Schedule draw')
// The due time, or the closest time that day when a start is allowed.
function usualStart({ beforeDue, dueLocal }) {
  if (!beforeDue || !dueLocal) return ''
  const [day, time] = dueLocal.split('T')
  return day + 'T' + (time > lastStart ? lastStart : time < site.dayStart ? site.dayStart : time)
}
function startControls(pending) {
  const { nextAllowed, stage } = me.season
  // One suggestion at a time. The open vote takes this place. With no hour left to run,
  // the last reply draws names by itself, so there is nothing to start.
  if (me.management.earlyVote || (drawsAtOnce(me.season) && stage === 'decision')) return ''
  const early = needsVote(),
    // Filled in, so usually only the day or the time needs changing.
    start = usualStart(me.season)
  const startLabel = early
    ? timed('Suggest an early start', 'Suggest an early draw')
    : nextAllowed
      ? 'Queue for ' + esc(localTime(nextAllowed))
      : timed('Start countdown now', 'Draw names now')
  return (
    '<details class="closing" ' +
    // After a cancellation, nothing moves until an admin sets another countdown.
    (stage === 'paused' ? 'open' : '') +
    '><summary>' +
    timed('Start or schedule a countdown', 'Draw names or schedule the draw') +
    '</summary><button data-start ' +
    (pending ? 'disabled' : '') +
    '>' +
    startLabel +
    '</button>' +
    withTip(
      '<p class="muted">' +
        (pending
          ? 'Everyone must reply first. You can still schedule it.'
          : early
            ? capital(voters('early')) +
              ' must agree. ' +
              timed('Names are drawn an hour after it starts.', 'Then names are drawn.')
            : timed('Names are drawn after 60 minutes.', 'Registration closes right away.')) +
        '</p>',
      'countdown',
    ) +
    form(
      'setWindow',
      '<input type="hidden" name="mode" value="schedule">' +
        field(
          timed('Start in ', 'Draw in ') + esc(zoneTime),
          'start',
          'datetime-local',
          'value="' + start + '"',
        ) +
        '<p class="muted">Choose ' +
        clock(site.dayStart) +
        ' to ' +
        clock(lastStart) +
        ' ' +
        (mayNeedVote() ? 'Before replies are due, ' + voters('early') + ' must agree. ' : '') +
        timed(
          'Once everyone replies, names are drawn after a full hour.',
          'The draw waits until everyone has replied.',
        ) +
        '</p>',
      scheduleLabel(start),
    ) +
    '</details>'
  )
}
function attendanceControls() {
  if (!me.season || timingSet() || !mayReply()) return ''
  const pending = me.family.some((p) => p.response === 'pending')
  const modes = [
    extensionStart() && ['date', 'Until a later date'],
    pending && ['all', 'Until everyone replies'],
  ].filter(Boolean)
  const mode = modes[0]?.[0]
  return (
    cancelNote() +
    startControls(pending) +
    (mode
      ? '<details><summary>Extend registration</summary>' +
        form(
          'setWindow',
          select('Keep replies open', 'mode', modes) +
            '<div id="extension-fields">' +
            extensionFields(mode) +
            extensionNote(mode) +
            '</div>',
          'Save extension',
        ) +
        '</details>'
      : '')
  )
}
const roleName = { owner: 'Super admin', admin: 'Admin', member: '' }
function byName(a, b) {
  return a.name.localeCompare(b.name)
}
