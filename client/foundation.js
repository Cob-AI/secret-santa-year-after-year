const $ = (selector) => document.querySelector(selector)
const welcome = $('main .scene')
const gift = welcome.querySelector('img')
const main = $('main'),
  note = $('aside')
// History starts with the five years before the app's first draw.
const firstPast = site.firstYear - 5
let me = {},
  page = 'home',
  section = 'overview',
  oldestPast = firstPast,
  choiceDraft = null,
  choiceBaseline = null,
  choiceSave = null,
  // Versions sent without a confirmed answer. Any of them could be the saved one.
  choiceUnsure = [],
  choiceField = 'want',
  lostPicker = null,
  replyOrder = null,
  busy = false
// The pinned bars report their height so scrolling and focus stop below them.
const bars = new ResizeObserver(() => {
  const { style } = document.documentElement,
    height = $('header').offsetHeight
  style.setProperty('--header', height + 'px')
  style.setProperty('--covered', height + note.offsetHeight + 'px')
})
bars.observe($('header'))
bars.observe(note)
// In-memory only. An interrupted note keeps its reference through reconnect.
const pendingFeedback = new Map()
const esc = (x) =>
  String(x ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
// The group's own settings arrive as `site`, all plain text. Escape any that reach HTML.
// Without a countdown, a start draws names at once, so its wording changes too.
const timed = (countdown, direct) => (site.countdown ? countdown : direct)
const capital = (text) => text[0].toUpperCase() + text.slice(1)
// Leaves out anything switched off, then reads as a sentence.
function series(items) {
  const shown = items.filter(Boolean)
  return shown.length > 1
    ? shown.slice(0, -1).join(', ') + ' and ' + shown.at(-1)
    : shown.join('')
}
function clock(time) {
  const [hour, minute] = time.split(':').map(Number)
  return (
    (hour % 12 || 12) +
    (minute ? ':' + String(minute).padStart(2, '0') : '') +
    (hour % 24 < 12 ? ' a.m.' : ' p.m.')
  )
}
// A countdown needs its whole hour before the day ends.
const lastStart = timed(
  String(Number(site.dayEnd.slice(0, 2)) - 1).padStart(2, '0') + site.dayEnd.slice(2),
  site.dayEnd,
)
const zoneTime = site.zoneLabel + ' time'
const hoursUntil = (end) =>
  'between ' + clock(site.dayStart) + ' and ' + clock(end) + ' ' + zoneTime
// A day of any year, from MM-DD.
const dayLabel = (day) =>
  new Date('2024-' + day + 'T12:00:00Z').toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  })
const deadlineDay =
  site.deadline === 'thanksgiving'
    ? 'the Tuesday after ' + (site.holidayName || 'Canadian Thanksgiving')
    : dayLabel(site.deadline)
// The name of the shared tab. With any other name, the words around it turn neutral too.
const groupTab = site.groupTab || 'Family'
const kin = (family, group) => (groupTab === 'Family' ? family : group)
// Where admins share news, and what they share there.
const onFacebook = site.shareChannel !== 'group'
const shareName = onFacebook ? 'Facebook message' : 'group message'
const shareTarget = onFacebook
  ? kin('the family', 'your') + ' Facebook group'
  : 'the ' + kin('family', 'group')
const nav = (key, label, style = 'link') =>
  '<button type="button" class="' +
  style +
  '" data-page="' +
  key +
  '" aria-current="' +
  (page === key) +
  '">' +
  label +
  '</button>'
const btn = (op, label, style = '') =>
  '<button type="button" class="' + style + '" data-act="' + op + '">' + label + '</button>'
const field = (label, name, type = 'text', attrs = '') =>
  '<label>' +
  label +
  '<input name="' +
  name +
  '" type="' +
  type +
  '" ' +
  attrs +
  ' required></label>'
const form = (op, body, submit, attrs = '') =>
  '<form data-op="' + op + '" ' + attrs + '>' + body + '<button>' + submit + '</button></form>'
const options = (list, selected = '') =>
  list
    .map(
      ([id, name]) =>
        '<option value="' +
        esc(id) +
        '" ' +
        (id === selected ? 'selected' : '') +
        '>' +
        esc(name) +
        '</option>',
    )
    .join('')
// Background only. Status, deadlines, consequences and fixes stay on the page.
const tips = {
  past: ['Why past picks matter', 'Rule: No repeats for two years. We aim for five.'],
  partner: ['How partners work', 'Want to draw your partner? Add them here.'],
  countdown: [
    timed('When a countdown can start', 'When names can be drawn'),
    timed('Starts', 'Draws') +
      ' run from ' +
      clock(site.dayStart) +
      ' to ' +
      clock(lastStart) +
      ' ' +
      esc(zoneTime) +
      '.',
  ],
  alerts: ['How the test works', 'Tests don’t affect the draw.'],
  columns: [
    'Other columns you can add',
    [
      site.partners && 'Partner',
      site.generations && 'Generation',
      'Preferred name',
      site.firstYear - 1 + ' name',
    ]
      .filter(Boolean)
      .map((name) => '“' + name + '”')
      .join(', ') + '.',
  ],
  different: ['What your answer means', '“Yes” means your pick may change.'],
  redraw: [
    'How the redraw works',
    [
      '1. We ask who’s open to a change.',
      '2. Best match ready? We redraw now.',
      '3. At 48 hours we use the best valid draw.',
      '4. Still stuck? The super admin follows up.',
    ]
      .map((step) => '<span class="step">' + step + '</span>')
      .join(' '),
  ],
}
// Matches the stylesheet. Here a note opens in the page, below its button.
const tipsInline = window.matchMedia('(hover: none), (pointer: coarse), (max-width: 780px)')
let tip = null,
  // What opened the note: mouse, focus or tap. Only a second tap closes it again.
  tipBy = '',
  tipTimer,
  tipCount = 0,
  pressing = false,
  pointer = ''
