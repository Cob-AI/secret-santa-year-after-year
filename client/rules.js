// Describes this group's own settings. An option that is switched off is never mentioned.
function rules() {
  const title = esc(site.eventTitle),
    zone = esc(zoneTime),
    day = esc(deadlineDay),
    due = clock(site.dueTime) + ' ' + zone + ' on ' + day,
    from = clock(site.dayStart),
    latest = clock(lastStart),
    apart = site.households === 'avoid',
    goes = timed('the 1-hour countdown starts', 'names are drawn')
  // A due time outside the allowed hours can't start anything by itself. A sentence that
  // ends in a clock time already has its full stop, here and below.
  const wait =
    site.dueTime >= site.dayStart && site.dueTime <= lastStart
      ? `If everyone has replied, ${goes} at ${due}. If not, ${timed('it', 'the draw')} waits.`
      : `Replies are due at ${due}. Once everyone has replied, ${goes} between ${from} and ${latest}`
  const details = series([
    site.partners && 'partners',
    site.generations && 'generations',
    site.households && 'households',
  ])
  const columns = [
    site.partners && 'full names for “Partner”',
    site.generations && '“Older” or “Second” for “Generation”',
    'first names for “Preferred name”',
  ]
    .filter(Boolean)
    .join(', ')
  const policy = me.id
    ? `${timed('An early countdown', 'An early draw')} needs ${voters('early')} to agree. A full redraw needs ${voters('full')}. The super admin can change this in “Voting”.`
    : `The super admin chooses whether ${timed('an early countdown', 'an early draw')} or a full redraw needs all admins to agree, or more than half of them.`
  const overview = `<div class="quick-guide">
      <p class="season-label">${esc(site.shareTitle)}</p>
      <h2>${title} 101</h2>
      <p>Give one joke gift and get one. Any special rule appears in “Register”, then “My draw”.</p>
      <ol class="card">
        <li><strong>Reply in “Register”</strong><p>Choose “I’m in” or “I’m out”. If you’re in, add any preferences.</p></li>
        <li><strong>${timed('Watch the countdown', 'Wait for the draw')}</strong><p>${wait} You can change your answer until ${timed('the hour ends', 'names are drawn')}.</p></li>
        <li><strong>See your draw</strong><p>${timed('When the hour ends', 'After the draw')}, come back to the app. “Register” becomes “My draw”. Tap “See my draw” to see yours privately.</p></li>
      </ol>
    </div>`
  const draw = `<div class="card draw-details">
    <article>
      <h2>When does the draw take place?</h2>
      <ul>
        <li><strong>${title} registration opens:</strong> ${dayLabel(site.opening)}</li>
        <li><strong>Replies are due:</strong> ${capital(day)} at ${clock(site.dueTime)}</li>
        ${timed(
          `<li>The 1-hour countdown to draw names won’t start until the registration due date has passed and everyone has replied. It can start from ${from} to ${latest}, so names are drawn by ${clock(site.dayEnd)} at the latest.</li>
        <li>At the end of the countdown, names are drawn and registration closes.</li>`,
          `<li>Names won’t be drawn until the registration due date has passed and everyone has replied. That can happen from ${from} to ${latest}</li>
        <li>Registration closes as soon as names are drawn.</li>`,
        )}
      </ul>
      <p>All times are ${zone}.</p>
      <p><strong>Note:</strong> Admins have the ability to submit replies on behalf of others, ${timed('trigger early countdowns', 'draw names early')} when ${voters('early')} agree, and ${timed('pause countdowns', 'cancel a scheduled draw')}.</p>
    </article>
    <article>
      <h2>What if someone changes their mind?</h2>
      <p>${timed(
        `You can change your answer until the hour ends. The countdown keeps going. If you tap “Clear my reply”, names can’t be drawn until you answer again. If the hour ends first, they’re drawn right after the last reply, between ${from} and ${clock(site.dayEnd)}`,
        'You can change your answer until names are drawn. If you tap “Clear my reply”, that can’t happen until you answer again.',
      )}</p>
    </article>
    <article>
      <h2>Who can I get?</h2>
      <ul>
        <li>You never draw yourself or anyone you gave to in the last two years.</li>
        ${site.partners ? '<li>You only draw your partner if you add them to “Preferred names”. To draw you, your partner would need to request you separately. A special rule can change this.</li>' : ''}
        ${apart ? `<li>You never draw ${site.partners ? 'anyone else' : 'anyone'} in your household, even from “Preferred names”.</li>` : ''}
        <li>${apart ? 'Parents and children who live apart are possible.' : 'Parents, children and people you live with are all possible.'} Two people can draw each other.</li>
        <li>If the rules can’t match everyone, no names go out until an admin fixes it.</li>
      </ul>
    </article>
    <article>
      <h2>Your preferences</h2>
      <p>If you’re in, open “Register” and go to “Preferences”. Changes save automatically.</p>
      <ul>
        <li>“Names to avoid” is a strong request. We’ll try hard not to give you those people.</li>
        <li>“Preferred names” are requests too. They count equally unless you put them in order.</li>
      </ul>
      <p>Both are private, and neither is guaranteed. The draw looks for:</p>
      <ol>
        <li>As few names to avoid as possible.</li>
        <li>As many preferred names as possible.</li>
        <li>Higher choices, for lists put in order.</li>
        <li>Fewer repeats from three to five years ago.</li>
      </ol>
      <p>Ties are random.</p>
    </article>
    <article>
      <h2>What carries over each year?</h2>
      <ul>
        <li>Your reply and “Preferred names” reset each year.</li>
        <li>“Names to avoid” stay until you remove them.</li>
        <li>Past picks stay.</li>
      </ul>
    </article>
    <article>
      <h2>Swapped your draw?</h2>
      <ul>
        <li><strong>This year:</strong> tap “See my draw”, then “Swapped your draw?”</li>
        <li><strong>Earlier years:</strong> edit “History”.</li>
      </ul>
      <p>This year’s correction is private. Admins can also see and correct earlier years. Corrections only affect future draws.</p>
    </article>
    <article>
      <h2>Keeping the secret</h2>
      <p>Signed-in ${kin('family', 'members')} can see who’s registered to participate. In the app, only you see your preferences and this year’s draw. Admins can see past picks from earlier years. The people running the app${me.operatorName ? ' (currently just ' + esc(me.operatorName) + ')' : ''} can access its stored records.</p>
    </article>
    <article>
      <h2>Late withdrawals</h2>
      <p>To drop out after names are drawn, open “My draw” and tap “Withdraw”, or ask an admin. Nobody has to approve it. Then:</p>
      <ol>
        <li>If your draw has to change, “My draw” tells you privately. There’s nothing to answer.</li>
        <li>If your help could make a better match, you’re asked “Open to drawing a different name?” Each person answers for themselves.</li>
        <li>Names are drawn once the best match is found, at any hour. After 48 hours, the best valid draw is used. If there isn’t one, replies stay open.</li>
        <li>If your name changed, “My draw” tells you. Otherwise, you keep the same name.</li>
      </ol>
      <ul>
        <li>“Yes” allows a change. It doesn’t mean you’ll get one.</li>
        <li>“No”, or no reply, keeps your pick unless ${voters('full')} agree to redraw for everyone.</li>
        <li>You can change your answer until the draw is settled.</li>
        <li>Admins only see totals. After 48 hours, the super admin can also see who hasn’t replied.</li>
        <li>Names are hidden until the draw is settled.</li>
      </ul>
    </article>
    </div>`
  const admin = `<div class="card admin-guide">
      <article><h2>Recording replies</h2>
        <p>The ${kin('family', 'group')} list shows missing replies first. Open a name and choose their answer beside “Registered”. It saves automatically. Everyone sees “Submitted by” and your name until that person replies.</p>
        <p>${timed('No countdown can start with replies missing. Scheduled ones wait.', 'No names can be drawn with replies missing. A scheduled draw waits.')}</p></article>
      <article><h2>Managing the clock</h2>
        <p>The timing controls appear in “Admin” on ${dayLabel(site.opening)}, even if nobody has signed in yet.</p>
        <p>Extend registration to a later date, with the same ${clock(site.dueTime)} deadline, or until everyone replies. Late replies still count.</p>
        <p>${timed('Start a full hour now or schedule one', 'Draw names now or schedule the draw')} in ${zone}. Anything before replies are due goes to a vote first.</p>
        <p>Cancelling needs a reason only admins see. ${timed('The countdown stays paused until an admin sets another.', 'No names are drawn until an admin sets another time.')}</p></article>
      <article><h2>Admin votes</h2>
        <p>${policy}</p>
        <p>A red dot on “Admin” means your vote is needed or the draw needs attention. You can change your vote until it’s decided. A vote that can no longer pass ends, and nothing changes.</p></article>
      <article><h2>Handling a late withdrawal</h2>
        <ol>
          <li>People can withdraw in “My draw”. Or open their name in “Admin” and tap “Record withdrawal”.</li>
          <li>Check “Redraw status” in “Admin”. Waiting is usually best. The draw finishes by itself once the best match is found.</li>
          <li>After 48 hours, the best valid draw is used. If there isn’t one, replies stay open and the super admin sees who hasn’t replied.</li>
          <li>When the draw is updated, tap “Get ${shareName}” and share it.</li>
        </ol>
        <h3>Other options during a redraw</h3>
        <ul>
          <li>“Redraw for everyone” goes to an admin vote. If it passes, everyone gets a different name.</li>
          <li>“Remote signup” asks the person who withdrew first, then others not taking part.</li>
        </ul></article>
      <article><h2>Updating someone’s details</h2>
        <p>Open a name in the ${kin('family', 'group')} list. You can edit names until registration closes, and an email address until that person first signs in. Close the profile to save.</p>
        <p>“Past picks” are there all year. You can see and correct any completed year, never this year’s draw. Those changes save automatically.</p>
        <h3>Super admin only</h3>
        <ul>
          <li>Change the email address someone signs in with. Their password stays the same.</li>
          <li>Reset a password or remove someone’s access.</li>
          ${details ? `<li>Edit ${details}.</li>` : ''}
          <li>Add, retire or reinstate people.</li>
          <li>Add or remove admins.</li>
          <li>Import people and past picks from a spreadsheet.</li>
          ${site.push ? '<li>Get phone alerts. On each phone, open “My notifications” in “Admin”, enable alerts and send a test.</li>' : ''}
        </ul>
        <p>In the spreadsheet, use ${columns}, and the year before “name” for past picks.</p></article>
      <article><h2>If the draw is blocked</h2>
        <p>No names go out. “Admin” shows what to check. Fix it, then ${timed('start a new countdown', 'start the draw again')}.</p>
        <p>“Admin” also warns you early if everyone has replied but no draw can work yet.</p></article>
    </div>`
  return (
    '<section class="guide"><h1>Rules</h1>' +
    tabbed('Rules', [
      ['overview', 'Overview', overview],
      ['draw', 'Draw rules', draw],
      ['admin', 'Admin rules', admin],
    ]) +
    '</section>'
  )
}
// A clean form is in use only while it has focus and still shows the saved names.
function editing(next) {
  const form = $('form[data-op=choose]')
  return (
    $('.picker') ||
    (form && choiceDraft) ||
    (form?.contains(document.activeElement) &&
      next.mine &&
      choiceTerms(next.mine) === choiceTerms(me.mine))
  )
}
