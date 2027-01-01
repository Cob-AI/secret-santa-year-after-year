// With hold, preferences being edited stay put for as long as they can still be
// saved, and only the timing above them moves on.
function showView(next, hold = false) {
  const terms = (v) =>
    JSON.stringify([
      v.id,
      v.year,
      v.phase,
      v.historyOnly,
      v.registrationClosedUntilOpen,
      v.active,
      v.retired,
      v.role,
      !!v.management,
    ])
  const edited = hold && editing(next),
    held = edited && terms(next) === terms(me)
  const key = choiceKey(),
    picking = !!$('.picker[data-changed]')
  me = next
  scheduleSeasonRefresh()
  if (held) {
    $('.register-timing').innerHTML = seasonBanner()
    showVotes()
    return false
  }
  const same = key === choiceKey(),
    closed = !!me.id && !registering(),
    lost = lostPicker === choiceKey()
  lostPicker = null
  const missed =
    closed &&
    me.active &&
    ((picking && same) ||
      lost ||
      (unsavedChoices() &&
        !choiceDraft.missed &&
        choiceTerms(me.mine) !== choiceTerms(choiceDraft)))
  const reselect = lost && mayReply() && me.active && !me.retired
  // Say it once per closing, even if the draft outlives a reopened draw.
  if (choiceDraft) choiceDraft.missed = closed
  // A notice never carries over to another person or season.
  if (!same) message('')
  render()
  // The form or picker in use may be gone, so start again from the top.
  if (edited) {
    window.scrollTo(0, 0)
    main.focus({ preventScroll: true })
  }
  if (missed)
    message(
      'Registration closed before your latest preference changes were saved, so they didn’t count.',
      true,
    )
  else if (reselect)
    message('The connection dropped before you tapped “Done”. Choose those names again.', true)
  return missed || reselect
}
function render() {
  closeTip()
  releasePicker()
  // A connection problem keeps the draft. Another person or season never sees it.
  if (!me.disconnected) {
    if (!unsavedChoices()) {
      choiceDraft = null
      choiceUnsure = []
    }
    // Saves are checked against what the last clean page showed, not a later refresh.
    if (!choiceDraft) choiceBaseline = me.mine
  }
  const signed = !!me.id,
    admin = canManage(),
    footer = $('footer')
  footer.textContent =
    me.fictional === true || (Number.isInteger(me.year) && me.fictional === undefined)
      ? 'Test event · Fictional participants only'
      : 'Private ' + kin('family ', '') + 'gift exchange'
  if (signed)
    footer.innerHTML =
      '<span>' +
      footer.textContent +
      '</span><button type="button" class="link help" data-help aria-haspopup="dialog">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"/></svg>Feedback</button>'
  $('header').innerHTML =
    nav('home', esc(signed ? me.brand || site.signedBrand : site.brand), 'brand') +
    '<nav>' +
    (signed
      ? nav('home', registering() ? 'Register' : 'My draw') +
        (me.family ? nav('family', esc(groupTab)) : '') +
        nav('mine', 'History')
      : '') +
    nav('rules', signed ? 'Rules' : 'How it works') +
    (admin
      ? nav('manage', 'Admin') + '<span id="vote-needed" hidden>Your vote is needed</span>'
      : '') +
    '</nav>' +
    (me.role !== 'public' ? btn('logout', 'Sign out', 'link') : '')
  const brand = $('header .brand')
  brand.setAttribute('aria-label', brand.textContent)
  if (page === 'rules') main.innerHTML = rules()
  else if (me.disconnected) main.innerHTML = disconnected()
  else if (signed && page === 'history') main.innerHTML = historyForm(true)
  else if (signed && page === 'mine') main.innerHTML = mine()
  else if (me.family && page === 'family') main.innerHTML = familyPage()
  else if (admin && page === 'manage') main.innerHTML = manage()
  else if (!signed && (page === 'join' || page === 'login')) main.innerHTML = auth()
  else renderHome()
  showVotes()
  showAlerts()
  checkDevice()
  // Changes that couldn't be saved earlier get another try once they show again.
  if (choiceDraft && $('form[data-op=choose]')) saveChoices()
}
// Each redraw action, and what keeps the focus while the redraw is still under way.
const redrawFocus = {
  redrawReply: '[data-redraw][aria-pressed=true]',
  remoteReply: 'main',
  fullVote: '[data-ballot], [data-vote]',
  openRemote: '[data-act=expandRemote]',
  expandRemote: 'main',
}
