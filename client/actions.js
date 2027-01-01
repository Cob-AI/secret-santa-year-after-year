async function perform(op, b = {}) {
  if (busy) return
  // The answer belongs to the redraw on screen, even if an earlier save finishes first.
  if (op in redrawFocus) b.redrawId = me.redraw?.id
  if ((pendingSave || choiceSave) && (!(await finishEdits()) || busy)) return
  if (
    op === 'logout' &&
    choicesAtRisk() &&
    !confirm('Your latest preference changes aren’t saved. Sign out anyway?')
  )
    return
  busy = true
  holdFields(true)
  message('')
  try {
    if (me.id) b.year = me.year
    if (['setAdmin', 'setReply', 'setWindow', 'setVoteRule'].includes(op))
      b.version = me.management.version
    if (op === 'setWindow' && ['start', 'schedule'].includes(b.mode)) {
      const missing = me.family.filter((p) => p.response === 'pending').map((p) => p.name)
      const text = missing.length
        ? 'No reply from ' +
          missing.join(', ') +
          '. The ' +
          timed('countdown', 'draw') +
          ' will wait until all replies are recorded. '
        : ''
      if (
        !confirm(
          text +
            (needsVote(b.start)
              ? timed('Suggest starting the countdown ', 'Suggest drawing names ') +
                (b.mode === 'start' ? 'early' : fieldTime(b.start)) +
                '? This counts as your vote. ' +
                timed('Nothing starts', 'No names are drawn') +
                ' until ' +
                voters('early') +
                ' agree.'
              : b.mode === 'start'
                ? me.season.nextAllowed
                  ? timed('Start a full hour at ', 'Queue the draw for ') +
                    localTime(me.season.nextAllowed) +
                    '?'
                  : timed(
                      'Start a full 60-minute countdown now?',
                      'Draw names now? Registration closes right away.',
                    )
                : timed('Schedule a 60-minute countdown for ', 'Schedule the draw for ') +
                  fieldTime(b.start) +
                  '?'),
        )
      )
        return
    }
    if (
      op === 'setAdmin' &&
      !confirm(b.enabled ? 'Give this person admin access?' : 'Remove this person’s admin access?')
    )
      return
    if (['person', 'lock'].includes(op)) b.rosterVersion = me.rosterVersion || me.management?.version
    if (op === 'withdraw') {
      const person = b.out && members().find((p) => p.id === b.out)
      if (b.out && !person) return
      if (b.out === me.id) delete b.out
      if (
        !confirm(
          (b.out
            ? 'Record that ' + person.name + ' is withdrawing from this year’s draw? They'
            : 'Withdraw from this year’s draw? You') +
            ' won’t give or get a gift, and other people may get a different name. This takes effect right away and can’t be undone here.',
        )
      )
        return
    }
    if (
      op === 'fullVote' &&
      b.approve &&
      // Another admin may have just voted, so any vote could be the last one.
      !confirm(
        'Approve a full redraw? If this completes the vote, everyone gets a different name immediately.',
      )
    )
      return
    if (op === 'release') {
      if (!confirm('Let everyone taking part see their draw now?')) return
      b.version = me.draft.version
    }
    if (
      op === 'rollover' &&
      !confirm('Archive this Christmas and open next year? This ends the current draw reveal.')
    )
      return
    if (
      op === 'reopen' &&
      me.draft &&
      !confirm('Discard the unreleased draw and reopen submissions?')
    )
      return
    if (op === 'feedback') {
      const key = JSON.stringify([me.id, me.year, b.kind, b.message.trim()])
      b.receipt = pendingFeedback.get(key) ?? crypto.randomUUID()
      pendingFeedback.set(key, b.receipt)
    }
    // Someone who hasn't agreed is voting against it, not taking back a vote.
    const against =
      op === 'fullVote'
        ? !b.approve && !me.redraw?.admin?.myVote
        : b.mode === 'declineEarly' && !me.management.earlyVote?.myVote
    const result = op === 'refresh' ? {} : await api(op, b)
    if (op === 'previewList') {
      if ($('.email-list textarea').value === b.text) reviewList(result, b.text)
      return
    }
    if (op === 'reveal') {
      if (document.hidden) return
      main.innerHTML =
        '<section class="answer"><p>You drew</p><h1>' +
        esc(result.name) +
        '</h1><p>Make it wonderfully unnecessary.</p>' +
        nav('home', 'Hide my draw', '') +
        '</section>' +
        (result.id ? actualPick(result) : '')
      window.scrollTo(0, 0)
      main.focus({ preventScroll: true })
      return
    }
    if (['join', 'setup', 'logout', 'login'].includes(op)) {
      pendingFeedback.clear()
      releasePicker()
      choiceDraft = choiceBaseline = replyOrder = null
      choiceUnsure = []
      alertState = {}
      oldestPast = firstPast
      page = result.offerReview && ['join', 'login'].includes(op) ? 'history' : 'home'
      showVotes([], null)
      main.replaceChildren()
      $('header').replaceChildren()
      channel?.postMessage('changed')
    }
    const missed = showView(await api('view'), op === 'refresh')
    const voted = op === 'fullVote' || !!b.proposalId,
      suggested = ['start', 'schedule'].includes(b.mode) && !!me.management?.earlyVote
    if (voted) $('.vote-sheet')?.remove()
    if (b.proposalId || suggested) ($('[data-ballot]') || main).focus({ preventScroll: true })
    if (op === 'setVoteRule')
      $('[data-vote-rule=' + b.kind + ']')?.focus({ preventScroll: true })
    if (op === 'alerts') {
      alertState.on = false
      noteAlerts(alertState, 'Alerts are off on all your devices.')
    }
    if (op in redrawFocus && $('.redraw-options')) $('.redraw-options').open = true
    if (['join', 'login', 'reviewHistory'].includes(op)) {
      window.scrollTo(0, 0)
      main.focus({ preventScroll: true })
    }
    if (op === 'participate') {
      const choice = $('[data-rsvp][aria-pressed=true]') || $('[data-rsvp]') || main
      choice.focus({ preventScroll: true })
    }
    if (op === 'feedback') $('footer .help')?.focus({ preventScroll: true })
    if (op in redrawFocus && redrawing())
      ($(redrawFocus[op]) || main).focus({ preventScroll: true })
    else if (op === 'withdraw' || op in redrawFocus) {
      window.scrollTo(0, 0)
      main.focus({ preventScroll: true })
    }
    // Let updated values speak for themselves. Only show news that needs attention.
    let confirmation = ''
    if (op === 'feedback') confirmation = 'Feedback sent.'
    if (op === 'withdraw')
      confirmation =
        (b.out ? 'Withdrawal recorded.' : 'You’re out of this year’s draw.') +
        (me.repairBlocked ? ' The draw is being updated.' : b.out ? ' The draw is updated.' : '')
    if (op === 'redrawReply' && me.phase === 'released')
      confirmation =
        'The draw is settled. ' +
        (drawChanged() ? 'Your new draw is ready.' : 'Your name is the same.')
    if (op === 'remoteReply' && b.reply === 'no')
      confirmation = 'You’re staying out of this year’s draw.'
    if (op === 'remoteReply' && me.active) confirmation = 'You’re in. Thank you for joining.'
    if (op === 'fullVote' && me.phase === 'released')
      confirmation = 'Everyone taking part has a different name.'
    if (suggested)
      confirmation =
        'Suggestion sent. ' +
        timed('Nothing starts', 'No names are drawn') +
        ' until ' +
        voters('early') +
        ' agree.'
    // Away from Admin the notice goes once you have voted, so say what happens next.
    if (voted && page !== 'manage' && openVotes().length)
      confirmation = against
        ? 'You voted against it. You can change your vote in “Admin”.'
        : 'Your vote is in. Nothing changes until ' +
          voters(op === 'fullVote' ? 'full' : 'early') +
          ' agree.'
    if (against && op === 'fullVote' && redrawing() && !openVotes().length)
      confirmation = 'The vote has ended. The current redraw carries on.'
    if (b.proposalId && !me.management?.earlyVote) {
      const started = {
        countdown: 'The countdown has started.',
        scheduled: timed('The countdown is scheduled.', 'The draw is scheduled.'),
        released: 'Names have been drawn.',
      }[me.season?.stage]
      if (b.mode === 'declineEarly')
        confirmation = 'The vote has ended. The normal draw timing stays the same.'
      else if (started) confirmation = 'The vote passed. ' + started
    }
    let delayedFeedback = false
    if (!me.id) pendingFeedback.clear()
    for (const [key, receipt] of pendingFeedback) {
      if (me.receipts?.includes(receipt)) {
        pendingFeedback.delete(key)
        if (receipt !== b.receipt) delayedFeedback = true
      }
    }
    if (delayedFeedback) confirmation = (confirmation + ' Your feedback was received.').trim()
    if (result.schedulingDelayed) {
      message(
        'The background check was delayed. Open the site at the ' +
          timed('end of the hour', 'scheduled time') +
          ' to check the draw.',
        true,
      )
    } else if (confirmation && !missed) message(confirmation)
  } catch (error) {
    // An open profile keeps its edits. The roster version guards against a repeat save.
    const e =
      op === 'person' && error instanceof ConnectionError
        ? Error('Couldn’t confirm these changes. Check your connection and try again.')
        : error
    if (e instanceof ConnectionError) {
      // The redraw drops an open picker. Remember whose it was, never the names.
      if ($('.picker[data-changed]')) lostPicker = choiceKey()
      me = {
        role: 'public',
        disconnected: true,
        uncertain: me.uncertain || !['refresh', 'reveal'].includes(op),
      }
      page = 'home'
      render()
      main.focus()
    } else {
      // An open sheet covers the page notice.
      const notice = $('dialog[open] .problem')
      if (notice) notice.textContent = e.message
      else message(e.message, true)
      // The draw may have moved on since this page loaded. Check once this settles.
      if (
        ['participate', 'reveal', 'withdraw', 'setWindow', 'setVoteRule'].includes(op) ||
        op in redrawFocus
      )
        setTimeout(refreshAttendance)
    }
  } finally {
    busy = false
    holdFields(false)
  }
}
// These save as they change, so none may change while another action is under way.
function holdFields(held) {
  for (const field of document.querySelectorAll('.past-fields select')) field.disabled = held
  for (const part of document.querySelectorAll('.profile-body, .vote-rules')) part.inert = held
}
document.addEventListener('click', async (e) => {
  const d = e.target.closest('button')?.dataset
  if (!d || busy) return
  if (d.choices) return settleChoices(e.target.closest('button'))
  if ('help' in d) return showHelp()
  if (d.move) return moveWish(e.target.closest('button'))
  if (d.pick) return pickNames(e.target.closest('button'))
  if ('remove' in d) return removeName(e.target.closest('button'))
  if ('older' in d) return addEarlierYear(e.target.closest('button'))
  if ('original' in d) return restoreOriginal(e.target.closest('button'))
  if (d.redraw || d.remote) {
    if (e.target.closest('[aria-pressed=true]')) return
    return perform(d.redraw ? 'redrawReply' : 'remoteReply', { reply: d.redraw || d.remote })
  }
  if (d.ballot) return openVote(d.ballot)
  if (d.vote) return perform('fullVote', { approve: d.vote === 'yes' })
  if (d.early) {
    if (e.target.closest('[aria-pressed=true]')) return
    return perform('setWindow', {
      mode: d.early === 'yes' ? 'approveEarly' : 'declineEarly',
      proposalId: me.management.earlyVote.id,
    })
  }
  if (d.rsvp) {
    // Tapping the current answer only matters when someone else entered it.
    const current = e.target.closest('[aria-pressed=true]')
    if (current && !me.family?.find((p) => p.id === me.id)?.submittedBy) return
    const from = me.active ? 'in' : me.response === 'out' ? 'out' : 'pending',
      to = { yes: 'in', no: 'out', pending: 'pending' }[d.rsvp]
    if (!confirmClear(from, to)) return
    return perform('participate', { active: to === 'pending' ? null : to === 'in' })
  }
  if ('testAlert' in d) return sendTestAlert()
  if ('notify' in d) return enableAlerts()
  if ('stopAlerts' in d && confirm('Disconnect browser notifications on all your devices?'))
    return perform('alerts', { disable: true })
  if ('start' in d) return perform('setWindow', { mode: 'start' })
  if (d.member) return openProfile(d.member)
  if ('add' in d) return openProfile()
  if ('past' in d) return openPast(e.target.closest('dialog'))
  if ('back' in d) return leavePast(e.target.closest('dialog'))
  if (d.picks) return settlePast(e.target.closest('button'))
  if (d.withdraw)
    return profileAction(
      'withdraw',
      () =>
        members().some((p) => p.id === d.withdraw && p.response === 'in') && { out: d.withdraw },
    )
  if (d.promote || d.demote)
    return profileAction('setAdmin', () => ({
      enabled: !!d.promote,
      person: d.promote || d.demote,
    }))
  if ('share' in d) return showAnnouncement(e.target.closest('button'))
  if (d.page || d.section) {
    if ((pendingSave || choiceSave) && !(await finishEdits())) return
    if (busy || !e.target.isConnected) return
    message('')
    if (d.section) return showSection(d.section)
    // A finished alert result has been seen. One still under way shows on return.
    if (page === 'manage' && !alertState.busy) alertState.note = ''
    page = d.page
    section = 'overview'
    replyOrder = null
    render()
    window.scrollTo(0, 0)
    main.focus({ preventScroll: true })
  }
  if (d.act) perform(d.act)
  if (d.access)
    profileAction('manageAccess', () => {
      const entry = me.directory.find((item) => item.id === d.person)
      const message =
        d.access === 'reset'
          ? 'Sign out this person and let the next visitor with this email set a new password? Verify their identity privately first.'
          : 'Remove this email and sign out this person? Their roster entry and history will stay.'
      return (
        entry &&
        confirm(message) && { person: entry.id, loginId: entry.loginId, action: d.access }
      )
    })
})
document.addEventListener('keydown', (e) => {
  if (!e.target.matches?.('[role=tab]')) return
  const tabs = Array.from(e.target.parentElement.children)
  const at = tabs.indexOf(e.target),
    last = tabs.length - 1
  const next = {
    ArrowRight: at === last ? 0 : at + 1,
    ArrowLeft: at === 0 ? last : at - 1,
    Home: 0,
    End: last,
  }[e.key]
  if (next === undefined) return
  e.preventDefault()
  tabs[next].click()
})
document.addEventListener('submit', (e) => {
  e.preventDefault()
  const op = e.target.dataset.op,
    b = Object.fromEntries(new FormData(e.target))
  // Preferences save as they change.
  if (op === 'choose') return
  if (op === 'person') return closeProfile(e.target.closest('dialog'), { add: true })
  perform(op, b)
})
