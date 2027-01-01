function profileSummary(p, partner) {
  return [
    p.preferred && 'Goes by ' + p.preferred,
    site.partners && partner && 'Partner is ' + partner,
    site.generations &&
      { second: 'Second generation', older: 'Older generation' }[p.generation],
    site.households && p.household && 'Household is ' + p.household,
    p.retired
      ? 'Retired'
      : beforeOpening()
        ? ''
        : p.active
          ? replyLabels.in
          : p.active === null || p.response === 'pending'
            ? replyLabels.pending
            : replyLabels.out,
  ]
    .filter(Boolean)
    .join(' · ')
}
// Everyone else is in the family list above.
function retiredList() {
  const people = rows(me.people)
    .filter(([id]) => me.people[id].retired)
    .sort((a, b) => a[1].localeCompare(b[1]))
  if (!people.length) return ''
  return (
    '<details><summary>Retired · ' +
    people.length +
    '</summary><p class="muted">' +
    (me.phase === 'open' ? 'Open a name to reinstate them.' : 'Roster locked for this season.') +
    '</p><ul class="retired-list">' +
    people.map(([id, name]) => '<li>' + memberButton(id, name) + '</li>').join('') +
    '</ul></details>'
  )
}
// Admins can correct an address until its first sign-in. After that only the super
// admin can, and never their own. Someone may still need one to see their draw.
const mayEditEmail = (id, account) => !account?.linked || (!!me.directory && id !== me.id)
// One row of a facts list, in a profile or a vote.
const fact = (label, value) => '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>'
function profileFacts(id, person, x) {
  const account = me.directory?.find((p) => p.id === id) || me.management?.contacts?.[id],
    locked = me.phase !== 'open'
  return (
    '<dl class="card facts">' +
    (!person
      ? fact('Status', 'Retired until reinstated')
      : fact(
          'Registered',
          beforeOpening()
            ? 'Opens ' + openingDay()
            : (mayRecord(id)
                ? '<select aria-label="Registration reply" data-profile-reply>' +
                  options(
                    ['pending', 'in', 'out'].map((response) => [response, replyLabels[response]]),
                    person.response,
                  ) +
                  '</select>'
                : replyLabels[person.response]) + submittedBy(person),
        )) +
    fact('Role', roleName[roleOf(person || { id })] || 'Member') +
    // An address that can be edited shows in the form instead.
    (account && mayEditEmail(id, account)
      ? ''
      : fact('Email', esc(account?.email) || (hasEmail(id) ? 'On file' : 'None on file'))) +
    (me.directory
      ? fact(
          'Login',
          !account?.email
            ? 'Needs an email address'
            : account.linked
              ? 'Signed up'
              : 'Password not set',
        )
      : '') +
    (x && locked && me.directory
      ? (x.preferred ? fact('Preferred first name', esc(x.preferred)) : '') +
        (site.partners && me.people[x.partner]
          ? fact('Partner', esc(me.people[x.partner].name))
          : '') +
        (site.generations && x.generation
          ? fact('Generation', x.generation === 'older' ? 'Older' : 'Second')
          : '') +
        (site.households && x.household ? fact('Household', esc(x.household)) : '')
      : '') +
    fact(
      'Past picks',
      '<button type="button" class="link" data-past aria-label="View or edit past picks">View or edit</button>',
    ) +
    '</dl>'
  )
}
function profileForm(id, x) {
  const account = me.directory?.find((p) => p.id === id) || me.management?.contacts?.[id],
    locked = me.phase !== 'open'
  if (locked && !mayEditEmail(id, account))
    return '<p class="muted">Roster locked for this season.</p>'
  return (
    '<form data-op="person" class="card" novalidate><input type="hidden" name="id" value="' +
    esc(id) +
    '">' +
    (x
      ? '<h3>Profile</h3><p class="muted">' +
        (locked
          ? 'Only the email address can change now. It saves when you close.'
          : 'Changes save when you close.') +
        '</p>'
      : '') +
    (locked
      ? ''
      : field('Full name', 'name', 'text', 'value="' + esc(x?.name) + '" maxlength="65"') +
        '<label>Preferred first name<input name="preferred" value="' +
        esc(x?.preferred) +
        '" maxlength="65"></label>') +
    (mayEditEmail(id, account)
      ? '<label>Email address<input name="email" type="email" autocomplete="off" maxlength="254" value="' +
        esc(account?.email) +
        '" ' +
        // Clearing one is only for a roster still being put together.
        (account?.linked || (locked && account?.email) ? 'required' : '') +
        '></label>' +
        (account?.linked
          ? '<p class="muted">They sign in with this address. Changing it keeps their password.</p>'
          : '')
      : '') +
    (me.directory && !locked ? profileSettings(x, id) : '') +
    '</form>'
  )
}
function profileSettings(x, id) {
  return (
    (site.partners
      ? select(
          'Partner',
          'partner',
          [
            ['', 'No partner'],
            ...rows(me.people, id).filter(
              ([p]) => p === x?.partner || (!me.people[p].partner && !me.people[p].retired),
            ),
          ],
          x?.partner || '',
        ) + '<p class="muted">Partner changes update both profiles.</p>'
      : '') +
    (site.generations
      ? select(
          'Generation',
          'generation',
          [
            ['', 'Unspecified'],
            ['older', 'Older'],
            ['second', 'Second'],
          ],
          x?.generation || '',
        )
      : '') +
    (site.households
      ? '<label>Household<input name="household" value="' +
        esc(x?.household) +
        '" maxlength="50" autocomplete="off"></label><p class="muted">' +
        (site.households === 'avoid'
          ? 'Use the same name for people who live together. They won’t draw each other' +
            (site.partners ? ', unless partners ask to.' : '.')
          : 'For your records only. It doesn’t affect the draw.') +
        '</p>'
      : '') +
    (x
      ? select(
          'Profile access',
          'retired',
          [
            ['no', 'Current'],
            ['yes', 'Retired until reinstated'],
          ],
          x.retired ? 'yes' : 'no',
        )
      : '<button>Add participant</button>')
  )
}
function accessControls(id, person) {
  const account = me.directory.find((p) => p.id === id),
    role = me.season && me.management?.owner && person?.role
  const access = (kind, label, style) =>
    '<button type="button" class="' +
    style +
    '" data-access="' +
    kind +
    '" data-person="' +
    esc(id) +
    '">' +
    label +
    '</button>'
  const buttons =
    (account && !account.owner && account.email
      ? (account.linked ? access('reset', 'Reset password', 'light') : '') +
        access('remove', 'Remove access', 'link danger')
      : '') +
    (role === 'member' && account?.linked
      ? '<button type="button" class="light" data-promote="' + esc(id) + '">Make admin</button>'
      : role === 'admin'
        ? '<button type="button" class="link" data-demote="' + esc(id) + '">Remove admin</button>'
        : '')
  if (!buttons && role !== 'member') return ''
  return (
    '<div class="card access-actions"><h3>Access</h3>' +
    (role === 'member' || role === 'admin'
      ? '<p class="muted">' +
        (role === 'admin' || account?.linked
          ? 'Admins can manage replies, past picks, ' +
            timed('the countdown', 'draw timing') +
            ' and late withdrawals.'
          : 'They can become an admin after they set a password.') +
        '</p>'
      : '') +
    (buttons ? '<div class="actions">' + buttons + '</div>' : '') +
    '</div>'
  )
}
// Only for someone taking part, once names are drawn. It always means the open profile.
function withdrawalCard(id, person) {
  if (person?.response !== 'in' || (me.phase !== 'released' && !me.repairBlocked)) return ''
  return (
    '<div class="card withdrawal"><h3>Late withdrawal</h3>' +
    '<p class="muted">Dropping out? We’ll change as few names as possible.</p>' +
    '<button type="button" class="light" data-withdraw="' +
    esc(id) +
    '">Record withdrawal</button></div>'
  )
}
const findMember = (id) => $(id ? '[data-member="' + CSS.escape(id) + '"]' : '[data-add]')
// Capitals make no difference to an email address, so they are no change to save.
const profileTerms = (form) =>
  JSON.stringify(
    Array.from(new FormData(form), ([name, value]) => [
      name,
      name === 'email' ? value.toLowerCase() : value,
    ]),
  )
