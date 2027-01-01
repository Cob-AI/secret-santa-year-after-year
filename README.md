# Secret Santa, year after year

**A self-hosted gift exchange for families and friends who want the organizer to be surprised, too.**

Want to give a “Best Sense of Direction” trophy to the cousin who got lost on a guided tour? You can privately ask to draw their name. The app tries to honour your request, but the match isn’t guaranteed.

[Download v0.1.0](https://github.com/Cob-AI/secret-santa-year-after-year/releases/tag/v0.1.0) · [Set up your group](docs/operations.md) · [How a season works](docs/season.md) · [How names are drawn](docs/matching.md) · [Compare alternatives](docs/comparison.md)

<p align="center">
  <a href="docs/images/history.png"><img src="docs/images/history.png" width="32%" alt="Last year’s recipient is filled in, with older years left blank"></a>
  <a href="docs/images/ranking.png"><img src="docs/images/ranking.png" width="32%" alt="Two preferred names ranked in order and one name to avoid"></a>
  <a href="docs/images/volunteer.png"><img src="docs/images/volunteer.png" width="32%" alt="An invitation to help after someone withdraws, with Yes and No buttons"></a>
</p>

*Fictional exchanges. Tap a screen for a closer look or [see the organizer’s view](docs/images/admin.png).*

## How many people do you need?

Invite everyone who wants to play. For variety, aim for **at least 8 people taking part**. If two or three people usually can’t make it, a roster of **10–11 people** is a good starting point. Larger groups are welcome.

Everyone on the roster needs a reply; though if it's easier, admins can reply on behalf of others. Only people marked **I’m in** enter the draw. Smaller groups can play too. Two is the minimum if both can draw each other, though that leaves no surprise.

Once everyone has replied, admins get a private warning if no complete draw is possible. [How group size and past picks affect the draw](docs/matching.md#group-size)

## How it works

- **Reply each year.** Signing in doesn’t change your reply. Choose **I’m in** or **I’m out**.
- **Share preferences privately.** If you have gift ideas for several people, you can list their names and rank them if you like. Preferred names reset each year. Names to avoid stay until you remove them.
- **Keep the surprise.** The draw waits for every reply. Before showing anyone a name, the app checks that each participant gives and receives once. Admins can play without seeing the full draw.
- **Carry history forward.** Import past draws and record swaps. The app blocks known repeats from the last two years and tries to avoid repeats from years three through five.
- **Protect gifts in progress.** If someone leaves, the app checks whose name must change and asks privately for volunteers where there’s a choice. A full redraw needs admin approval. [See why one withdrawal might change two picks](docs/matching.md#when-one-person-leaves).

## Is this right for your group?

This works best for one small, trusted group with someone who can keep a server running. The local app uses Node.js and SQLite. It needs no AI account, API keys or paid subscription. Sharing it online requires private HTTPS access and may involve hosting costs.

**Before you invite anyone**

- **Sign-in uses a list of emails.** Anyone who knows an unclaimed address can set its password first. The app doesn’t verify inbox ownership.
- **Your current draw and preferences are private in the app.** Admins can see current members’ picks from earlier years. The server operator can read stored records.
- **Names to avoid are requests.** You could still draw someone on that list. If a pairing must never happen, don’t rely on this feature.

For a one-off draw, wish lists or email invitations, [consider these alternatives](docs/comparison.md).

## Get started

[Set up your exchange](docs/operations.md) on the computer that will host it. Then create the super admin account, add the group and share your private link.

| I want to… | Guide |
| --- | --- |
| Add people or import past picks | [Roster and history](docs/roster.md) |
| Set the title, schedule, partner rules or a one-year theme | [Group settings](docs/settings.md) |
| Handle late replies, admin votes or a withdrawal | [Season guide](docs/season.md) |
| Control access, back up data or restore an installation | [Security](SECURITY.md) · [Backups](docs/operations.md#back-up-and-restore) |
| Change a rule or run tests | [Contributing](CONTRIBUTING.md) · [Code map](docs/release.md#where-to-make-a-change) · [Agent guide](AGENTS.md) |

## Can I use it at work?

Yes. Families, friends and companies can run and customize the app for their own exchanges for free. Selling copies or charging other groups for hosted access requires separate permission.

This project is [source-available under the Sustainable Use License 1.0](LICENSE). You can share copies for free for noncommercial purposes. Include the license, keep the notices and clearly mark any changes.

## Prefer a hosted version?

We’re considering an optional service that would handle setup, hosting, updates and backups, and email participants when their draw is ready.

If your group would consider paying for that convenience, [add a 👍 to the hosting discussion](https://github.com/Cob-AI/secret-santa-year-after-year/issues/1). There’s no commitment or mailing list. Reactions are public.

[Why we built it](docs/why.md) · [Illustration and provenance](docs/artwork.md) · [License](LICENSE)
