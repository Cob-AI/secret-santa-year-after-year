// Nothing here moves the countdown. A missing reply holds up everyone's names, though,
// so clearing one asks first once the hour is running or over.
function confirmClear(from, to) {
  const running = me.season?.stage === 'countdown',
    waiting = me.season?.stage === 'scheduled' && drawsAtOnce(me.season)
  if (!(running || waiting) || from === 'pending' || to !== 'pending') return true
  return confirm(
    'Clear this reply? ' +
      (running ? 'The countdown keeps going, but names' : 'Names') +
      ' can’t be drawn until everyone has replied.',
  )
}
function submittedBy(person) {
  return person?.submittedBy
    ? '<small class="submitted-by">Submitted by ' + esc(person.submittedBy) + '</small>'
    : ''
}
function myAttribution() {
  return submittedBy(me.family?.find((p) => p.id === me.id))
}
// The super admin's roster stands in when there is no shared family list.
function members() {
  return (
    me.family ||
    Object.entries(me.people || {})
      .filter(([, p]) => !p.retired)
      .map(([id, p]) => ({
        id,
        name: p.name,
        response: p.active
          ? 'in'
          : p.active === null || p.response === 'pending'
            ? 'pending'
            : 'out',
      }))
  )
}
const replyMarks = { in: '✓', out: '×', pending: '' }
// A blank cell still says in words what it means.
const mark = (symbol, text) =>
  (symbol ? '<span aria-hidden="true">' + symbol + '</span>' : '') +
  '<span class="visually-hidden">' +
  text +
  '</span>'
// A claimed address stays private even though its check mark is visible to admins.
const hasEmail = (id) =>
  me.directory
    ? me.directory.some((p) => p.id === id && p.email)
    : !!(me.management?.contacts?.[id]?.linked || me.management?.contacts?.[id]?.email)
const roleOf = ({ id, role }) =>
  role || (me.directory?.find((p) => p.id === id)?.owner ? 'owner' : 'member')
const memberButton = (id, name) =>
  '<button type="button" class="link member" data-member="' +
  esc(id) +
  '" aria-haspopup="dialog">' +
  esc(name) +
  (id === me.id ? ' (you)' : '') +
  '</button>'
// Replies are recorded in each profile, and only while registration is open.
const mayRecord = (id) =>
  mayReply() && !!me.season && !!me.management && members().some((p) => p.id === id)
// Missing replies come first. Rows then stay put while an admin works down the list.
// The stylesheet puts each mark beside its count, so the counts explain the column.
function adminRoster() {
  const order = { pending: 0, in: 1, out: 2 },
    early = beforeOpening()
  const people = members()
    .slice()
    .sort((a, b) => (early ? 0 : order[a.response] - order[b.response]) || byName(a, b))
  if (replyOrder) people.sort((a, b) => replyOrder.indexOf(a.id) - replyOrder.indexOf(b.id))
  replyOrder = people.map((p) => p.id)
  const registered = (p) =>
    early
      ? mark('', 'Not open yet')
      : '<span class="reply ' +
        p.response +
        '">' +
        mark(replyMarks[p.response], replyLabels[p.response]) +
        '</span>'
  const count = (response) =>
    '<div class="' +
    response +
    '"><dt>' +
    replyLabels[response] +
    '</dt><dd>' +
    people.filter((p) => p.response === response).length +
    '</dd></div>'
  return (
    '<article class="card reply-edit"><div class="roster-head"><h2 id="roster-title">' +
    familyTitle() +
    '</h2><span class="muted">' +
    people.length +
    (people.length === 1 ? ' member' : ' members') +
    '</span></div>' +
    (early
      ? ''
      : '<dl class="counts">' + ['pending', 'in', 'out'].map(count).join('') + '</dl>') +
    '<table class="roster" aria-labelledby="roster-title"><thead><tr>' +
    ['Name', 'Email', 'Admin', 'Registered']
      .map((label) => '<th scope="col">' + label + '</th>')
      .join('') +
    '</tr></thead><tbody>' +
    people
      .map(
        (p) =>
          '<tr><th scope="row">' +
          memberButton(p.id, p.name) +
          (early ? '' : submittedBy(p)) +
          '</th><td>' +
          (hasEmail(p.id) ? mark('✓', 'On file') : mark('', 'None on file')) +
          '</td><td>' +
          (roleName[roleOf(p)] ? mark('✓', 'Yes') : mark('', 'No')) +
          '</td><td>' +
          registered(p) +
          '</td></tr>',
      )
      .join('') +
    '</tbody></table>' +
    (me.role === 'organizer' ? accessNotice() : '') +
    (me.role === 'organizer' && me.phase === 'open'
      ? '<button type="button" class="light" data-add aria-haspopup="dialog">Add participant</button>'
      : '') +
    '</article>'
  )
}
// A countdown or draw already has its time.
const timingSet = () => !!me.season?.end || me.season?.stage === 'scheduled'
