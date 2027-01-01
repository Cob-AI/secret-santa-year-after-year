# Add people and past picks

The super admin is already on the roster. In **Admin**, choose **Add participant** for one person or **Import from a spreadsheet** for several. Use a unique email for each login. Adding someone doesn’t register them for the draw.

A successful import means the app could read the records. Whether everyone can draw a name depends on [who takes part and which rules apply](matching.md#what-counts-as-a-valid-draw).

## Import a spreadsheet

1. Set [the first year the app will run your draw](settings.md) before importing history. You can import years from 1900 up to the year before that.
2. Paste cells into **Spreadsheet rows** or upload a CSV or tab-separated file. Export Excel workbooks first. Use one row per giver.
3. Choose **Preview list**. Check the people, new picks and skipped entries. Resolve conflicts privately. The preview doesn’t change the roster.
4. Choose **Save changes**. If someone updated the roster in the meantime, preview the list again.

### Example

This group starts using the app in 2027. Each year column names the **recipient**. Robin gave to Holly in 2026 and Cedar in 2025.

```csv
Name,Email,Preferred name,Partner,2026 name,2025 name
Robin Lake,robin@example.org,Rob,Maple Moss,Holly Frost,Cedar Bell
Maple Moss,maple@example.org,,,Cedar Bell,
Cedar Bell,cedar@example.org,,,Robin Lake,
Holly Frost,,,,Rowan Pine,
Rowan Pine,rowan@example.org,,,Maple Moss,
```

| Column | What to enter |
| --- | --- |
| `Name` | A unique full name. Use the same spelling on later imports. |
| `Email` | Include this column. Leave a cell blank if the address is unknown. |
| `Preferred name` | The first name someone goes by. Rob appears as Rob Lake. |
| `Partner` | The other person’s full name. One entry links both people. |
| `Generation` | `Older` or `Second`. |
| `Household` | A shared label for people in the same household. |
| `2026 name`, `2025 name`, … | Use the recipient’s full roster name. Leave unknown years blank. |

Only include partner, generation and household columns if you’ve enabled [those settings](settings.md). Each import accepts up to 100 rows and 50,000 characters. The file picker also limits files to 100,000 bytes. You can refer to people in later rows of the same sheet. If you split an import across files, add everyone before importing links and history.

## Correct a record

- **Name or email changed?** Open the existing profile. A different name in a spreadsheet could create a duplicate. Blank cells preserve existing details. To change partners, clear the existing link first.
- **Unsure about a past pick?** A recognizable name with a question mark or “I think” counts as a pick. Clear it in **History** if you don’t want it used. Reimporting a sheet won’t overwrite a personal correction.
- **Swapped this year?** Each person records their own actual recipient under **My draw → See my draw → Swapped your draw?** This changes future history. The app doesn’t arrange the swap or change the other person’s record. For a completed year, use **History** or ask an admin to open **Past picks** in your profile.

## Missing email or reply?

Holly in the example has no login yet. She still needs an answer for this season. An admin can record what she tells them in **Admin → Holly Frost → Registered**. She’ll need a login to see her own draw. If someone sits out for a year, record **I’m out**. Retire a profile only when the person leaves the group.

[See the admin view](images/admin.png) · [How a season works](season.md) · [Hosting and backups](operations.md)
