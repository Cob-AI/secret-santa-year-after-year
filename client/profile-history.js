// One person's completed years, inside their profile. They load when opened and go when
// this view does. The profile waits underneath, along with anything not saved yet.
function openPast(sheet) {
  const details = sheet.querySelector('.profile-body'),
    problem = sheet.querySelector('.problem')
  // Edits hold only what the server hasn't confirmed, each with the pick it replaces.
  sheet.past = {
    saved: null,
    edits: new Map(),
    check: true,
    oldest: firstPast,
    top: details.scrollTop,
  }
  details.hidden = true
  sheet.querySelector('[data-discard]').hidden = true
  problem.textContent = ''
  problem.insertAdjacentHTML(
    'beforebegin',
    '<div class="past-view past-bar"><button type="button" class="link" data-back>Back to profile</button>' +
      '<span class="save-status" role="status"></span></div>',
  )
  problem.insertAdjacentHTML('afterend', '<div class="past-view actions save-actions"></div>')
  sheet.insertAdjacentHTML(
    'beforeend',
    '<div class="past-view profile-body member-past"><h3 id="past-title" tabindex="-1">Past picks</h3>' +
      '<div class="past-years" hidden><p class="muted">Not sure? Leave it blank. Changes save automatically.</p>' +
      (me.phase !== 'open'
        ? '<p class="muted">This year’s pick stays private. Changes here only count for the next draw.</p>'
        : '') +
      '<div class="card past-list"><div class="past-head"><span>Year</span><span id="gave-to">Gave to</span></div>' +
      '<div class="past-fields"></div>' +
      '<button type="button" class="link" data-older>+ Add earlier year</button></div></div></div>',
  )
  sheet.querySelector('#past-title').focus()
  savePast(sheet)
}
function closePast(sheet) {
  const { top } = sheet.past,
    details = sheet.querySelector('.profile-body')
  sheet.past = null
  for (const part of sheet.querySelectorAll('.past-view')) part.remove()
  sheet.querySelector('.problem').textContent = ''
  sheet.querySelector('[data-discard]').hidden = !unsavedProfile()
  details.hidden = false
  details.scrollTop = top
  sheet.querySelector('[data-past]').focus({ preventScroll: true })
}
// Back and Close wait for a pick on its way. One that can't be saved stays in view.
async function settledPast(sheet) {
  const { past } = sheet
  return !past.edits.size || ((await savePast(sheet)) && sheet.past === past)
}
async function leavePast(sheet) {
  if ((await settledPast(sheet)) && !busy) closePast(sheet)
}
// The years before the app's first draw, newest first.
const yearsBack = (oldest) =>
  Array.from({ length: site.firstYear - oldest }, (_, index) => site.firstYear - 1 - index)
