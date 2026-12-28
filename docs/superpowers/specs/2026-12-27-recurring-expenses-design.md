# Recurring expenses

Approved by the author on 2026-12-27. Items marked *My call* were settled by the designer, not the author.

## Why

Nearly everything the author keeps from one account's CSV import is a recurring item such as rent. The rest is ignored. If the app added those items itself, that account would never need importing again. Every item is the same amount every month.

## Goals

- Set an item up once, and its expense appears each month with nothing to do.
- An added expense is an ordinary expense: totals, the Dashboard, editing, deleting and CSV matching need no changes.
- No month is added twice or missed, including after weeks without opening the file.

The author has one Mac so far; a second is a future setup. The file rules below keep working when it arrives, but nothing here needs a check on two Macs.

## Non-goals

- Weekly, yearly or other schedules.
- Amounts that vary, estimates, or anything to confirm.
- Detecting recurring items from past expenses.
- Forecasts, reminders, or linking items to a plan.
- Noticing that the real charge changed. Without the import, nothing can. The author knows this.

## Anti-goals

- A monthly chore of any kind.
- An expense the author deleted coming back.
- Changing an item rewriting past months.

## Approaches

- **Store the items and add real expenses when they're due (picked by the author).** Everything downstream works as it is. It needs a file format change, so older versions can't open the file afterwards.
- **Store the items and calculate their expenses for display.** Every list and total would have to blend them in, raising an amount would rewrite past months, and changing one month would need exceptions.
- **A "Copy last month" button.** No format change, but it's a monthly chore and it copies one-off expenses too.

## Behavior

**An item** has an account, merchant, category, amount (integer cents, more than zero) and day of the month (1 to 31). Merchant, category and amount follow the Add expense form's rules and choices, `Ignored` included.

**When it's due.** An item is due once per calendar month, on its day, or on the month's last day if the month is shorter. The day itself counts as due.

**Adding.** Everything due by today's local date is added as an expense in the item's account, with the item's merchant, category and amount and the due date as its date. It is stored as a hand entry (`is_imported = 0`, no reference number), so a later CSV import can match it. Nothing is added before its due date. If several months were missed, each one is added with its own date. There is no badge and no message.

**Never twice.** Each item stores the next month it's due and the last month it was actually added. The expenses and both months are written in one transaction, so they always travel together, including when a conflict is settled by keeping one Mac's file. Deleting an added expense changes neither month, so it stays deleted.

**A new item** starts at its next due day. If its day this month is today or later, this month is its first. If the day has passed, next month is. It never fills in the past. An item due today is added as soon as it's saved.

**Editing an item** affects future months only. Changing the merchant, category or amount leaves its schedule alone. Changing the day restarts the schedule like a new item's: the next time that day comes, today included, but never in a month where the item was already added. So saving an item never adds an expense dated before today (the author's decision). Anything already due is added, with the old details, before the edit is saved. On December 27:

| Change | December already added? | Next expense |
|---|---|---|
| Day 31 to 5 | No | January 5 |
| Day 5 to 30 | No | December 30 |
| Day 1 to 30 | Yes | January 30 |

In the first case December gets no expense. If one is wanted, it's entered by hand, as for a new item.

**Removing an item** stops future expenses and keeps those already added. *My call:* it asks first, like removing an expense. Deleting an account deletes its items, and that confirmation should say so when there are any.

## When the check runs

- When a file becomes editable: on open, on creation, on going from read-only to editable, and after a reload that picks up the other Mac's save.
- When the person returns to or uses the app and the local date has changed since the last check.
- After an item is added or edited.

It must **not** run from a bare timer. After 15 idle minutes the session lets go of its lock so the other Mac can open the file, and any write takes the lock back. If the other Mac has the file by then, that write closes the document behind the lock warning. So an app left open overnight adds what's due when someone next uses it, not at midnight.

It never runs while the file is read-only, offline, or in conflict. Overlapping runs must not add an item twice. When nothing is due it writes nothing, so opening a file doesn't mark it changed. When it does add something, the page on screen shows it without the person having to navigate. Pages now read today's date once when they open; after a date change, the visible month must be right too. A failed check must not stop the file opening; it is tried again at the next trigger.

## Screen

In the existing Vault look. An account's page gets a **Recurring** button beside **Import CSV**, which opens a modal:

```
RECURRING
Joint Checking                       $2,315.00 a month

Day    Merchant         Category        Amount
1st    Rent             Fixed Costs  $2,200.00   edit  remove
15th   Internet         Fixed Costs     $65.00   edit  remove
31st   Gym              Guilt-Free      $50.00   edit  remove

[Day] [Merchant        ] [Category v] [$ Amount]  [Add]

Added to this account automatically on their day each month.
```

- Sorted by day, then merchant.
- *My call:* the monthly total leaves out `Ignored` items, as month totals do.
- *My call:* editing happens in the row, as it does for expenses. An item's account can't be changed; remove it and add it to the other account.
- Read-only: the list can be opened and read, and its controls are disabled.
- Icon-only buttons have an `aria-label`.

## File format

Schema step 2 adds one table and touches no existing one. *My call* on names:

| `recurring_expenses` | |
|---|---|
| `id` | as in other tables |
| `expense_account_id` | required, references `expense_accounts(id)`, `ON DELETE CASCADE`, indexed |
| `merchant`, `category`, `amount` | required |
| `day_of_month` | required, 1 to 31 |
| `next_due_month` | required, `YYYY-MM`: the next month to add; its date comes from `day_of_month` |
| `last_added_month` | `YYYY-MM`: the last month actually added, or null if none yet |
| `created_at`, `updated_at` | as in other tables |

Follow CLAUDE.md's schema rules: a new step, its snapshot, and `docs/astute-file-format.md` (script, tables, version history, and prose saying that Astute adds these expenses and what another program must keep in step). Once the new version upgrades a file, older versions refuse it. The release notes must say so. That includes the installed app: a development build must never open the author's real file before the release.

Issue #20 lands with this: a test that migrates a version-1 file with rows in every table and checks that they survive, plus its CLAUDE.md note.

Backups from the old app hold no recurring items, so that import is unchanged.

## Known limits

- If a CSV with this month's charge is imported before the item's day, the item still adds its own expense on its day, and one must be deleted by hand. The account in question won't be imported any more.
- A Mac whose clock is ahead adds expenses early, but never twice.

## Left to the builder

- Module layout, and how the check hooks into the session, focus and activity events.
- Exact wording of errors and confirmations, following the existing ones.
- Test structure. Due dates are pure functions that take `today`. Cover short months, leap years, year ends, several missed months, a deleted expense staying deleted, the three day changes above, idle release, read-only, and the other Mac's save.
