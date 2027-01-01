// Save each edit against the last acknowledged value, even on a fast second tap.
let pendingSave
function savePick(field) {
  const season = Number(field.name.slice(1)),
    to = field.value,
    name = field.selectedOptions[0].text,
    // This year's pick stays in the private reveal, never among the past ones.
    live = 'saved' in field.dataset
  const owner = me,
    status = $('.history-status')
  offerOriginal(field)
  status.classList.remove('failed')
  status.textContent = 'Saving…'
  const task = Promise.resolve(pendingSave)
    .then(async () => {
      if (owner !== me) return false
      const previous = live ? field.dataset.saved : owner.past[season]?.id || ''
      try {
        if (previous !== to) {
          await api('reviewHistory', { year: owner.year, changes: [{ season, previous, to }] })
          if (live) field.dataset.saved = to
          else if (to)
            owner.past[season] = {
              ...owner.past[season],
              id: to,
              name,
              // Keeps Restore original on offer when the page is drawn again.
              assignedId: field.dataset.assigned,
            }
          else delete owner.past[season]
          // A past pick can decide whether a draw works, and admins are told when it can't.
          if (canManage() && mayReply()) setTimeout(refreshAttendance)
        }
        if (pendingSave === task && !status.classList.contains('failed')) {
          status.textContent = ''
        }
        return !status.classList.contains('failed')
      } catch (error) {
        if (field.value === to) field.value = previous
        offerOriginal(field)
        status.classList.add('failed')
        status.textContent =
          season +
          ' · ' +
          (error instanceof ConnectionError
            ? 'Couldn’t confirm this change. Refresh to check your saved picks.'
            : error.message)
        status.scrollIntoView({ block: 'nearest' })
        return false
      }
    })
    .finally(() => {
      if (pendingSave === task) pendingSave = null
    })
  pendingSave = task
}
async function finishEdits() {
  while (pendingSave || choiceSave) if (!(await (pendingSave || choiceSave))) return false
  return true
}
const nameList = (except = me.id) =>
  rows(me.names, except).sort((a, b) => a[1].localeCompare(b[1]))
const pastYear = (year) =>
  select(
    String(year),
    'y' + year,
    [['', 'Leave blank'], ...nameList()],
    me.past[year]?.id || '',
    'aria-describedby="gave-to"',
  )
// A year drawn by the app. The name it drew stays one tap away.
function appYear(year, { id, name, assignedId = id }, live = false) {
  const list = nameList(),
    listed = (key) => list.some(([other]) => other === key)
  if (!listed(assignedId))
    list.push([assignedId, assignedId === id ? name : chosenName(assignedId)])
  if (!listed(id)) list.push([id, name])
  return (
    '<div class="past-saved">' +
    select(
      String(year),
      'y' + year,
      list,
      id,
      'aria-describedby="gave-to" data-assigned="' +
        esc(assignedId) +
        '"' +
        (live ? ' data-saved="' + esc(id) + '"' : ''),
    ) +
    '<button type="button" class="link" data-original ' +
    (id === assignedId ? 'hidden' : '') +
    '>Restore original · ' +
    esc(list.find(([key]) => key === assignedId)[1]) +
    '</button></div>'
  )
}
function offerOriginal(field) {
  const button = field.closest('.past-saved')?.querySelector('[data-original]')
  if (button) button.hidden = field.value === field.dataset.assigned
}
function restoreOriginal(button) {
  const field = button.parentElement.querySelector('select')
  field.value = field.dataset.assigned
  field.focus({ preventScroll: true })
  savePick(field)
}
// Part of the private reveal, so hiding the draw removes it too.
function actualPick({ id, actualId = id }) {
  return (
    '<section class="actual-pick"><div class="card list"><details><summary>Swapped your draw?</summary>' +
    '<p class="muted">Change it here. It stays private this year and only affects future draws.</p>' +
    '<div class="past-head"><span>Year</span><span id="gave-to">I gave to</span></div><div class="past-fields">' +
    appYear(me.year, { id: actualId, name: chosenName(actualId), assignedId: id }, true) +
    '</div><div class="history-status" role="status"></div></details></div></section>'
  )
}
function historyForm(firstVisit = false) {
  const years = Object.keys(me.past).map(Number)
  const oldest = firstVisit ? firstPast : Math.min(oldestPast, ...years)
  const editable = yearsBack(oldest)
  const saved = firstVisit
    ? []
    : years.filter((year) => year >= site.firstYear && year < eventYear()).sort((a, b) => b - a)
  const review =
    '<p class="muted">These help avoid repeats. Not sure? Leave it blank. Changes save automatically.</p>' +
    (me.phase !== 'open' ? '<p class="muted">Changes here only count for the next draw.</p>' : '') +
    (saved.length
      ? '<p class="muted">Swapped your draw? Change that year here. It only affects future draws.</p>'
      : '') +
    '<div class="card past-list"><div class="past-head"><span>Year</span><span id="gave-to">I gave to</span></div>' +
    '<div class="past-fields">' +
    saved.map((year) => appYear(year, me.past[year])).join('') +
    editable.map(pastYear).join('') +
    '</div>' +
    (!firstVisit && oldest > 1900
      ? '<button type="button" class="link" data-older>+ Add earlier year</button>'
      : '') +
    '</div><div class="history-status" role="status"></div>'
  if (firstVisit)
    return (
      '<section class="compact history-intro">' +
      withTip('<h1>Check your past picks</h1>', 'past') +
      review +
      '<div class="actions">' +
      nav('home', 'Continue', '') +
      '</div><p class="muted">You can change these later in “History”.</p></section>'
    )
  return (
    '<div class="personal-past">' + withTip('<h2>My past picks</h2>', 'past') + review + '</div>'
  )
}
function addEarlierYear(button) {
  const fields = button.parentElement.querySelector('.past-fields'),
    sheet = button.closest('.profile-sheet'),
    year = Number(fields.querySelector('label:last-child select').name.slice(1)) - 1
  if (sheet) sheet.past.oldest = year
  else oldestPast = year
  fields.insertAdjacentHTML('beforeend', sheet ? memberYear(sheet, year) : pastYear(year))
  if (year > 1900) return button.scrollIntoView({ block: 'nearest' })
  button.remove()
  fields.querySelector('label:last-child select').focus()
}
