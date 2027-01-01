# Annual gift exchange

Keep each installation private. Use only invented records and reserved example addresses in code, tests and screenshots. Never post credentials, exports or roster data. A source checkout grants no access to a running installation. Do not send invitations or deploy a service as part of development.

## Working agreement

Start with the behavior in the relevant GitHub issue. Make a failing example through a public interface, fix one behavior at a time and verify it with the closest tests. Use the repository’s own tests and local verification commands. Use the documented configuration before changing code. Keep a single application for all installations. Test upgrades against a disposable copy. Only maintainers can authorize a new release.

## File map

- Group configuration and clock logic belong in lib/config.mjs and lib/calendar.mjs.
- Matching policy belongs in lib/draw.mjs and lib/redraw-plan.mjs. Test changes with small, independently worked examples and generated seasons.
- Permissions belong in lib/access.mjs. Check both the response and the next request in another session.
- Change client source, never generated assets. Check the corresponding browser flows on desktop and at 320 and 390 pixels. Verify the appearance of warnings, dialogs and long names.
- No AI service is needed to operate the exchange.
