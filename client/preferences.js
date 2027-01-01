// Keep unsaved choices through a redraw or a visit to another page, never past sign-out.
const choiceKey = () => me.id + ':' + me.year
function keepChoices(form, field) {
  choiceField = field
  choiceDraft = { key: choiceKey(), ...readChoices(form) }
  saveChoices()
}
// The list edited last reports the save. The form itself is never redrawn.
function choiceStatus(text, state = '', actions = '') {
  for (const box of document.querySelectorAll('.preferences [data-list]')) {
    const here = box.dataset.list === choiceField,
      status = box.querySelector('.save-status')
    status.className = 'save-status ' + (here ? state : '')
    status.textContent = here ? text : ''
    box.querySelector('.save-actions').innerHTML = here ? actions : ''
    if (here && state === 'failed') status.scrollIntoView({ block: 'nearest' })
  }
}
const choiceAction = (kind, label) =>
  '<button type="button" class="link" data-choices="' + kind + '">' + label + '</button>'
// One save at a time. Edits made meanwhile go together in the next one.
function saveChoices() {
  choiceSave ??= sendChoices().finally(() => {
    choiceSave = null
  })
}
async function sendChoices() {
  const key = choiceKey()
  // An unconfirmed save may have arrived, so look before sending again.
  let check = choiceUnsure.length > 0,
    refusal = null
  choiceStatus('Saving…')
  try {
    while (choiceDraft) {
      while (busy) await new Promise((done) => setTimeout(done, 50))
      if (choiceDraft?.key !== key || choiceKey() !== key || !mayChoose()) return false
      if (check) {
        const before = choiceTerms(choiceBaseline)
        if (!(await recheckChoices(key, refusal))) return false
        // Nothing newer explains the refusal, so report it instead of looping.
        if (refusal && choiceTerms(choiceBaseline) === before) throw refusal
        check = false
        refusal = null
      }
      const draft = choiceDraft,
        { want, avoid, ranked } = draft,
        sent = { want, avoid, ranked }
      if (choiceTerms(sent) !== choiceTerms(choiceBaseline)) {
        choiceUnsure.push(choiceTerms(sent))
        try {
          await api('choose', { year: me.year, ...sent, baseline: choiceBaseline })
        } catch (error) {
          if (error instanceof ConnectionError) throw error
          choiceUnsure.pop()
          refusal = error
          check = true
          continue
        }
        if (choiceDraft?.key !== key) return false
        choiceBaseline = me.mine = sent
      }
      choiceUnsure = []
      if (choiceDraft === draft) choiceDraft = null
    }
    if (choiceKey() !== key) return false
    choiceStatus('')
    return true
  } catch (error) {
    if (choiceDraft?.key === key)
      choiceStatus(
        error instanceof ConnectionError
          ? 'Couldn’t save your latest changes. Check your connection and try again.'
          : error.message,
        'failed',
        choiceAction('retry', 'Try again'),
      )
    return false
  }
}
// Compare what the server holds with what this page knows. Someone else's newer
// version is never replaced without asking.
async function recheckChoices(key, refusal) {
  const next = await api('view')
  if (choiceDraft?.key !== key) return false
  if (
    next.id !== me.id ||
    next.year !== me.year ||
    next.historyOnly ||
    next.registrationClosedUntilOpen ||
    next.phase !== 'open' ||
    !next.active ||
    next.retired
  ) {
    if (!showView(next, true) && refusal) message(refusal.message, true)
    return false
  }
  const known = [choiceBaseline, choiceDraft].map(choiceTerms).concat(choiceUnsure)
  if (known.includes(choiceTerms(next.mine))) {
    me.mine = choiceBaseline = next.mine
    return true
  }
  showView(next, true)
  choiceStatus(
    'Your preferences were changed somewhere else, so these latest changes aren’t saved.',
    'failed',
    choiceAction('mine', 'Keep these changes') + choiceAction('saved', 'Use the other version'),
  )
  return false
}
function settleChoices(button) {
  const field = button.closest('[data-list]').dataset.list,
    { choices } = button.dataset
  if (choices === 'mine') choiceBaseline = me.mine
  if (choices !== 'retry') choiceUnsure = []
  if (choices === 'saved') {
    choiceDraft = null
    render()
  } else saveChoices()
  $('[data-pick=' + field + ']').focus({ preventScroll: true })
}
// Each selected name carries its own hidden field, so the rows are the order.
function readChoices(form) {
  const data = new FormData(form)
  const want = data.getAll('want')
  return { want, avoid: data.getAll('avoid'), ranked: data.has('ranked') && want.length > 1 }
}
const choiceTerms = ({ want, avoid, ranked }) => JSON.stringify([want, avoid, !!ranked])
// Undone edits, or ones that did reach the server, are no longer unsaved.
const unsavedChoices = () =>
  choiceDraft?.key === choiceKey() &&
  (choiceUnsure.length > 0 ||
    ![choiceBaseline, me.mine].some((saved) => choiceTerms(saved) === choiceTerms(choiceDraft)))
