# Group settings

Copy [the settings file](../examples/settings.json) as described in [setup](operations.md). Keep your copy out of Git. Set the rules before registration opens, then restart the app and reload open tabs.

## Example for a group of friends

Save the following as `settings.local.json` for a new installation. The group replies by November 15 at 6 p.m. in Halifax. The final hour fits inside the permitted window. Unspecified options use [the defaults](../lib/config.mjs).

```json
{
  "brand": "Winter Exchange",
  "signedBrand": "Thursday Club",
  "eventTitle": "Thursday Club Secret Santa",
  "shareTitle": "Thursday Club",
  "giftLabel": "Joke gift draw",
  "groupTab": "Group",
  "shareChannel": "group",
  "timeZone": "America/Halifax",
  "zoneLabel": "Halifax",
  "firstYear": 2027,
  "opening": "09-01",
  "deadline": "11-15",
  "dueTime": "18:00",
  "dayStart": "08:00",
  "dayEnd": "20:00",
  "countdown": true,
  "partners": false
}
```

Some labels are public. Keep credentials and roster entries out of this file.

## Reference

| Setting | Meaning |
| --- | --- |
| brand, signedBrand | Public header and signed-in group name. The signed-in label is served with the member profile. |
| eventTitle, shareTitle, giftLabel | Registration heading, group message heading and type of gift exchange. These are public strings. |
| groupTab, shareChannel | Choose `Family` or `Group`, and `facebook` or `group`. The app can draft text. It never posts it. |
| operatorName | Optional public credit for the operator. Leave blank to omit it. |
| publicUrl | Empty for local use. When sharing, use the exact HTTPS origin, without a path, query or trailing slash. |
| firstYear | First season drawn by this installation. Pick it once before importing history. Don’t increment it each year. |
| timeZone, zoneLabel | IANA timezone and short human label, e.g. `Europe/Paris` and `Paris`. The server owns the clock. |
| opening | Recurring `MM-DD`, from December 26 of the preceding year to the due date. With the Thanksgiving schedule, choose October 9 or earlier for a same-year opening. The season itself rolls over on December 26. |
| deadline, holidayName | `thanksgiving` means the Tuesday after the second Monday of October. The display name is `Canadian Thanksgiving` or `Thanksgiving`. A fixed date such as `11-15` is also supported. No February 29 or December 25–31 deadlines. |
| dueTime, dayStart, dayEnd | Use 24-hour `HH:mm` in a single day. A date extension uses the same `dueTime` and time zone. Ambiguous manual times are rejected. Allow the full countdown to fit. If the due time is outside the window, the system waits for the next permitted start. |
| countdown | `true` for the final hour, `false` to draw as soon as timing and replies allow. |
| partners, generations | Independent switches for partner links and the two optional generation labels, Older and Second. |
| households | `false` hides this field. `record` tracks household names. `avoid` prevents matches within a named household except for a requested partner. Blank household names do not group unrelated people. |
| special | `null` for a normal year, or a year and a rule type as described below. |
| push | Leave this `false` for Node and Docker. Setting it to `true` stops the local server from starting. |

## Optional one-year rules

Use one rule for one year. For example, the following settings pair partners in the older generation for 2030. Copy the keys into your existing settings, replacing any matching keys.

```json
{
  "partners": true,
  "generations": true,
  "households": false,
  "special": {"year": 2030, "type": "older-partners"}
}
```

- `older-partners` pairs participating partners in the Older generation. Enable partners and generations.
- `partners` pairs participating partners in both directions. Enable partners.
- `same-generation` matches only within the same generation. Enable generations and label every participant.
- `same-household` matches only within each household. Use `households: "record"` and label every participant.

Partner exchanges require household tracking to be off or set to `record`. If only one partner takes part, the usual rules apply. Neither partner exchange overrides the two-year repeat rule.

For the two within-group themes, every participant needs a label and at least one other participant in their group. Even then, past picks can block a draw. [How withdrawals affect pairings](matching.md#who-is-asked-to-change)

## Admin voting

In **Admin → Voting**, the super admin sets separate thresholds for early starts and full redraws. Both default to **All admins**. For a majority, more than half of all current admins must approve. The super admin has one vote like any other admin. Three admins need two approvals. Four need three. The requester supplies the first approval. Silence never counts towards approval. The settings lock during an active vote, scheduled draw, countdown or redraw. Changing who is an admin clears pending votes. [See the approval screen](images/vote-dialog-mobile.png).

[See an alternate calendar](images/narrow-before.png) · [Try a roster](roster.md) · [Run the server](operations.md)
