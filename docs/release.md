# Release checks

## Before deploying an update

1. Use a clean Git clone at a reviewed revision. Follow [the developer setup](../CONTRIBUTING.md#choose-a-check), including Python, Playwright, Chromium and WebKit. Run `npm run ci`, inspect the captures and run `npm audit --omit=dev`.
2. Check a fresh install, restart, backup, isolated restore, countdown and late withdrawal. Use invented records only. Test new and old browser sessions against the update.
3. Keep one active scheduler, the previous release and a fresh backup. Stop if a vote or draw is active or the data formats aren’t compatible. Follow [the upgrade and rollback checklist](operations.md#upgrade-or-roll-back).

These are local checks. They do not start a hosted job or deploy the app. The tracked-file scan can miss private information.

## Where to make a change

| Need | Start here | Check |
| --- | --- | --- |
| Branding and registration dates | examples/settings.json, lib/config.mjs | settings, calendar-config and portable tests |
| One-year custom rule | lib/draw.mjs, lib/redraw-plan.mjs | draw, redraw, quality, stress |
| Administrator decisions | lib/voting.mjs, lib/attendance.mjs, lib/redraw.mjs, client/voting.js | governance, votes and redraw |
| History edits | lib/history.mjs, client/history.js, client/profile-history.js | history, hosted |
| Login and roles | lib/access.mjs, lib/directory.mjs, server.mjs | access, instance, allowlist |
| Rendering | client/order.json and its named source units | npm run review and manual inspection |

## Version 0.1.0

[Release notes](https://github.com/Cob-AI/secret-santa-year-after-year/releases/tag/v0.1.0) list the checks for the first release and their limits. The matching tests include 10,000 synthetic seasons and 10,000 single withdrawals.

## Packaging a release

- Review tracked files, Git history, screenshots and examples for private information. Keep group settings, contact details, credentials, backups and live installation addresses out of source.
- Check the [Sustainable Use License 1.0](../LICENSE), [illustration provenance](artwork.md) and any new third-party material. The source release includes a lockfile. It does not bundle dependencies, a Node runtime or a container image. Before redistributing a bundle, check licenses and notices for the exact components.
- Confirm that each contribution can be distributed under the project license. Check permission for commercial use separately before including outside contributions in a paid service.
- Check the version, links and release notes. Verify a fresh checkout and the downloadable archive. Report software vulnerabilities through the [private reporting channel](../SECURITY.md#report-a-concern).

The package manifest uses `private: true` to prevent accidental publication to npm. The application is distributed as source on GitHub.
