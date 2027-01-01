const voteButton = (vote, label, disabled = false) =>
  '<button type="button" class="light" data-vote="' +
  vote +
  '" ' +
  (disabled ? 'disabled' : '') +
  '>' +
  label +
  '</button>'
// Each kind of vote has its own rule. Until the super admin changes it, everyone agrees.
const voteRule = (kind) => (me.voteRules?.[kind] === 'majority' ? 'majority' : 'all')
// Who has to agree, for the middle of a sentence. Signed out, the group's choice isn't known.
function voters(kind) {
  if (!me.id) return 'enough admins'
  return voteRule(kind) === 'majority' ? 'more than half of all admins' : 'all admins'
}
const earlyTitle = timed('Start the countdown early?', 'Draw names early?')
// Every vote still open among admins. The badge, the notice, Admin and the sheet all
// read this, so they always agree.
function openVotes() {
  if (!canManage()) return []
  const early = me.management?.earlyVote,
    full = redrawing() && me.redraw.admin
  const vote = (kind, id, title, ballot, admins, possible) => ({
    kind,
    key: kind + ':' + id,
    title,
    // Needing everyone is clear from the count. Only a lower number has to be said.
    agreed:
      ballot.votes +
      ' of ' +
      admins +
      ' admins agree' +
      (ballot.required < admins ? ' · ' + ballot.required + ' needed' : ''),
    // A vote against can still change, but nobody is waiting for it.
    needed: possible && !ballot.myVote && !ballot.myNo,
  })
  return [
    early && vote('early', early.id, earlyTitle, early, early.voters, true),
    full?.votes > 0 &&
      vote('full', me.redraw.id, 'Redraw for everyone?', full, full.admins, !!full.canFull),
  ].filter(Boolean)
}
const voteRow = ({ kind, title, agreed, needed }) =>
  '<div class="vote-row"><p><strong>' +
  title +
  '</strong><small>' +
  agreed +
  '</small></p><button type="button" class="' +
  (needed ? '' : 'light') +
  '" data-ballot="' +
  kind +
  '" aria-haspopup="dialog">' +
  (needed ? 'Vote' : 'See the vote') +
  '</button></div>'
// In Admin an open vote sits beside what it changes, even after your own vote.
const voteBeside = (kind) =>
  openVotes()
    .filter((vote) => vote.kind === kind)
    .map(voteRow)
    .join('')
// Where your own vote stands, and what the rest could still do.
function voteState(kind, { votes, myVote, myNo }) {
  if (myVote)
    return votes > 1
      ? 'You can take back your vote until this is decided.'
      : 'Yours is the only vote in favour, so taking it back ends this.'
  return (
    (myNo ? 'You voted against this. You can still change your vote. ' : '') +
    capital(voters(kind)) +
    ' must agree. ' +
    (voteRule(kind) === 'majority'
      ? 'If that’s no longer possible, the vote ends and '
      : 'One vote against ends it, and ') +
    (kind === 'early'
      ? 'the normal draw timing stays the same.'
      : 'the current redraw carries on.')
  )
}
// What is being decided, then the controls. The same wherever the sheet was opened.
function voteDetails({ kind, agreed }) {
  if (kind === 'early') {
    const ballot = me.management.earlyVote,
      { by, start } = ballot,
      begins = start
        ? esc(localTime(start))
        : 'As soon as the vote passes, ' + esc(hoursUntil(lastStart))
    return (
      '<p>' +
      esc(by) +
      timed(' suggested starting', ' suggested drawing names') +
      ' before replies are due.</p><dl class="card facts">' +
      timed(
        fact('Countdown starts', begins) +
          fact('Names are drawn', start ? esc(localTime(start + 3600000)) : 'One hour later'),
        fact('Names are drawn', begins),
      ) +
      fact('Replies are due', esc(localTime(me.season.dueAt))) +
      fact('Votes so far', agreed) +
      '</dl>' +
      (me.family.some((p) => p.response === 'pending')
        ? '<p class="muted">The ' +
          timed('countdown', 'draw') +
          ' also waits until everyone has replied.</p>'
        : '') +
      '<p class="muted">' +
      voteState(kind, ballot) +
      '</p><div class="vote-actions">' +
      (ballot.myVote
        ? '<button type="button" class="light" data-early="no">Take back my vote</button>'
        : yesNo('early', earlyTitle, ballot.myNo ? 'no' : '')) +
      '</div>'
    )
  }
  const { overdue, admin } = me.redraw
  return (
    '<p>Someone withdrew. This gives everyone a different name right away, including anyone who said “No”.</p>' +
    '<dl class="card facts">' +
    fact('Votes so far', agreed) +
    '</dl>' +
    (!overdue && (admin.valid || admin.possible)
      ? '<p class="muted">Waiting is best. It changes the fewest names.</p>'
      : '') +
    (admin.canFull ? '' : '<p class="muted">This isn’t possible right now.</p>') +
    '<p class="muted">' +
    voteState(kind, admin) +
    '</p><div class="vote-actions">' +
    (admin.myVote
      ? voteButton('no', 'Take back my vote')
      : voteButton('yes', 'Agree to a full redraw', !admin.canFull) +
        (admin.myNo ? '' : voteButton('no', 'Vote against it'))) +
    '</div>'
  )
}
// Above every page but Admin, and outside main so changing pages never drops it.
const voteBar = document.createElement('div')
voteBar.className = 'votes'
voteBar.setAttribute('role', 'status')
main.before(voteBar)
let votesShown = ''
// Admin has the whole warning. Everywhere else this leads there.
const warningRow = () =>
  '<div class="vote-row draw-notice"><p><strong>The draw can’t work yet</strong>' +
  '<small>No names can go out. See how to fix it.</small></p>' +
  nav('manage', 'Open Admin', '') +
  '</div>'
