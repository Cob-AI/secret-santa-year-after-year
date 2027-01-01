function showHelp() {
  const dialog = document.createElement('dialog'),
    device = deviceFamily()
  dialog.className = 'help-sheet'
  dialog.setAttribute('aria-labelledby', 'help-title')
  dialog.innerHTML =
    '<div class="sheet-head"><h2 id="help-title" tabindex="-1">Feedback</h2><button type="button" class="link">Close</button></div>' +
    (me.contactEmail
      ? '<a class="button" href="' +
        mailLink(site.eventTitle + ' feedback') +
        '">Email feedback</a><a class="button light" href="' +
        mailLink(
          site.eventTitle + ' bug report',
          'What happened?\r\n\r\n\r\nWhat did you expect?\r\n\r\n\r\n' + device,
        ) +
        '">Report a bug</a><p class="muted">A bug report includes only “' +
        device +
        '”. Hide names and your draw in screenshots.</p>' +
        '<p class="muted">Or write to <span class="address">' +
        esc(me.contactEmail) +
        '</span></p>'
      : '') +
    feedback() +
    '<p class="problem" role="status"></p>'
  if (!me.contactEmail) dialog.querySelector('details').open = true
  dialog.querySelector('.sheet-head button').onclick = () => dialog.close()
  dialog.onclose = () => {
    dialog.remove()
    $('footer .help')?.focus({ preventScroll: true })
  }
  // Inside main, so signing out or any redraw takes the address with it.
  main.append(dialog)
  dialog.showModal()
  dialog.querySelector('h2').focus()
}
function accessNotice() {
  const count = me.directory.filter(({ id, email }) => me.people[id].active && !email).length
  if (!count) return ''
  const who = count === 1 ? '1 participant' : count + ' participants'
  return (
    '<p class="muted access-note"><strong>' +
    who +
    ' can’t sign in yet.</strong> Select their names to add email addresses.</p>'
  )
}
function manage() {
  const heading =
    '<section class="admin"><div class="admin-heading"><h1>Admin</h1>' +
    (me.role === 'organizer' ? '<span>Super admin</span>' : '') +
    '</div>'
  if (me.role !== 'organizer') return heading + seasonManagement() + '</section>'
  return (
    heading +
    (me.season
      ? seasonManagement()
      : (redrawStatus() || (me.repairBlocked ? seasonBanner() : '')) +
        adminRoster() +
        (me.repairBlocked ? '' : drawPanel())) +
    '<div class="card list admin-more">' +
    inbox() +
    retiredList() +
    emailList() +
    voteRuleControls() +
    (me.season ? alertControls() : '') +
    '</div></section>'
  )
}
