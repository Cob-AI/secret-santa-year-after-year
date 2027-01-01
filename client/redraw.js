const redrawing = () => me.redraw?.status === 'pending'
// The latest redraw decides. An earlier change says nothing about this one.
const drawChanged = () =>
  !!me.active && me.phase === 'released' && !!(me.redraw?.changed ?? me.drawUpdated)
function redrawLeft() {
  const seconds = Math.max(0, Math.ceil((redrawDeadline - Date.now()) / 1000))
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((part) => String(part).padStart(2, '0'))
    .join(':')
}
const yesNo = (key, label, current) =>
  '<div class="choices" role="group" aria-label="' +
  label +
  '">' +
  [
    ['yes', 'Yes'],
    ['no', 'No'],
  ]
    .map(
      ([value, text]) =>
        '<button type="button" data-' +
        key +
        '="' +
        value +
        '" aria-pressed="' +
        (value === current) +
        '">' +
        text +
        '</button>',
    )
    .join('') +
  '</div>'
// Your own part in a redraw. It never says who else is involved.
function redrawCard() {
  const { redraw } = me
  const card = (body, style = '') =>
    '<div class="card redraw-card ' + style + '">' + body + '</div>'
  if (drawChanged())
    return card(
      '<h2>Your draw changed</h2><p>' +
        (redraw?.displaced
          ? 'Your recipient withdrew, so we found you a new name. '
          : redraw?.mandatory
            ? 'The draw couldn’t work without changing your name. '
            : '') +
        (page === 'home' ? 'Tap' : 'Open “My draw” and tap') +
        ' “See my draw”. Any earlier name no longer counts.</p>' +
        (page === 'home' ? '' : nav('home', 'Open My draw', '')),
      'changed',
    )
  if (!redrawing())
    return (redraw?.mandatory || redraw?.reply === 'yes') && me.active && me.phase === 'released'
      ? card('<h2>Your draw is settled</h2><p>You still have the same name.</p>')
      : ''
  if (redraw.mandatory)
    return card(
      '<h2>' +
        (redraw.displaced ? 'Your recipient withdrew' : 'Your draw has to change') +
        '</h2><p>' +
        (redraw.displaced
          ? ''
          : 'Someone withdrew, and the draw can’t work without this change. ') +
        'We’re finding you a new name. There’s nothing to answer. Check back here to see it.</p>',
      'urgent',
    )
  if (redraw.invited)
    return card(
      withTip('<h2>Someone has withdrawn</h2>', 'different') +
        '<p>Open to drawing a different name?</p>' +
        yesNo('redraw', 'Open to drawing a different name?', redraw.reply) +
        (redraw.overdue
          ? ''
          : '<p class="muted">Time left · <span class="redraw-left" role="timer">' +
            redrawLeft() +
            '</span></p>') +
        '<p class="muted">You can change your answer until this is settled.</p>',
    )
  // Saying No ends the offer, so there is nothing left to change.
  if (redraw.remoteDeclined)
    return card(
      '<h2>You said “No” to joining remotely</h2><p>You don’t need to do anything.</p>',
    )
  if (redraw.remoteOffer)
    return card(
      '<h2>Would you like to join remotely?</h2>' +
        '<p>You’d give one gift and get one without being there in person. Saying “No” ends this offer.</p>' +
        yesNo('remote', 'Would you like to join remotely?', ''),
    )
  return ''
}
// Points every admin to Redraw status. It never says who is involved.
function redrawFollowup() {
  if (!me.redraw?.admin) return ''
  const [title, text, label] = !redrawing()
    ? [
        'The redraw is done',
        'Share the update with the ' + kin('family', 'group') + '.',
        'Open Admin',
      ]
    : me.redraw.overdue
      ? [
          'The redraw needs an admin',
          'There’s no valid draw after 48 hours. Replies are still open.',
          'See the options',
        ]
      : ['A redraw is under way', 'Someone withdrew. Follow it in “Admin”.', 'See redraw status']
  return (
    '<div class="card redraw-card"><h2>' +
    title +
    '</h2><p>' +
    text +
    '</p>' +
    nav('manage', label, redrawing() && me.redraw.overdue ? '' : 'light') +
    '</div>'
  )
}
// Totals only. Names appear when the server sends them, which is only to the super
// admin after the deadline.
function redrawStatus() {
  const { redraw } = me,
    admin = redraw?.admin
  if (!admin) return ''
  const counts = admin.invited
    ? '<p class="redraw-invited">Invited to help · <strong>' +
      admin.invited +
      '</strong></p><dl class="counts">' +
      [
        ['in', 'Yes', admin.yes],
        ['out', 'No', admin.no],
        ['pending', 'No reply', admin.pending],
      ]
        .map(
          ([style, label, count]) =>
            '<div class="' + style + '"><dt>' + label + '</dt><dd>' + count + '</dd></div>',
        )
        .join('') +
      '</dl>'
    : redrawing()
      ? '<p class="redraw-invited">Nobody is invited to help right now.</p>'
      : ''
  if (!redrawing()) {
    const results = {
      full: 'Everyone taking part has a different name.',
      remote: 'Someone joined remotely. Any name changes were kept to a minimum.',
    }
    return (
      '<article class="card redraw-status done"><h2>The draw is updated</h2><p>' +
      (results[redraw.kind] || 'We changed as few names as possible.') +
      '</p>' +
      // Admin votes decided a full redraw, so the replies no longer matter.
      (redraw.kind === 'full'
        ? '<p><strong>' + capital(voters('full')) + ' approved</strong></p>'
        : counts) +
      '<p>Next, share the update ' +
      (onFacebook ? 'in ' : 'with ') +
      shareTarget +
      '.</p><button type="button" data-share>Get ' +
      shareName +
      '</button></article>'
    )
  }
  const calm = admin.votes ? 'Vote in progress' : 'No action needed'
  const state = redraw.overdue
    ? [
        'Time to follow up',
        'There’s no valid draw after 48 hours. People can still answer or change their answers, or you can use an option below.',
      ]
    : admin.valid
      ? [
          calm,
          'We have a valid draw. Waiting for more replies may give people better matches.',
        ]
      : admin.possible
        ? [calm, 'Someone withdrew. We’re working on an updated draw.']
        : [
            'No valid draw yet',
            'Nothing works with the current answers. People can still change them, or you can use an option below.',
          ]
  const names = admin.waitingNames
  const remote = {
    off:
      '<p>Ask the person who withdrew first. They’d take part from a distance.</p>' +
      '<button type="button" class="light" data-act="openRemote" ' +
      (admin.canRemote ? '' : 'disabled') +
      '>Offer remote signup</button>' +
      (admin.canRemote
        ? ''
        : '<p class="muted">Nobody can fix the draw by joining remotely right now.</p>'),
    first: admin.canRemote
      ? '<p>We’ve asked the person who withdrew. If they say “No”, we’ll ask others not taking part.</p>' +
        btn('expandRemote', 'Ask others now', 'light')
      : '<p>We’ve asked the person who withdrew. Nobody else can fix the draw by joining remotely right now.</p>',
    others: '<p>The offer is now open to others not taking part. It appears in “My draw”.</p>',
  }
  const waiting = !redraw.overdue && (admin.valid || admin.possible)
  return (
    '<article class="card redraw-status' +
    (redraw.overdue ? ' overdue' : '') +
    '"><h2>Redraw status</h2><p><strong class="redraw-state">' +
    state[0] +
    '</strong><br>' +
    state[1] +
    '</p>' +
    withTip('<p>' + (redraw.overdue ? 'Replies are still open' : 'Time left') + '</p>', 'redraw') +
    (redraw.overdue
      ? ''
      : '<span class="remaining redraw-left" role="timer">' + redrawLeft() + '</span>') +
    counts +
    (names?.length
      ? '<p class="redraw-waiting"><strong>No reply from</strong> ' + esc(names.join(', ')) + '</p>'
      : redraw.overdue && admin.pending && !names
        ? '<p class="muted">The super admin can see who hasn’t replied.</p>'
        : '') +
    voteBeside('full') +
    // Always available, but tucked away while waiting is the better choice.
    '<details class="redraw-options" ' +
    (waiting ? '' : 'open') +
    '><summary>Other options</summary>' +
    (waiting ? '<p class="muted">Waiting is best. It changes the fewest names.</p>' : '') +
    // The first vote is cast here. From then on, the open vote above replaces it.
    (admin.votes
      ? ''
      : '<div class="redraw-option"><h3>Redraw for everyone</h3><p>Everyone gets a different name, including anyone who said “No”. ' +
        (admin.admins === 1
          ? 'You’re the only admin, so your vote is enough.'
          : capital(voters('full')) + ' must agree.') +
        '</p>' +
        (admin.canFull ? '' : '<p class="muted">This isn’t possible right now.</p>') +
        voteButton('yes', 'Agree to a full redraw', !admin.canFull) +
        '</div>') +
    '<div class="redraw-option"><h3>Remote signup</h3>' +
    remote[admin.remote] +
    '</div></details></article>'
  )
}
