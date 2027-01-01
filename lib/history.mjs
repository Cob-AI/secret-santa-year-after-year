import { site } from './config.mjs'
import { check, requireThat, normalize, displayName } from './common.mjs'

export const firstLiveYear = site.firstYear

function checkSeason(year) {
  check(
    Number.isInteger(year) && year >= 1900 && year < firstLiveYear,
    'Only years before the first app draw can be edited.',
  )
}

// The recipient drawn by the app, which corrections never change.
function assignedPick(s, season, id) {
  if (season === s.year) return s.phase === 'released' ? s.history[season]?.[id] : undefined
  const { picks, kept } = s.archives[season] ?? {}
  return (picks ?? kept)?.[id]
}

// When Christmas arrives before a redraw finishes, the earlier picks stand for
// everyone who stayed, unless their recipient left. A correction stands too,
// unless it names someone who left. The archive keeps the assigned picks and
// history gets the actual ones.
export function keptPicks(s, prior) {
  const left = (id) => Object.hasOwn(prior, id) && s.people[id]?.active !== true
  const assigned = {},
    actual = {}
  for (const [id, pick] of Object.entries(prior)) {
    const gift = s.actualGifts?.[id]
    const to = gift?.assignedId === pick && !left(gift.to) ? gift.to : pick
    if (left(id) || left(to)) continue
    assigned[id] = pick
    actual[id] = to
  }
  return { assigned, actual }
}

// Who this giver is actually giving to this year. Only their own reveal may
// use it. A correction lapses when a redraw changes the pick it was made for.
export function actualPick(s, id) {
  const assigned = assignedPick(s, s.year, id)
  const gift = s.actualGifts?.[id]
  return assigned && gift?.assignedId === assigned ? gift.to : assigned
}

export function personalHistory(s, id) {
  const past = {}
  for (const [year, picks] of Object.entries({ ...s.history, ...s.pendingHistory })) {
    const target = picks[id]
    if (Number(year) < s.year && target) {
      past[year] = {
        id: target,
        name: displayName(s.archives[year]?.people[target] || s.people[target]),
      }
      if (Number(year) >= firstLiveYear) past[year].assignedId = assignedPick(s, Number(year), id)
    }
  }
  return past
}

function checkTarget(s, from, to, picks, season, inProfile = false) {
  check(
    typeof to === 'string' && Object.hasOwn(s.people, to) && to !== from,
    inProfile && from === to ? 'Someone can’t give to themselves.' : 'Choose someone else on the roster.',
  )
  check(
    !Object.entries(picks).some(([giver, r]) => giver !== from && r === to),
    inProfile
      ? 'Someone else already gave to that person. If that’s wrong, correct their pick first.'
      : 'That recipient is already recorded for ' +
        season +
        '. Check the year or ask an admin for help.',
  )
}