function showVotes(open = openVotes(), causes = drawCauses()) {
  const needed = open.filter((vote) => vote.needed),
    // Register already says when the final check has blocked the draw.
    warned = causes && !(page === 'home' && me.season.stage === 'blocked'),
    notice =
      page === 'manage' ? '' : (warned ? warningRow() : '') + needed.map(voteRow).join(''),
    reasons = [
      needed.length && 'Your vote is needed',
      causes && 'The draw needs attention',
    ].filter(Boolean),
    tab = $('header nav [data-page=manage]'),
    sheet = $('.vote-sheet')
  tab?.classList.toggle('badge', reasons.length > 0)
  if (tab && reasons.length) {
    $('#vote-needed').textContent = reasons.join('. ')
    tab.setAttribute('aria-describedby', 'vote-needed')
  } else tab?.removeAttribute('aria-describedby')
  // Writing the same notice again would announce it twice.
  if (notice !== votesShown) voteBar.innerHTML = votesShown = notice
  if (!sheet) return
  const vote = open.find(({ key }) => key === sheet.dataset.key)
  if (vote) return fillVote(sheet, vote)
  sheet.remove()
  if (!me.id) return
  message('This vote has closed.')
  main.focus({ preventScroll: true })
}
function fillVote(sheet, vote) {
  const body = sheet.querySelector('.vote-body'),
    details = voteDetails(vote),
    focused = body.contains(document.activeElement)
  if (sheet.details === details) return
  body.innerHTML = sheet.details = details
  if (focused) sheet.querySelector('h2').focus()
}
function openVote(kind) {
  const vote = openVotes().find((item) => item.kind === kind)
  if (!vote) return
  const sheet = document.createElement('dialog')
  sheet.className = 'help-sheet vote-sheet'
  sheet.dataset.key = vote.key
  sheet.setAttribute('aria-labelledby', 'vote-title')
  sheet.innerHTML =
    '<div class="sheet-head"><h2 id="vote-title" tabindex="-1">' +
    vote.title +
    '</h2><button type="button" class="link">Close</button></div>' +
    '<div class="vote-body"></div><p class="problem" role="alert"></p>'
  fillVote(sheet, vote)
  sheet.querySelector('.sheet-head button').onclick = () => sheet.close()
  sheet.onclose = () => {
    if (!sheet.isConnected) return
    sheet.remove()
    const opener = $('[data-ballot=' + kind + ']') || main
    opener.focus({ preventScroll: true })
  }
  // Outside main, so it stays open and current while the page behind it refreshes.
  document.body.append(sheet)
  sheet.showModal()
  sheet.querySelector('h2').focus()
}
// The super admin's only voting settings. Neither changes under a draw or vote already
// on its way.
function voteRuleControls() {
  if (!me.management?.owner || !me.season) return ''
  // The page being replaced is still there, so an open section stays open.
  const open = $('.vote-rules')?.open,
    held =
      me.phase !== 'open' ||
      me.season.stage === 'countdown' ||
      !!me.season.start ||
      !!me.management.earlyVote ||
      redrawing() ||
      !!me.repairBlocked
  const choice = (kind, label) =>
    select(
      label,
      kind + 'Rule',
      [
        ['all', 'All admins'],
        ['majority', 'More than half of all admins'],
      ],
      voteRule(kind),
      'data-vote-rule="' + kind + '" ' + (held ? 'disabled' : ''),
    )
  return (
    '<details class="vote-rules" ' +
    (open ? 'open' : '') +
    '><summary>Voting</summary><p class="muted">' +
    (held
      ? 'You can change these while registration is open, with no draw scheduled and no vote under way.'
      : 'Choose who must agree. Changes save automatically.') +
    '</p>' +
    choice('early', timed('Early countdown', 'Early draw')) +
    choice('full', 'Full redraw') +
    '</details>'
  )
}
async function saveVoteRule(field) {
  const kind = field.dataset.voteRule
  await perform('setVoteRule', { kind, rule: field.value })
  // Still on the page, so nothing was saved. Show the rule in force.
  if (field.isConnected) field.value = voteRule(kind)
}
// Kept apart from the page, so a redraw never loses alert progress or a result.
// Another person starts afresh, and work begun for the last one can't change it.
let alertState = {},
  alertTest = null
const alertsSupported = () =>
  'serviceWorker' in navigator && 'Notification' in window && 'PushManager' in window