// Keep these outside headings, labels and summaries, so they never join their names.
function withTip(body, key) {
  const [label, text] = tips[key],
    id = 'tip-' + ++tipCount
  return (
    '<div class="tip-head">' +
    body +
    '<span class="tip"><button type="button" data-tip="' +
    key +
    '" aria-label="' +
    label +
    '" aria-describedby="' +
    id +
    '"><span aria-hidden="true">?</span></button><span role="tooltip" id="' +
    id +
    '" hidden>' +
    text +
    '</span></span></div>'
  )
}
function closeTip() {
  clearTimeout(tipTimer)
  if (tip) tip.querySelector('[role=tooltip]').hidden = true
  tip = null
}
// Closing a note in the page moves what follows, so let the tap land first.
function closeTipSoon() {
  clearTimeout(tipTimer)
  tipTimer = setTimeout(closeTip, 350)
}
function openTip(box, by) {
  const button = box.querySelector('button'),
    top = button.getBoundingClientRect().top
  if (tip !== box) closeTip()
  clearTimeout(tipTimer)
  tip = box
  tipBy = by
  const bubble = tip.querySelector('[role=tooltip]')
  bubble.hidden = false
  if (!tipsInline.matches) return placeTip()
  // Closing a note higher up must not move this button. Then show the whole note.
  const shift = button.getBoundingClientRect().top - top
  if (shift) window.scrollBy({ top: shift, behavior: 'instant' })
  const below = bubble.getBoundingClientRect().bottom + 12 - window.innerHeight
  if (below > 0) window.scrollBy({ top: below, behavior: 'instant' })
}
// Beside the button, over the empty end of its row. Without room there, above it,
// or below it when the pinned bars are in the way. Always inside the screen.
// A row that ends in its own control has no empty end, so the note clears that too.
function placeTip() {
  if (!tip || tipsInline.matches) return
  const bubble = tip.querySelector('[role=tooltip]'),
    tall = Math.ceil(bubble.getBoundingClientRect().height),
    at = tip.querySelector('button').getBoundingClientRect(),
    control = tip.closest('.list-head')?.querySelector('[data-pick]')?.getBoundingClientRect(),
    width = document.documentElement.clientWidth,
    height = window.innerHeight,
    edge = 12,
    pinned = [$('header'), note, $('.tabs')].filter(Boolean),
    covered = Math.max(...pinned.map((bar) => bar.getBoundingClientRect().bottom))
  if (at.bottom <= covered || at.top >= height) return closeTip()
  // The button's box is larger than its circle, so these leave no gap to cross.
  const level = at.bottom - 10 - tall,
    beside = !control && at.right - 6 + bubble.offsetWidth <= width - edge && level >= covered,
    above = Math.min(at.top + 6, control?.top ?? Infinity) - tall,
    below = Math.max(at.bottom - 6, control?.bottom ?? 0),
    left = beside ? at.right - 6 : at.left + at.width / 2 - bubble.offsetWidth / 2,
    top = beside ? level : above >= covered + edge ? above : below
  bubble.style.left = Math.max(edge, Math.min(left, width - bubble.offsetWidth - edge)) + 'px'
  bubble.style.top = Math.max(edge, Math.min(top, height - tall - edge)) + 'px'
}
document.addEventListener('pointerover', (e) => {
  const box = e.target.closest?.('.tip')
  if (!box || tipsInline.matches || e.pointerType === 'touch') return
  clearTimeout(tipTimer)
  // Even a note opened by keyboard closes once the mouse has been over it and left.
  if (!box.contains(e.relatedTarget)) openTip(box, 'mouse')
})
document.addEventListener('pointerout', (e) => {
  if (!tip || tipsInline.matches || e.pointerType === 'touch') return
  if (!tip.contains(e.target) || tip.contains(e.relatedTarget)) return
  tipTimer = setTimeout(closeTip, 200)
})
document.addEventListener('pointerdown', (e) => {
  pressing = true
  pointer = e.pointerType
  if (tipsInline.matches) clearTimeout(tipTimer)
  else if (!tip?.contains(e.target)) closeTip()
})
document.addEventListener('pointerup', (e) => {
  pressing = false
  if (tip && tipsInline.matches && !tip.contains(e.target)) closeTipSoon()
})
// A scroll cancels the tap, so an open note stays.
document.addEventListener('pointercancel', () => {
  pressing = false
})
document.addEventListener('focusin', (e) => {
  if (tip?.contains(e.target)) return
  if (e.target.matches('[data-tip]:focus-visible')) openTip(e.target.parentElement, 'focus')
  else if (!tipsInline.matches) closeTip()
  else if (tip && !pressing) closeTipSoon()
})
// Focus shows it, and so does hover where it floats. A tap or key press keeps it open,
// and the next one closes it. A mouse click never outlasts the hover.
document.addEventListener('click', (e) => {
  const box = e.target.closest('[data-tip]')?.parentElement
  if (!box) return
  if (e.detail && pointer !== 'touch' && !tipsInline.matches) openTip(box, 'mouse')
  else if (tip === box && tipBy === 'tap') closeTip()
  else openTip(box, 'tap')
})
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !tip) return
  e.preventDefault()
  closeTip()
})
document.addEventListener('scroll', placeTip, { capture: true, passive: true })
window.addEventListener('resize', placeTip)
let noteTimer
