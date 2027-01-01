function awaitingReply() {
  return mayReply() && !me.retired && me.response === 'pending'
}
function seasonNote() {
  return 'Registration isn’t open yet. You can still update past picks.'
}
function invitationQuestion() {
  return 'Will you join the ' + me.year + ' gift draw?'
}
// Both answers always show. Only the current one is filled and ticked.
function replyButtons() {
  if (!mayReply() || me.retired) return ''
  const current = me.active ? 'yes' : me.response === 'out' ? 'no' : ''
  const choice = (value, label) =>
    '<button data-rsvp="' +
    value +
    '" aria-pressed="' +
    (value === current) +
    '">' +
    label +
    '</button>'
  return (
    '<div class="choices" role="group" aria-label="My reply">' +
    choice('yes', replyLabels.in) +
    choice('no', replyLabels.out) +
    '</div>' +
    (current && me.season ? '<button class="link" data-rsvp="pending">Clear my reply</button>' : '')
  )
}
// The deadline or countdown leads the card it applies to. An open question is its own heading.
function replyCard(text, actions = '') {
  const asking = awaitingReply(),
    detail = (asking ? '' : text) + myAttribution()
  return (
    '<div class="card docked my-reply"><div class="register-timing">' +
    seasonBanner() +
    '</div><h2>' +
    (asking ? text : 'My reply') +
    '</h2>' +
    (detail ? '<p>' + detail + '</p>' : '') +
    actions +
    '</div>'
  )
}
// The one place to reply and set preferences.
function register() {
  return (
    '<section class="register"><div class="greeting"><div><p class="season-label">Christmas ' +
    eventYear() +
    ' · ' +
    esc(site.giftLabel) +
    '</p><h1>Hello, ' +
    esc(me.name) +
    '.</h1></div><img src="./gift.svg" alt=""></div>' +
    (beforeOpening()
      ? '<p>Come back to reply when registration opens.</p>' + eventCard() + specialRule()
      : specialRule() + replyCard(registerText(), replyButtons()) + preferences()) +
    '</section>'
  )
}
// The rest of the season's details, below the draw itself.
function seasonDetails() {
  const reply = me.active ? 'in' : me.response === 'out' ? 'out' : 'pending',
    dates = eventDates(me.retired ? '' : replyLabels[reply])
  return (
    '<section class="season-details">' +
    specialRule() +
    (dates ? '<div class="card">' + dates + '</div>' : '') +
    '</section>'
  )
}
function renderHome() {
  const signed = !!me.id
  if (signed && registering()) {
    main.innerHTML = register()
    return
  }
  const year = (me.year ? 'Christmas ' + me.year + ' · ' : '') + site.giftLabel
  // Reuse the public DOM and its already decoded illustration on the first visit.
  if (!signed && !me.setup) {
    welcome.querySelector('.year').textContent = year
    for (const button of welcome.querySelectorAll('button')) button.disabled = false
    welcome.removeAttribute('aria-busy')
    if (!welcome.contains(gift)) welcome.prepend(gift)
    if (!welcome.isConnected) main.replaceChildren(welcome)
    return
  }
  // Only a server that says so is real. Anything else is a rehearsal.
  const real = me.fictional === false
  let title = welcome.querySelector('h1').innerHTML,
    copy = real
      ? 'Create the super admin login, then add everyone who’s invited.'
      : 'Start a private rehearsal. Use made-up names only.',
    actions = nav('join', real ? 'Get started' : 'Set up this preview', '')
  if (signed) {
    title = 'Hello, ' + esc(me.name) + '.'
    copy = 'The draw is still under wraps. Come back when an admin says it’s ready.'
    actions = nav('mine', 'See past picks', '')
    if (me.retired || !me.active)
      copy =
        (me.retired
          ? 'You’re not on this year’s list. '
          : me.response === 'out'
            ? 'You’re out of this year’s draw. '
            : '') + 'Your past picks are in “History”.'
    else if (me.repairBlocked) copy = 'You can see your draw again once this is settled.'
    else if (me.phase === 'released') {
      copy = 'Your draw is ready. Make sure nobody’s peeking.'
      actions = btn('reveal', 'See my draw')
    }
    if (mayWithdraw()) actions += btn('withdraw', 'Withdraw', 'link danger')
  }
  const notice = signed ? redrawCard() : ''
  const reveal = signed && me.active && me.phase === 'released' && !me.repairBlocked
  const illustration = reveal
    ? '<button class="parcel" data-act="reveal" aria-label="Unwrap my draw"></button>'
    : ''
  main.innerHTML =
    notice +
    (signed ? redrawFollowup() : '') +
    '<div class="scene">' +
    illustration +
    '<div class="copy"><p class="year">' +
    esc(year) +
    '</p><h1>' +
    title +
    '</h1>' +
    (signed && !notice ? seasonBanner() : '') +
    '<p>' +
    copy +
    (signed ? myAttribution() : '') +
    '</p><div class="actions">' +
    actions +
    '</div></div></div>' +
    (signed ? seasonDetails() : '')
  main.querySelector(reveal ? '.parcel' : '.scene').prepend(gift)
}
function disconnected() {
  const detail = me.uncertain
    ? 'We couldn’t confirm that action. Tap “Reconnect” and check the result before trying it again.'
    : 'Check your connection and try again. Still stuck? Contact an admin.'
  return (
    '<div class="scene"><img alt="" src="./gift.svg"><div class="copy">' +
    '<h1>Let’s reconnect</h1><p role="alert">' +
    detail +
    '</p><div class="actions">' +
    btn('refresh', 'Reconnect') +
    nav('rules', 'Read the rules') +
    '</div></div></div>'
  )
}
