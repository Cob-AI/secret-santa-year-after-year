function shareLabel({ phase, redraw }) {
  if (phase === 'released' && !redraw) return 'Tell the ' + kin('family', 'group') + ' it’s ready'
  return 'Share a draw update'
}
function shareButton() {
  return '<button type="button" class="light" data-share>' + shareLabel(me) + '</button>'
}
// The same for everyone who shares it, so it never hints at the sender's own draw.
const redrawMessages = {
  pending:
    'Someone has withdrawn, so we’re updating the draw.\n\nTaking part? Sign in and open “My draw”. It will tell you if your draw has to change, or ask if you’re open to a different name. “Yes” and “No” are both fine.\n\nIf you see neither, you don’t need to do anything. You can see your draw again once this is settled.\n\nSitting out? Check “My draw” for a remote invitation.',
  selective:
    'Someone withdrew, so the draw has been updated. We changed as few names as possible.\n\nIf you said “Yes” or the app told you your draw had to change, sign in and check “My draw”. Saying “Yes” doesn’t mean your name changed. If it did, tap “See my draw”.\n\nEveryone else can ignore this.',
  full: 'Someone withdrew, so we redrew every name.\n\nEveryone taking part has a different name. Sign in, open “My draw” and tap “See my draw”. Any earlier name no longer counts. Keep it a secret!',
  remote:
    'Someone has joined remotely, so our draw can go ahead. We changed as few names as possible.\n\nJust joined? Sign in, open “My draw” and tap “See my draw”.\n\nIf you said “Yes” to a different name or the app told you your draw had to change, sign in and check “My draw”. Saying “Yes” doesn’t mean your name changed.\n\nEveryone else can ignore this.',
}
function announcement({ year, phase, fictional, redraw }) {
  const header = (fictional ? 'Test only — ' : '') + site.shareTitle + ' ' + year + ' 🎁'
  const url = site.publicUrl || location.origin
  let body = 'Registration is closed. We’ll let you know when the draw is ready.'
  if (phase === 'released')
    body =
      'Our gift draw is ready! Sign in and tap “See my draw” to find out who you drew. Keep it a secret!'
  if (redraw && phase !== 'open')
    body =
      redrawMessages[redraw.status === 'pending' ? 'pending' : redraw.kind] ||
      redrawMessages.selective
  return [header, url, body].join('\n\n')
}
async function showAnnouncement(button) {
  if (busy) return
  button.disabled = true
  try {
    // Another family member could have released the draw while this page was open.
    const current = await api('view')
    if (!button.isConnected) return
    if (!current.id || current.id !== me.id) return startOver()
    if (current.year !== me.year || current.phase === 'open') return showView(current)
    const dialog = document.createElement('dialog')
    dialog.className = 'share-dialog'
    dialog.setAttribute('aria-labelledby', 'share-title')
    dialog.innerHTML =
      '<h2 id="share-title">' +
      shareLabel(current) +
      '</h2>' +
      '<p>' +
      (current.fictional
        ? 'Test only. When we go live, ' + (onFacebook ? 'paste this into ' : 'send this to ')
        : 'Copy this message and ' + (onFacebook ? 'paste it into ' : 'send it to ')) +
      shareTarget +
      '.</p><textarea readonly aria-label="' +
      capital(shareName) +
      '" rows="11"></textarea>' +
      '<p role="status" aria-live="polite"></p><div class="actions"><button type="button" autofocus>Copy message</button><button type="button" class="light">Done</button></div>'
    const area = dialog.querySelector('textarea')
    area.value = announcement(current)
    const [copy, done] = dialog.querySelectorAll('button')
    copy.onclick = async () => {
      const notice = dialog.querySelector('[role=status]')
      try {
        await navigator.clipboard.writeText(area.value)
        notice.textContent = 'Copied to clipboard.'
      } catch {
        area.focus()
        area.select()
        area.setSelectionRange(0, area.value.length)
        notice.textContent = 'Message selected. Use your device’s “Copy” command.'
      }
    }
    done.onclick = () => dialog.close()
    dialog.onclose = () => {
      dialog.remove()
      button.focus()
    }
    main.append(dialog)
    dialog.showModal()
  } catch {
    message('Couldn’t check the latest draw status. Try again.', true)
  } finally {
    button.disabled = false
  }
}

// The ticked button already shows the answer in Register.
function registerText() {
  if (me.retired)
    return 'You’re not on this year’s list. You can still look back at your past picks.'
  if (awaitingReply()) return invitationQuestion()
  if (!me.active && me.response !== 'out') return 'No reply.'
  const saved = me.mine.want.length || me.mine.avoid.length
  return !me.active && saved ? 'Your lists will be here if you rejoin.' : ''
}
// Family and History both start with your own redraw notices and a running countdown.
function pageNotices() {
  return (
    redrawCard() + redrawFollowup() + (me.season?.stage === 'countdown' ? seasonBanner() : '')
  )
}
function mine() {
  return '<section class="profile"><h1>History</h1>' + pageNotices() + historyForm() + '</section>'
}
// There is nothing to share here until registration closes.
function familyPage() {
  return (
    '<section class="profile"><h1>' +
    esc(groupTab) +
    '</h1>' +
    pageNotices() +
    '<div class="family-head"><h2>' +
    familyTitle() +
    '</h2>' +
    (registering() ? '' : shareButton()) +
    '</div>' +
    familyReplies() +
    '</section>'
  )
}
// Every section stays in the page. Switching only shows another one.
function tabbed(title, sections) {
  return (
    '<div class="tabs" role="tablist" aria-label="' +
    title +
    '">' +
    sections
      .map(
        ([id, label]) =>
          '<button type="button" role="tab" id="tab-' +
          id +
          '" data-section="' +
          id +
          '" aria-controls="panel-' +
          id +
          '" aria-selected="' +
          (id === section) +
          '" tabindex="' +
          (id === section ? 0 : -1) +
          '">' +
          label +
          '</button>',
      )
      .join('') +
    '</div>' +
    sections
      .map(
        ([id, , body]) =>
          '<div class="panel" role="tabpanel" id="panel-' +
          id +
          '" aria-labelledby="tab-' +
          id +
          '" ' +
          (id === section ? '' : 'hidden') +
          '>' +
          body +
          '</div>',
      )
      .join('')
  )
}
function showSection(id) {
  closeTip()
  section = id
  for (const tab of document.querySelectorAll('.tabs [role=tab]')) {
    const chosen = tab.dataset.section === id
    tab.setAttribute('aria-selected', chosen)
    tab.tabIndex = chosen ? 0 : -1
    if (chosen) tab.focus({ preventScroll: true })
  }
  for (const panel of document.querySelectorAll('.panel')) panel.hidden = panel.id !== 'panel-' + id
  window.scrollTo(0, 0)
}