const pickIn = (picks, year) => picks[year]?.id || ''
// A saved name stays on offer even after it has left the roster.
function memberYear({ dataset, past }, year) {
  const pick = past.saved[year],
    list = nameList(dataset.person)
  if (pick && !list.some(([id]) => id === pick.id)) list.push([pick.id, pick.name])
  // A year drawn by the app always keeps a name.
  if (year < site.firstYear) list.unshift(['', 'Leave blank'])
  return select(
    String(year),
    'y' + year,
    list,
    past.edits.get(year)?.to ?? pickIn(past.saved, year),
    'aria-describedby="gave-to"',
  )
}
// Rows are only drawn again when the years differ, so a menu in use stays open.
function showPast(sheet) {
  const { past } = sheet,
    { saved, edits, through } = past,
    box = sheet.querySelector('.past-years'),
    fields = Array.from(box.querySelectorAll('select')),
    years = Object.keys(saved).map(Number)
  past.oldest = Math.min(past.oldest, ...years)
  const shown = years
    .filter((year) => year >= site.firstYear && year <= through)
    .sort((a, b) => b - a)
    .concat(yearsBack(past.oldest))
  if (fields.map((field) => field.name.slice(1)).join() !== shown.join())
    box.querySelector('.past-fields').innerHTML = shown
      .map((year) => memberYear(sheet, year))
      .join('')
  else
    for (const field of fields) {
      const year = Number(field.name.slice(1)),
        pick = saved[year]
      if (edits.has(year)) continue
      if (pick && !Array.from(field.options).some((option) => option.value === pick.id))
        field.add(new Option(pick.name, pick.id))
      field.value = pickIn(saved, year)
    }
  if (past.oldest <= 1900) box.querySelector('[data-older]')?.remove()
  box.hidden = false
}
function editPast(field) {
  const sheet = field.closest('dialog'),
    { edits, saved } = sheet.past,
    year = Number(field.name.slice(1))
  edits.set(year, { from: edits.get(year)?.from ?? pickIn(saved, year), to: field.value })
  savePast(sheet)
}
// The sticky header reports it, so a problem shows wherever the list is scrolled.
function pastStatus(sheet, text, problem = '', retry = false) {
  const action = (kind, label) =>
    '<button type="button" class="link" data-picks="' + kind + '">' + label + '</button>'
  sheet.querySelector('.past-bar .save-status').textContent = text
  sheet.querySelector('.problem').textContent = problem
  sheet.querySelector('.save-actions').innerHTML = retry
    ? action('retry', 'Try again') +
      (sheet.past.edits.size ? action('discard', 'Discard change') : '')
    : ''
}
// Loading, saving and trying again share one queue, so requests never overlap.
function savePast(sheet) {
  const { past } = sheet
  past.task ??= sendPast(sheet, past).finally(() => {
    past.task = null
  })
  return past.task
}
// A refused or unconfirmed pick may have been saved, so look again before going on.
// Someone else's newer pick is never replaced without asking.
async function sendPast(sheet, past) {
  const here = () => sheet.isConnected && sheet.past === past,
    ask = { year: me.year, person: sheet.dataset.person },
    problems = []
  let refusal = ''
  pastStatus(sheet, past.edits.size ? 'Saving…' : 'Loading…')
  try {
    while (past.check || past.edits.size) {
      if (past.check) {
        const latest = await api('profileHistory', ask)
        if (!here()) return false
        for (const [year, edit] of past.edits) {
          const now = pickIn(latest.past, year),
            tried = past.sent?.year === year
          if (tried && now === past.sent.to) edit.from = now
          if (now === edit.to) past.edits.delete(year)
          else if (now !== edit.from || (tried && refusal && edit.to === past.sent.to)) {
            past.edits.delete(year)
            problems.push(
              year +
                ' · ' +
                ((tried && refusal) ||
                  'This pick was changed somewhere else. Check it before you change it again.'),
            )
          }
        }
        Object.assign(past, {
          saved: latest.past,
          through: latest.through,
          check: false,
          sent: null,
        })
        refusal = ''
        showPast(sheet)
        continue
      }
      const [year, { from, to }] = past.edits.entries().next().value
      if (from !== to) {
        past.sent = { year, to }
        // This person's own History and a blocked draw both depend on it.
        sheet.dataset.stale = 'true'
        let result
        try {
          result = await api('saveProfileHistory', {
            ...ask,
            changes: [{ season: year, previous: from, to }],
          })
        } catch (error) {
          if (error instanceof ConnectionError) throw error
          refusal = error.message
          past.check = true
          if (!here()) return false
          continue
        }
        if (!here()) return false
        Object.assign(past, { saved: result.past, through: result.through, sent: null })
      }
      // It may have been changed again meanwhile. That goes next, over this one.
      const edit = past.edits.get(year)
      if (edit.to === to) past.edits.delete(year)
      else edit.from = to
      showPast(sheet)
    }
  } catch (error) {
    if (!here()) return false
    past.check = true
    const years = Array.from(past.edits.keys()).join(', ')
    pastStatus(
      sheet,
      '',
      (years && years + ' · ') +
        (!(error instanceof ConnectionError)
          ? error.message
          : years
            ? 'Couldn’t confirm this change. Check your connection and try again.'
            : 'Couldn’t load past picks. Check your connection and try again.'),
      true,
    )
    return false
  }
  pastStatus(sheet, '', problems.join(' '))
  return !problems.length
}
async function settlePast(button) {
  const sheet = button.closest('dialog'),
    { past } = sheet,
    [year] = past.edits.keys()
  if (button.dataset.picks === 'discard') {
    past.edits.clear()
    showPast(sheet)
  }
  await savePast(sheet)
  // The button is gone by now. Leave the focus alone if it has moved on.
  if (sheet.past !== past || sheet.querySelector(':focus')) return
  const target =
    sheet.querySelector('[data-picks]') ||
    sheet.querySelector('.member-past [name=y' + year + ']') ||
    sheet.querySelector('#past-title')
  target.focus({ preventScroll: true })
}
