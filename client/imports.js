function select(label, name, list, selected, attrs = '') {
  return (
    '<label>' +
    label +
    '<select name="' +
    name +
    '" ' +
    attrs +
    '>' +
    options(list, selected) +
    '</select></label>'
  )
}
const rows = (people, except) =>
  Object.entries(people)
    .filter(([id]) => id !== except)
    .map(([id, p]) => [id, p.name])
function emailList() {
  return (
    '<details class="email-list"><summary>Import from a spreadsheet</summary>' +
    (me.fictional
      ? '<p>This is a test event. Use made-up names and @example.org addresses only.</p>'
      : '') +
    '<p>Add or update several people at once, including their past picks.</p>' +
    '<p>Keep email addresses private. Whoever uses one first sets its password.</p>' +
    withTip(
      '<p>Choose a CSV file or paste rows. Start with “Name” and “Email”.</p>',
      'columns',
    ) +
    '<form data-op="previewList"><label>CSV file<input type="file" id="list-file" accept=".csv,.tsv,text/csv,text/tab-separated-values"></label>' +
    '<label>Spreadsheet rows<textarea name="text" maxlength="50000" rows="4" required placeholder="Name,Email&#10;Fern,fern@example.org"></textarea></label>' +
    '<button>Preview list</button></form><div id="list-review" aria-live="polite"></div></details>'
  )
}
function reviewList(result, text) {
  const box = $('#list-review')
  box.innerHTML =
    '<article><h3>Review before saving</h3><p>Blank cells keep existing details.' +
    (site.partners ? ' Partners are linked both ways.' : '') +
    '</p>' +
    (result.history
      ? '<div class="notice ' +
        (result.history.issues.length ? 'warning' : '') +
        '"><h3>Past picks</h3><p>' +
        result.history.added +
        ' new picks · ' +
        result.history.same +
        ' already saved</p>' +
        (result.history.issues.length
          ? '<p>We’ll skip these entries. Check them privately.</p><ul>' +
            result.history.issues
              .map((x) => '<li>Row ' + x.row + ', ' + x.year + ' · ' + esc(x.reason) + '</li>')
              .join('') +
            '</ul>'
          : '') +
        '</div>'
      : '') +
    result.rows
      .map(
        (row) =>
          '<div class="email-row"><strong>' +
          esc(row.name) +
          '</strong><span>' +
          esc(row.email || 'No sign-in yet') +
          '</span><small>' +
          esc(row.action) +
          ' · ' +
          esc(profileSummary(row, row.partner)) +
          '</small>' +
          submittedBy(me.family?.find((p) => p.id === row.id)) +
          '</div>',
      )
      .join('') +
    '<button id="save-list">Save changes</button></article>'
  $('#save-list').onclick = () => perform('loadList', { text, version: result.version })
  box.scrollIntoView({ block: 'start' })
}
document.addEventListener('input', (e) => {
  if (e.target.form) e.target.form.dataset.dirty = 'true'
  // The button says what this time would do, a suggestion or a schedule.
  if (e.target.name === 'start')
    e.target.form.querySelector('button').textContent = scheduleLabel(e.target.value)
  if (e.target.matches('.email-list textarea')) $('#list-review').replaceChildren()
})
// A mouse click anywhere in a date field opens its own calendar, as a tap already does.
document.addEventListener('click', (e) => {
  if (pointer !== 'mouse' || !e.target.matches('input[type=date], input[type=datetime-local]'))
    return
  try {
    e.target.showPicker()
  } catch {
    // The field still takes typing, and its own button still works.
  }
})
document.addEventListener('change', async (e) => {
  if (e.target.matches('.member-past select')) return editPast(e.target)
  if (e.target.matches('.past-fields select')) return savePick(e.target)
  if (e.target.matches('.vote-rules select')) return saveVoteRule(e.target)
  if (e.target.matches('form[data-op=choose] input')) {
    showNames(e.target.form, 'want', readChoices(e.target.form).want)
    return keepChoices(e.target.form, 'want')
  }
  if (e.target.name === 'mode')
    $('#extension-fields').innerHTML =
      extensionFields(e.target.value) + extensionNote(e.target.value)
  if (e.target.id !== 'list-file') return
  const file = e.target.files[0],
    area = $('.email-list textarea')
  $('#list-review').replaceChildren()
  area.value = ''
  if (!file) return
  if (file.size > 100000) return message('Choose a CSV file smaller than 100 KB.', true)
  try {
    const text = await file.text()
    if (e.target.files[0] === file && area.isConnected) area.value = text
  } catch {
    message('Could not read the file. Paste the rows instead.', true)
  }
})