function unsavedProfile() {
  const form = $('.profile-sheet form')
  return !!form && profileTerms(form) !== form.dataset.saved
}
// One person's details, or a blank form to add someone. A profile that opens again after an
// action still remembers what Admin said before it first opened.
function openProfile(id = '', seen = drawIssue()?.textContent ?? '') {
  const person = members().find((p) => p.id === id),
    x = me.people?.[id] || me.management?.contacts?.[id]
  if (id && !person && !x) return null
  const sheet = document.createElement('dialog')
  sheet.seen = seen
  sheet.className = 'profile-sheet'
  sheet.dataset.person = id
  sheet.setAttribute('aria-labelledby', 'profile-title')
  sheet.innerHTML =
    '<div class="profile-head"><div class="sheet-head"><h2 id="profile-title" tabindex="-1">' +
    (id ? esc((person || x).name) + (id === me.id ? ' (you)' : '') : 'Add participant') +
    '</h2><div class="head-slot"><span class="save-status" role="status"></span>' +
    '<button type="button" class="link" data-discard hidden>Discard<span class="visually-hidden"> changes</span></button></div>' +
    '<button type="button" class="link" data-close aria-label="Close">×</button></div>' +
    '<p class="problem" role="alert"></p></div>' +
    '<div class="profile-body">' +
    (id ? profileFacts(id, person, x) : '') +
    (me.role === 'organizer' || x ? profileForm(id, x) : '') +
    withdrawalCard(id, person) +
    (id && me.role === 'organizer' ? accessControls(id, person) : '') +
    '</div>'
  const form = sheet.querySelector('form'),
    discard = sheet.querySelector('[data-discard]'),
    reply = sheet.querySelector('[data-profile-reply]')
  if (form) form.dataset.saved = profileTerms(form)
  sheet.oninput = () => {
    // Past picks report their own saves.
    if (sheet.past) return
    sheet.querySelector('.problem').textContent = ''
    sheet.querySelector('.save-status').textContent = ''
    // Closing a new participant asks first, so it needs no button.
    discard.hidden = !id || !unsavedProfile()
  }
  sheet.querySelector('[data-close]').onclick = () => closeProfile(sheet)
  discard.onclick = () => closeProfile(sheet, { discard: true })
  if (reply)
    reply.onchange = () => {
      const response = reply.value
      reply.value = person.response
      if (busy || !confirmClear(person.response, response)) return
      profileAction('setReply', () => mayRecord(id) && { person: id, response })
    }
  sheet.oncancel = (e) => {
    e.preventDefault()
    closeProfile(sheet)
  }
  // A browser can force a repeated Escape through. That still has to save first.
  sheet.onclose = () => {
    if (!sheet.isConnected) return
    sheet.showModal()
    closeProfile(sheet)
  }
  // Inside main, so signing out or any redraw takes the details with it.
  main.append(sheet)
  sheet.showModal()
  sheet.querySelector('h2').focus()
  return sheet
}
// A finished action redraws the page and removes the sheet. If it's still here, the
// action was refused or cancelled.
async function sendProfile(sheet, op, b) {
  const id = sheet.dataset.person,
    status = sheet.querySelector('.save-status'),
    focused = document.activeElement,
    top = findMember(id)?.getBoundingClientRect().top
  sheet.querySelector('.problem').textContent = ''
  status.textContent = op === 'refresh' ? '' : 'Saving…'
  await perform(op, b)
  if (sheet.isConnected) {
    status.textContent = ''
    if (sheet.querySelector('.problem').textContent) sheet.dataset.stale = 'true'
    if (sheet.contains(focused)) focused.focus({ preventScroll: true })
    return false
  }
  // The name keeps its place on screen, even if it moved to or from Retired. A withdrawal
  // stays at the top instead, where its result shows.
  const button = findMember(id),
    box = button?.closest('details')
  if (box) box.open = true
  if (button && op !== 'withdraw')
    window.scrollBy({ top: button.getBoundingClientRect().top - top, behavior: 'instant' })
  return true
}
async function saveProfile(sheet) {
  const form = sheet.querySelector('form'),
    wrong = form.querySelector('input:invalid'),
    b = Object.fromEntries(new FormData(form)),
    x = me.people?.[b.id]
  if (wrong) {
    sheet.querySelector('.problem').textContent =
      wrong.name !== 'email'
        ? 'Enter a full name.'
        : wrong.value
          ? 'Enter a valid email address.'
          : 'Enter an email address.' +
            (me.directory ? ' To take away their sign-in, use “Remove access”.' : '')
    wrong.focus()
    return false
  }
  // Once registration closes, only the email address may be sent.
  if (me.directory && me.phase === 'open') b.retired = b.retired === 'yes'
  // A first sign-in may have claimed the email while the profile was open.
  // A name correction never needs to resubmit an unchanged login address.
  const email = form.elements.namedItem('email'),
    account = me.directory?.find((p) => p.id === b.id)
  if (email && email.value.toLowerCase() === email.defaultValue.toLowerCase()) delete b.email
  else if (email && account?.linked) {
    if (
      !confirm(
        'Change the email ' +
          x.name +
          ' signs in with to ' +
          b.email +
          '? The old address will stop working. Their password stays the same.',
      )
    )
      return false
    b.changeLoginId = account.loginId
  }
  if (
    b.retired &&
    !x.retired &&
    !confirm(
      'Retire ' +
        x.name +
        '? They’ll leave the ' +
        kin('family', 'group') +
        ' list until you reinstate them. Their past picks stay.',
    )
  )
    return false
  return sendProfile(sheet, 'person', b)
}
// Closing saves. Anything that can't be saved stays open with the reason.
async function closeProfile(sheet, { add = false, discard = false } = {}) {
  if (busy) return
  if (sheet.past) {
    if (!(await settledPast(sheet)) || busy) return
    // Unsaved details are next, so any problem with them has to show.
    if (unsavedProfile()) closePast(sheet)
  }
  const id = sheet.dataset.person,
    changed = unsavedProfile()
  // Pressing Enter in a profile with nothing new only closes it.
  if ((add && !id) || (changed && id && !discard)) {
    if (!(await saveProfile(sheet))) return
  } else if (changed && !id && !confirm('Close without adding this person?')) return
  // After a refusal or a new past pick this page may be out of date, so load it again.
  else if (sheet.dataset.stale) await sendProfile(sheet, 'refresh')
  sheet.remove()
  const issue = drawIssue()
  if (issue && issue.textContent !== sheet.seen) return showIssue(issue)
  const target = findMember(id) || main
  target.focus({ preventScroll: true })
}
// What Admin says is wrong with the draw, early or at the final check.
const drawIssue = () => $('.draw-warning, .draw-problem')
// The list keeps its place after a profile closes, which would leave a new issue out of
// sight above it.
function showIssue(issue) {
  const heading = issue.querySelector('h3')
  heading.tabIndex = -1
  heading.focus({ preventScroll: true })
  // The live warning starts the Admin page. Scrolling the heading itself to
  // the top clips the page title under the sticky header on short screens.
  if (issue.classList.contains('draw-warning')) window.scrollTo({ top: 0, behavior: 'instant' })
  else heading.scrollIntoView({ block: 'start', behavior: 'instant' })
}
// Edits are saved first, so an action never loses them. The profile then opens again,
// except after a withdrawal, whose result shows on the page.
async function profileAction(op, details) {
  let sheet = $('.profile-sheet')
  const id = sheet.dataset.person,
    { seen } = sheet
  if (unsavedProfile()) {
    if (!(await saveProfile(sheet))) return
    sheet = openProfile(id, seen)
  }
  const b = sheet && details()
  if (b && (await sendProfile(sheet, op, b)) && op !== 'withdraw') openProfile(id, seen)
}