// Changes that leaving now would lose.
const choicesAtRisk = () => mayChoose() && unsavedChoices()
const preferenceLists = {
  want: {
    title: 'Preferred names',
    hint: 'For this year only. We’ll try to match one.',
    pick: 'Choose preferred names',
  },
  avoid: {
    title: 'Names to avoid',
    hint: 'We’ll try to avoid these names each year until you remove them.',
    pick: 'Choose names to avoid',
  },
}
// A saved name stays until its owner removes it, even if it has left the roster.
const chosenName = (id) => me.names[id]?.name || 'Name no longer listed'
// Only your own past picks explain a name here. Nobody else's rules ever show.
function recentPick(id) {
  const year = [me.year - 1, me.year - 2].find((past) => me.past[past]?.id === id)
  return year ? 'Your ' + year + ' pick' : ''
}
function nameRows(field, ids, ordered) {
  const move = (name, step, way, arrow, stop) =>
    '<button type="button" class="light" data-move="' +
    step +
    '" aria-label="Move ' +
    name +
    ' ' +
    way +
    '" ' +
    (stop ? 'disabled' : '') +
    '>' +
    arrow +
    '</button>'
  return ids
    .map((id, index) => {
      const name = esc(chosenName(id)),
        recent = field === 'want' && recentPick(id)
      return (
        '<li data-id="' +
        esc(id) +
        '"><input type="hidden" name="' +
        field +
        '" value="' +
        esc(id) +
        '"><span>' +
        name +
        (recent ? '<small>' + recent + '. Won’t count.</small>' : '') +
        '</span>' +
        (ordered
          ? move(name, -1, 'up', '↑', index === 0) +
            move(name, 1, 'down', '↓', index === ids.length - 1)
          : '') +
        '<button type="button" class="link" data-remove aria-label="Remove ' +
        name +
        '">×</button></li>'
      )
    })
    .join('')
}
function nameCard(field, ids, ranked = false) {
  const { title, hint, pick } = preferenceLists[field]
  const wishes = field === 'want',
    ordered = ranked && ids.length > 1,
    tag = wishes ? 'ol' : 'ul',
    heading = '<h3 id="' + field + '-title">' + title + '</h3>'
  return (
    '<div class="chosen' +
    (wishes ? ' ranking' : '') +
    '" data-list="' +
    field +
    '" role="group" aria-labelledby="' +
    field +
    '-title"><div class="list-head">' +
    (wishes && site.partners ? withTip(heading, 'partner') : heading) +
    '<button type="button" class="light" data-pick="' +
    field +
    '" aria-label="' +
    pick +
    '" aria-haspopup="dialog">Choose</button></div>' +
    '<span class="save-status" role="status"></span><div class="actions save-actions"></div><p class="muted">' +
    hint +
    '</p>' +
    (wishes
      ? '<label class="switch" ' +
        (ids.length < 2 ? 'hidden' : '') +
        '><span>Put these names in order<small>First choice at the top. If off, all count equally.</small></span><input type="checkbox" role="switch" name="ranked" ' +
        (ordered ? 'checked' : '') +
        '></label>'
      : '') +
    '<' +
    tag +
    ' role="list" class="names' +
    (ordered ? ' ordered' : '') +
    '" ' +
    (ids.length ? '' : 'hidden') +
    '>' +
    nameRows(field, ids, ordered) +
    '</' +
    tag +
    '><p class="visually-hidden" role="status"></p></div>'
  )
}
function showNames(form, field, ids) {
  const box = form.querySelector('[data-list=' + field + ']'),
    list = box.querySelector('.names')
  // A hidden switch must not rank names added later.
  if (field === 'want' && ids.length < 2) form.elements.ranked.checked = false
  const ordered = field === 'want' && ids.length > 1 && form.elements.ranked.checked
  if (field === 'want') box.querySelector('.switch').hidden = ids.length < 2
  list.hidden = !ids.length
  list.classList.toggle('ordered', ordered)
  list.innerHTML = nameRows(field, ids, ordered)
}
function removeName(button) {
  const { form } = button,
    item = button.closest('li'),
    box = button.closest('[data-list]')
  const field = box.dataset.list,
    ids = readChoices(form)[field]
  const at = ids.indexOf(item.dataset.id)
  const [id] = ids.splice(at, 1)
  showNames(form, field, ids)
  keepChoices(form, field)
  const left = box.querySelectorAll('[data-remove]')
  const target = left[Math.min(at, left.length - 1)] || box.querySelector('[data-pick]')
  target.focus()
  box.querySelector('.visually-hidden').textContent = chosenName(id) + ' removed'
}
// A redraw can remove an open picker without closing it.
function releasePicker() {
  if (window.visualViewport) visualViewport.onresize = null
}
// Nothing leaves the picker until Done, which also saves.
function pickNames(button) {
  const { form } = button,
    field = button.dataset.pick,
    other = field === 'want' ? 'avoid' : 'want'
  const chosen = readChoices(form),
    before = chosen[field],
    picked = new Set(before),
    people = nameList()
  const { title } = preferenceLists[field]
  const dialog = document.createElement('dialog')
  dialog.className = 'picker'
  dialog.setAttribute('aria-labelledby', 'picker-title')
  dialog.innerHTML =
    '<div class="picker-bar"><button type="button" class="link" data-picker="cancel">Cancel</button><h2 id="picker-title" tabindex="-1">' +
    title +
    '</h2><button type="button" data-picker="done">Done</button></div>' +
    '<input type="search" aria-label="Search names" placeholder="Search names" autocomplete="off" autocorrect="off" spellcheck="false">' +
    '<p class="muted" role="status"></p>' +
    '<div class="card picker-list" role="group" aria-labelledby="picker-title">' +
    people
      .map(([id, name]) => {
        // An older save could hold a name in both lists. It can still be cleared here.
        const taken = chosen[other].includes(id) && !picked.has(id)
        // The same goes for a saved name that has since become a recent pick.
        const recent = field === 'want' && recentPick(id)
        return (
          '<label><input type="checkbox" value="' +
          esc(id) +
          '" ' +
          (picked.has(id) ? 'checked' : '') +
          (taken || (recent && !picked.has(id)) ? 'disabled' : '') +
          '><span>' +
          esc(name) +
          (recent
            ? '<small>' + recent + '</small>'
            : taken
              ? '<small>In “' + preferenceLists[other].title + '”. Remove it there first.</small>'
              : '') +
          '</span></label>'
        )
      })
      .join('') +
    '</div>'
  const search = dialog.querySelector('[type=search]'),
    list = dialog.querySelector('.picker-list'),
    labels = Array.from(list.children)
  const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
  const filter = () => {
    const wanted = plain(search.value)
    labels.forEach((label, index) => {
      label.hidden = !plain(people[index][1]).includes(wanted)
    })
    list.hidden = labels.every((label) => label.hidden)
    dialog.querySelector('[role=status]').textContent =
      (list.hidden ? 'No matching names · ' : '') + picked.size + ' selected'
  }
  filter()
  search.oninput = filter
  search.onkeydown = (e) => {
    if (e.key !== 'Enter' || e.isComposing) return
    e.preventDefault()
    list.querySelector('label:not([hidden]) input:enabled')?.focus()
  }
  // Names already in the list keep their place. New ones join the end as picked.
  const result = () => [
    ...before.filter((id) => picked.has(id)),
    ...Array.from(picked).filter((id) => !before.includes(id)),
  ]
  list.onchange = (e) => {
    if (e.target.checked) picked.add(e.target.value)
    else picked.delete(e.target.value)
    dialog.toggleAttribute('data-changed', result().join() !== before.join())
    filter()
  }
  dialog.querySelector('[data-picker=done]').onclick = () => {
    const ids = result()
    if (ids.join() !== before.join()) {
      showNames(form, field, ids)
      keepChoices(form, field)
      form.querySelector('[data-list=' + field + '] .visually-hidden').textContent =
        title + ' · ' + ids.length + ' selected'
    }
    dialog.close()
  }
  dialog.querySelector('[data-picker=cancel]').onclick = () => dialog.close()
  // An on-screen keyboard shortens the picker instead of covering the names.
  const fit = () =>
    dialog.style.setProperty('--room', visualViewport.height * visualViewport.scale + 'px')
  fit()
  visualViewport.onresize = fit
  dialog.onclose = () => {
    releasePicker()
    dialog.remove()
    // Newer saved names may have arrived while someone was only looking.
    const clean = button.isConnected && !choiceDraft
    if (clean && choiceTerms(choiceBaseline) !== choiceTerms(me.mine)) {
      render()
      $('[data-pick=' + field + ']')?.focus()
    } else button.focus()
  }
  main.append(dialog)
  dialog.showModal()
  // Starting on the title keeps that keyboard closed until someone wants to search.
  dialog.querySelector('h2').focus()
}
function moveWish(button) {
  const { form } = button,
    step = Number(button.dataset.move)
  const ids = readChoices(form).want
  const from = ids.indexOf(button.closest('li').dataset.id),
    to = from + step
  if (!ids[to]) return
  ids.splice(to, 0, ...ids.splice(from, 1))
  showNames(form, 'want', ids)
  keepChoices(form, 'want')
  const item = form.querySelectorAll('.ranking li')[to]
  const again = item.querySelector('[data-move="' + step + '"]')
  const target = again.disabled ? item.querySelector('button:enabled') : again
  target.focus()
  form.querySelector('.ranking .visually-hidden').textContent =
    chosenName(ids[to]) + ' is now ' + (to + 1) + ' of ' + ids.length
}
function preferences() {
  if (!mayChoose()) return ''
  const { want, avoid, ranked } = choiceDraft?.key === choiceKey() ? choiceDraft : me.mine
  return (
    '<div class="preferences"><h2>Preferences</h2>' +
    '<p class="muted">Your preferences are private.</p>' +
    '<form data-op="choose" class="card">' +
    nameCard('want', want, !!ranked) +
    nameCard('avoid', avoid) +
    '</form></div>'
  )
}
