# Security and privacy

This app assumes a small group whose members trust one another. Set it up on a trusted computer before sharing it. Whoever completes the first setup becomes super admin. Members can see that person’s email as the contact address.

## Email addresses are usernames

The app checks the roster but **doesn’t verify inbox ownership**. Anyone who can reach the site and knows an unclaimed address could set its password first. A password reset reopens that claim. Verify identity privately before resetting an account.

Restrict access to the group. A shared group password alone can’t prove which member is signing in. If you require verified email ownership, the built-in login won’t meet that requirement.

## Who can see what?

| Role | Access |
| --- | --- |
| Visitor | Welcome page, calendar, rules and public labels. No roster or personal picks. |
| Member | Roster, replies, who submitted them, admin roles and contact email. Each member sees their own preferences, history and current draw. |
| Admin | Also sees completed years for current members, unclaimed addresses and redraw progress. Can correct earlier picks and enter replies on someone else’s behalf. |
| Super admin | Also manages accounts, roster imports and admin roles. Can see login addresses, feedback and past picks for retired profiles. If a redraw remains unresolved after 48 hours, can see who hasn’t answered the volunteer request. |
| Server operator | Can read and change stored records, including assignments and preferences. This is separate from the app’s roles. |

Admins have no screen listing all current matches. A small group or a known partner rule can still make a pairing easy to infer. [Names to avoid](docs/matching.md#why-names-to-avoid-is-a-request) can’t guarantee that two people stay apart.

## Protect the installation

- Keep the app port local. Follow the [HTTPS and access requirements](docs/operations.md#share-with-the-group) before inviting anyone.
- Protect the database and settings. Backups are plaintext JSON. [Encrypt copies before moving them off the host](docs/operations.md#back-up-and-restore).
- Keep real spreadsheets, screenshots, credentials and backups out of Git, issue reports and assistant prompts. Some settings appear on public pages.

## Report a concern

If your group’s records may have been exposed, contact the host privately. For a vulnerability in the software, [report it privately on GitHub](https://github.com/Cob-AI/secret-santa-year-after-year/security/advisories/new). Include the version, affected role and steps using invented names. Never post private details in public issues or send real draws, cookies, tokens or backups.
