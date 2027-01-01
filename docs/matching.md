# How the draw works

[Season timeline](season.md) · [Configure the rules](settings.md)

The app matches everyone who replied **I’m in** as a group. Giving each person their first choice in turn could leave the last person with nobody they can draw.

## What counts as a valid draw?

Every participant gives once and receives once. Nobody draws themselves or someone they’re recorded as having given to in either of the previous two calendar years. Missing history can’t prevent a repeat.

When partner tracking is on, partners normally can’t draw each other. Requesting your partner makes them eligible for you, subject to the other rules. To draw you, your partner would need to request you separately. A one-year partner exchange can require both directions, but it can’t override the two-year rule. [Optional household rules and one-year themes](settings.md#optional-one-year-rules) can narrow the field further.

The app verifies the complete draw before revealing any name. If the rules leave no valid draw, admins see what to review.

## Group size

For a recurring exchange, **aim for eight or more people who expect to play**. This is a planning suggestion. Invite everyone who wants to take part. Nobody needs to take a turn sitting out.

- **Roster** means everyone you invite. If you expect three people to be unavailable, invite at least eleven to aim for eight participants.
- **Participants** are the people marked **I’m in**. Odd numbers are fine. The smallest possible draw is two eligible people exchanging gifts.
- **Variety** depends on who returns and who drew whom before. Four regulars with no partner restrictions can end up with only one eligible choice each after two years. With eight, the usual rules leave each giver at least four eligible names before matching the whole group.

### When the numbers guarantee a possible draw

For the first draw of a season, these counts are sufficient if nobody is recorded more than once as a giver or as a recipient in either of the past two years. Smaller groups may work too. Missing entries are fine.

| Rules | Sufficient participants this year |
| --- | ---: |
| No self-draws or repeats from the past two years | 6 |
| The same rules plus at most one mutual partner per person | 8 |

A possible draw doesn’t guarantee a surprise or a preferred name. These counts don’t cover redraws, household exclusions or additional restrictions. For a within-generation exchange, count each generation separately. For required partner pairs, check that each pair can draw each other, then count the remaining group separately.

**Why the whole group matters.** Imagine two couples and three friends. Over the last two years, each person in the couples gave once to each member of the other couple. If nobody requests their own partner, all four now have only the same three friends to draw. Everyone has options, but a complete draw is impossible.

Once all replies are in, [admins see what to check](season.md#when-the-draw-cant-work) if no complete draw exists. A valid draw with only one possible outcome does not trigger a warning.

### Why the counts work

[Hall’s matching theorem](https://math.mit.edu/~goemans/18433S15/matching-notes.pdf#page=6) gives the test. Every set of givers needs at least as many distinct eligible recipients as there are givers in that set.

Each giver can lose up to four options — themselves, one partner and two previous recipients. Each recipient can likewise lose up to four givers. Without partner restrictions the limit is three. At eight participants, or six without partners, everyone on both sides has at least half the group available. A set of givers up to half the group has enough options even if all their lists are identical. A larger set can reach every recipient because no recipient is excluded by more than half the group.

Private requests to avoid names affect which valid draw wins. They don’t change these counts.

## How the app chooses among valid draws

Each step breaks ties left by the step above it.

1. In a selective redraw, keep as many existing picks as possible within the permitted changes.
2. Minimize the number of pairings someone asked to avoid.
3. Give as many people as possible one of their eligible preferred names.
4. For ranked lists, minimize the total number of places below first choice. Unavailable names drop out before ranking. An unranked list treats all its names equally.
5. Avoid repeats from three years ago, then four, then five. Earlier history stays in the record without influencing this score.

The solver uses randomness to break ties. It doesn’t give every possible draw the same probability.

## When one person leaves

Suppose five people drew names. B withdraws after the draw. Giving C to A looks like the easiest fix, but A gave to C last year.

| Giver | Original recipient | After D volunteers |
| --- | --- | --- |
| A | B | **E** |
| B | C | Withdrew |
| C | D | D |
| D | E | **C** |
| E | A | A |

A must get a new name. If nobody else changes, C is the only recipient left for A. That repeat would be invalid. D volunteering makes a valid exchange possible with just two changes. Neither C nor E has to start over.

Only this example shows the entire draw. Admins don’t get a table of current matches.

## Who is asked to change?

1. **Unavoidable changes.** If your recipient withdraws, you need a different name. The app also checks whether anyone else must change to make a valid draw possible. For a one-year partner exchange, it tries to keep the most couples together first.
2. **Volunteers.** If you’re asked, **Yes** lets the app change your pick if needed. **No** or silence withholds permission for this selective redraw. You can change your reply while the decision is pending. A second withdrawal starts a new round.
3. **Timing.** The app can finish immediately if waiting can’t improve the number of changes or how well it honours requests. After 48 hours it uses the best permitted valid result available. The last check may come sooner just before the season ends.
4. **If there’s still no solution**, people can keep replying while the season lasts. Only the super admin can see who still hasn’t responded after 48 hours, and only while the problem remains unresolved.

Admins can also invite someone who opted out to participate remotely when that could complete the draw. A **full redraw** is a separate decision. It requires a different valid name for everyone remaining and the [configured admin vote](settings.md#admin-voting). It can change your pick even if you said **No** to volunteering.

If a withdrawal affects you, check **My draw** again once the app says the redraw is complete.

## Why “Names to avoid” is a request

Even one binding exclusion per giver could leave someone without a gift if everyone excluded the same person. A cap per recipient wouldn’t fix that either. History might leave just one eligible giver, and a single exclusion could remove that last option.

A request to avoid someone affects which valid draw wins. It doesn’t rule out a pairing. The app doesn’t show who was avoided or how often. If a pairing would be unsafe, use a process that guarantees it can’t happen.

## For developers

[The solver and validator](../lib/draw.mjs) use participant IDs. [Redraw planning](../lib/redraw-plan.mjs) identifies mandatory changes and potential volunteers. [Redraw state](../lib/redraw.mjs) handles replies and deadlines. These are internal modules. Keep assignments on the trusted server.