// Explicit edits include the last value seen. Validate the complete batch
// before changing any year. Closed seasons keep using their frozen history.
export function editHistory(s, id, changes, { inProfile = false } = {}) {
  check(Array.isArray(changes) && changes.length <= 127, 'Check your history entries.')
  const updates = {}
  for (const entry of changes) {
    check(
      entry && typeof entry === 'object' && !Object.hasOwn(entry, 'from'),
      'Only your own history can be edited.',
    )
    const { season, previous, to } = entry
    const live = Number.isInteger(season) && season >= firstLiveYear
    if (live) {
      check(
        assignedPick(s, season, id),
        inProfile ? 'There’s no saved pick for this year.' : 'You don’t have a released pick to correct for that year.',
      )
      if (inProfile) check(to !== '', 'Choose a name. This year can’t be left blank.')
    } else checkSeason(season)
    check(!Object.hasOwn(updates, season), 'Enter one pick per year.')
    const current =
      season === s.year
        ? { [id]: actualPick(s, id) }
        : (s.pendingHistory?.[season] ?? s.history[season] ?? {})
    requireThat(
      (current[id] ?? '') === previous,
      inProfile
        ? 'This pick was changed somewhere else. Check it before you change it again.'
        : 'Your history changed. Refresh before saving again.',
      409,
    )
    // Each side of a swap is entered separately, so app seasons allow duplicates.
    // They can be reset to the assigned pick but never cleared.
    if (live || to !== '') checkTarget(s, id, to, live ? {} : current, season, inProfile)
    if (previous === to) continue
    const picks = { ...current }
    if (to === '') delete picks[id]
    else picks[id] = to
    updates[season] = picks
  }
  for (const [season, picks] of Object.entries(updates)) {
    if (Number(season) === s.year) {
      const assignedId = assignedPick(s, s.year, id)
      if (picks[id] === assignedId) delete s.actualGifts?.[id]
      else (s.actualGifts ??= {})[id] = { assignedId, to: picks[id] }
      continue
    }
    const history = s.phase === 'open' ? s.history : (s.pendingHistory ??= {})
    history[season] = picks
    if (Number(season) >= firstLiveYear) continue
    // A deliberate clearing must also survive an older spreadsheet.
    const edited = (s.historyEdits ??= {})
    ;(edited[season] ??= {})[id] = true
    delete s.imported?.[season]?.[id]
  }
}
export function applyEdits(s) {
  Object.assign(s.history, s.pendingHistory)
  delete s.pendingHistory
  // Only a rollover archives the current year. Reopening keeps corrections.
  const archive = s.archives[s.year]
  if (!archive) return
  // Build a new object because the archive shares the released picks.
  if (archive.picks)
    s.history[s.year] = Object.fromEntries(
      Object.keys(archive.picks).map((id) => [id, actualPick(s, id)]),
    )
  delete s.actualGifts
}
export function savePast(s, season, from, to, personal = false) {
  checkSeason(season)
  check(
    typeof from === 'string' && Object.hasOwn(s.people, from),
    'Choose a giver from the roster.',
  )
  const picks = s.history[season] ?? {}
  if (personal) {
    check(
      !s.imported?.[season]?.[from] || picks[from] === to,
      'This conflicts with imported history. Review your past picks first.',
    )
    return editHistory(s, from, [{ season, previous: picks[from] ?? '', to }])
  }
  if (picks[from] === to && typeof to === 'string' && to) return
  check(
    !s.historyEdits?.[season]?.[from] && !picks[from],
    'This would overwrite a prior entry. Check the historical record.',
  )
  checkTarget(s, from, to, picks, season)
  ;(s.history[season] ??= {})[from] = to
  s.imported ??= {}
  ;(s.imported[season] ??= {})[from] = true
}

// Remove confidence annotations only at the edges. Keep the whole name
// for lookup so two alternatives cannot be mistaken for one person.
export function recipientLabel(text) {
  const words = normalize(text).replace(/[?()]/g, ' ').replace(/\s+/g, ' ').trim()
  const qualifier =
    /^(?:i think|maybe|probably|possibly|unsure|not sure|best guess|i guess)(?:[\s,:-]+|$)|[\s,:-]+(?:i think|maybe|probably|possibly|unsure|not sure|best guess|i guess)$/g
  return words.replace(qualifier, '').trim()
}

// Import a partial snapshot in two passes. Check duplicate claims before
// applying any of them, so spreadsheet row order cannot decide a conflict.
export function mergeHistory(state, entries) {
  const labels = new Map()
  for (const [id, p] of Object.entries(state.people)) {
    for (const name of [p.name, displayName(p)]) {
      const [first, last] = name.split(/\s+(.+)/)
      for (const label of [name, first, last && first + ' ' + last[0]].filter(Boolean)) {
        const key = normalize(label)
        if (!labels.has(key)) labels.set(key, id)
        else if (labels.get(key) !== id) labels.set(key, null)
      }
    }
  }
  const report = { added: 0, same: 0, issues: [] }
  const issues = (row, year, reason) => report.issues.push({ row, year, reason })
  const claims = new Map()
  for (const { id, row, history } of entries) {
    for (const [season, text] of history) {
      if (!text) continue
      const label = recipientLabel(text)
      if (!label) continue
      const to = labels.get(label)
      if (!to) issues(row, season, 'Check the recipient’s full name.')
      else if (to === id) issues(row, season, 'A person cannot draw themselves.')
      else {
        const key = season + '-' + to
        if (!claims.has(key)) claims.set(key, [])
        claims.get(key).push({ row, season, to, id })
      }
    }
  }
  for (const group of claims.values()) {
    for (const { row, season, to, id } of group) {
      const picks = state.history[season] ?? {}
      if (picks[id] === to) report.same++
      else if (group.length > 1 || Object.values(picks).includes(to))
        issues(row, season, 'The same recipient appears twice.')
      else if (picks[id] || state.historyEdits?.[season]?.[id])
        issues(row, season, 'Kept a different saved answer. Check privately.')
      else {
        savePast(state, season, id, to)
        report.added++
      }
    }
  }
  return report
}
