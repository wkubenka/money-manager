# CSV import: unticked matches and match dates

Issue #22. Approved by the author on 2026-12-23. It replaces quirk 16 of `2026-12-14-expenses-parity-reference.md`, which the new app had kept for parity.

## Why

A hand entry claims the first bank row with the same amount, however old the entry is. Unticking that match drops the bank row: it isn't imported, and it isn't listed as new. Every later import of the file offers the same match, so the transaction can't be imported while the hand entry exists. The author's real expenses can end up incomplete, and nothing on screen says so.

## Goals

- Every bank row in a review can be imported, whatever it was matched to.
- A match is plausible by date as well as amount.

## Non-goals

- Matching on merchant names.
- Changing expenses that are already imported or matched.
- A setting for the window.

## Design

**Unticking.** Unticking a match lists its bank row under **New transactions**, ticked, with its guessed category. The hand entry stays hand-entered. Ticking the match again takes the row back out. To import neither, untick the row there as well; the next import offers the match again.

The unticked match stays in its table, dimmed. In place of the bank's merchant and date it says "Not a match: listed under New transactions".

**Dates.** A hand entry matches a bank row only when the amounts are equal and the dates are at most 7 days apart, before or after. Each entry and each row is in at most one match. When several pairings are possible, it makes as many matches as it can, then picks the one with the fewest days apart in total. Ties go to the earlier date, then to the file's order and the entry added first.

*Changed after review, 2026-12-23.* The approved rule was "the closest dates pair first". With the same amount spent every week and posted 4 days late, that gave each bank row the next week's entry. The last row was left over, listed as new and ticked, so a plain import stored that purchase twice, and unticking couldn't put it right. The new rule can still make a wrong match when a purchase was never entered by hand, but unticking that match fixes it.

**The counts** in the summary line follow what the two tables show: an unticked match counts as new, not matched.

## Approaches

- **Move the row to New transactions (picked).** The row visibly goes somewhere, and it keeps its own checkbox, so all three outcomes are possible.
- **Import it as new without moving it.** Less to build, but the row could no longer be skipped.
- **A match / new / skip menu on each match.** The same outcomes, with an extra control on every row.

The window is 7 days: room for weekends and slow posting. A wider one, such as 14 days, would help entries dated loosely but allow more wrong matches.

## Left to the builder

- Where a moved row sits in the New transactions table. *My call:* in the file's order, so it's where it would have been without the match.
