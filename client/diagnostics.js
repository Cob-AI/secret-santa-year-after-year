// Only a blocked draw has anything to report. It says what to check, then how to go on.
function drawProblem(h) {
  if (h?.state !== 'blocked') return ''
  const owner = me.role === 'organizer',
    guides = {
      partner:
        'Partners leave too few options. ' +
        (owner ? 'Check “Partner” in their profiles.' : 'Ask the super admin to check them.'),
      household:
        'Households leave too few options. ' +
        (owner ? 'Check “Household” in their profiles.' : 'Ask the super admin to check them.'),
      history: 'Past picks leave too few options. Check them for mistakes.',
      roster: 'Ask for the missing replies. A draw would work if they all joined.',
    }
  const causes = h.spouseConflict
    ? ['This year’s special rule conflicts with a recent pick. Check partners and past picks.']
    : !h.shortage
      ? ['Nobody is taking part yet. Ask people to choose “I’m in” if they want to join.']
      : members().filter((p) => p.response === 'in').length < 2
        ? ['Only one person is taking part. A draw needs at least two.']
        : h.remedies?.length
          ? h.remedies.map((x) => guides[x]).filter(Boolean)
          : [
              'No single fix is enough. Check ' +
                series([
                  'who’s taking part',
                  site.partners && 'partners',
                  site.households === 'avoid' && 'households',
                  'past picks',
                ]) +
                '.',
            ]
  const steps = [
    me.phase !== 'open' && 'Tap “Reopen submissions”.',
    'Open a name in the ' + kin('family', 'group') + ' list to update that person.',
    'Close the profile. This message goes away once a draw can work.',
    me.season && timed('Start a new countdown.', 'Start the draw again.'),
  ].filter(Boolean)
  return (
    '<div class="notice error draw-problem"><h3>Draw blocked</h3><p>No names have gone out.</p>' +
    causes.map((text) => '<p>' + text + '</p>').join('') +
    '<ol>' +
    steps.map((text) => '<li>' + text + '</li>').join('') +
    '</ol></div>'
  )
}
// An early sign, for admins only, that no draw can work with everyone's current answers.
// The server sends kinds of causes, never who or what is behind them.
function drawCauses() {
  const causes = me.management?.drawWarning
  return me.season && mayReply() && causes?.length ? causes : null
}
// Says why, then what would fix it. It never points at a person, and never suggests
// leaving anyone out or changing a correct record.
function drawWarning() {
  const causes = drawCauses()
  if (!causes) return ''
  const has = (...codes) => codes.some((code) => causes.includes(code)),
    owner = me.role === 'organizer',
    paired = has('paired'),
    all = has('rules')
  // Only the super admin can edit these. Every admin can correct past picks.
  // Households kept just for the record never affect a draw.
  const kept = [
    site.partners && (all || paired || has('partner')) && 'partners',
    site.generations && (all || has('group')) && 'generations',
    ((site.households === 'avoid' && all) || has('household')) && 'households',
  ]
  const picks = (all || paired || has('history') || !series(kept)) && 'past picks',
    check = series(owner ? [picks, ...kept] : [picks]),
    ask = owner ? '' : series(kept)
  const records =
    (check
      ? 'Open a name below to check ' +
        check +
        ' for mistakes' +
        (ask ? ', and ask the super admin to check ' + ask : '')
      : 'Ask the super admin to check ' + ask + ' for mistakes') + '. If the records are right, '
  const [reason, fix] = has('empty')
    ? ['Nobody is taking part', 'A draw needs at least two people. Ask who’d like to join.']
    : has('single')
      ? [
          'Only one person is taking part',
          'A draw needs at least two people. Ask who else would like to join.',
        ]
      : paired
        ? [
            'This year’s special rule conflicts with a recent pick',
            records + 'the special rule has to change.',
          ]
        : [
            'The rules can’t match everyone',
            records + 'another person who’d like to join may help.',
          ]
  return (
    '<div class="notice warning draw-warning"><h3>The draw can’t work yet</h3><p>' +
    reason +
    ', so no names can go out.</p><p>' +
    fix +
    '</p></div>'
  )
}
// Manual controls, for a test server without a season calendar.
function drawPanel() {
  if (beforeOpening()) return eventCard() + '<p>' + seasonNote() + '</p>'
  if (me.phase === 'open' && Object.values(me.people).filter((p) => p.active).length < 2) {
    if (Object.keys(me.people).length > 1)
      return (
        '<article class="card"><h2>' +
        me.year +
        ' · Waiting for replies</h2><p>At least two people must choose “I’m in” before you can close submissions.</p></article>'
      )
    return '<article class="card"><h2>Build your roster</h2><p>A draw needs at least two people. Use “Add participant” or import a spreadsheet.</p></article>'
  }
  const reopen = btn('reopen', 'Reopen submissions', 'light')
  const actions = {
    open: btn('lock', 'Close submissions'),
    locked: btn('generate', 'Generate draw') + reopen,
    draft: btn('release', 'Release picks') + reopen,
    released: me.changesInMs
      ? '<p>Registration for Christmas ' +
        (me.year + 1) +
        ' opens automatically on ' +
        openingDay(me.year + 1) +
        '.</p>'
      : btn('rollover', 'Open ' + (me.year + 1), 'light'),
  }
  return (
    '<article class="card"><h2>' +
    me.year +
    ' · ' +
    {
      open: 'Accepting replies',
      locked: 'Submissions closed',
      draft: 'Ready to release',
      released: 'Names have been drawn',
    }[me.phase] +
    '</h2>' +
    (me.phase === 'released' ? '' : drawProblem(me.health)) +
    (me.draft?.report?.valid === false
      ? '<p>The draw didn’t pass its checks, so no names can go out.</p>'
      : '') +
    '<div class="actions">' +
    actions[me.phase] +
    '</div></article>'
  )
}
function inbox() {
  if (!me.inbox.length) return ''
  const menu = ['New', 'Under consideration', 'Accepted', 'Declined', 'Resolved'].map((x) => [x, x]),
    count = me.inbox.filter((x) => x.status === 'New').length
  return (
    '<details><summary>Feedback' +
    (count ? ' · ' + count + ' new' : '') +
    '</summary>' +
    me.inbox
      .map(
        (item) =>
          '<article><h3>' +
          esc(item.kind) +
          ' · ' +
          esc(item.from) +
          ' · ' +
          item.year +
          '</h3><p>' +
          esc(item.message) +
          '</p>' +
          form(
            'triage',
            '<input type="hidden" name="id" value="' +
              item.id +
              '">' +
              select('Status', 'status', menu, item.status),
            'Update status',
          ) +
          '</article>',
      )
      .join('') +
    '</details>'
  )
}
function feedback() {
  return (
    '<details><summary>Send in the app</summary><p>Only the super admin sees your note and name. Leave out other names and your draw.</p>' +
    form(
      'feedback',
      select(
        'About',
        'kind',
        ['Suggestion', 'Problem'].map((x) => [x, x]),
      ) +
        '<label>Message<textarea rows="4" maxlength="1500" name="message" required></textarea></label>',
      'Submit feedback',
    ) +
    '</details>'
  )
}
// Only the kind of browser and device, worked out here. Never the full identifier.
function deviceFamily() {
  const agent = navigator.userAgent
  const match = (list) => list.find(([pattern]) => pattern.test(agent))?.[1]
  // An iPad can introduce itself as a Mac.
  const tablet = /Macintosh/.test(agent) && navigator.maxTouchPoints > 1
  const browser = match([
    [/Edg/, 'Edge'],
    [/OPR|OPiOS/, 'Opera'],
    [/SamsungBrowser/, 'Samsung Internet'],
    [/Firefox|FxiOS/, 'Firefox'],
    [/Chrome|CriOS/, 'Chrome'],
    [/Safari/, 'Safari'],
  ])
  const device = match([
    [/iPhone|iPod/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Windows/, 'Windows'],
    [/CrOS/, 'Chromebook'],
    [/Macintosh/, tablet ? 'iPad' : 'Mac'],
    [/Linux/, 'Linux'],
  ])
  return (browser || 'Other browser') + ' on ' + (device || 'another device')
}
function mailLink(subject, body = '') {
  return esc(
    'mailto:' +
      encodeURIComponent(me.contactEmail).replace('%40', '@') +
      '?subject=' +
      encodeURIComponent(subject) +
      (body ? '&body=' + encodeURIComponent(body) : ''),
  )
}
