# Net Worth and Dashboard (Phase 3, plan 2): Task 12 hand test — scratch file, driven in the running dev app (2026-12-11)

Driven through the dev-only drive bridge in the real Tauri window (WKWebView) on
`scratchpad/hand-test/Plans Test.astute` and `Other.astute`. The author's real file was never opened.
The window was hidden throughout: requestAnimationFrame never fired and timers ran about once a second.

1. Net Worth add and edit — PASS
   - `$1,234.56` added in Assets, Investments and Savings shows `$1,235`; focus returns to the add row's name field.
   - Debt `Credit Card` 5000 / 24.99 / 150 shows `24.99% APR · $150/mo min` and `$5,000`.
   - Edit pre-fills `Credit Card`, `5000.00`, `24.99`, `150.00`, with focus on the name. Clearing the APR saves and shows `$150/mo min`; focus returns to Edit account.
   - The emergency fund row has only Edit account. Its edit row has only the balance (`0.00`), Save and Cancel. Escape returns focus to Edit account.
   - A blank balance on add shows `Enter a balance.`.
   - The remove modal reads `REMOVE ACCOUNT Remove this account? This action cannot be undone.` After removing, focus goes to the add row's name field.
2. Debt Payoff in the sidebar — PASS: it appears after the first debt is added and disappears after the last one is removed.
3. Retirement — PASS
   - Setting a birthday (1990-05-15) with the default age 65 shows the projection: age 36, 29 years, `$1,083,539`, `$3,612/mo` at 4%. Adding monthly is `$1,002`, which is $502 of investments plus $500 pre-tax.
   - The cog reopens the editor. Age 60 updates the projection to `$721,685`.
   - Age 200 shows `Use a whole number from 1 to 120.` and saves nothing (60 is kept).
4. Dashboard hero — PASS
   - The hero matches the Net Worth page.
   - With two uncategorized expenses, `2 expenses need categorizing →` links to /expenses.
5. Spending Plan card — PASS
   - Only December's expenses count; a November expense is excluded. Fixed shows `$1,730 / $4,194 · $2,464 left` (the 25% buffer is in the total). Investments show `$600 / $502 · −$98 over`.
   - Recent Expenses shows 6 rows, newest first, with two-decimal amounts.
   - With no current plan, the card shows `No current spending plan` and `Choose a Plan` → /spending-plans. Debt Free then links to /spending-plans.
6. Critical Numbers — PASS
   - The goal opens on Enter, focused. Typing `12` then Enter saves 12. Typing `2` then Enter reverts. Escape saves nothing. Focus returns to the goal each time. This was tested with execCommand typing, the editing path real keys take, so WKWebView fires `change` on blur after Enter.
   - The input stays open after a valid `change`. Saves made during another save are queued.
   - Runway: with a 12-month goal and fixed costs of 419,438 cents, a balance of 2,516,628 shows `6.0 months`, not red. A balance of 2,516,627 shows `6.0 months` in red.
   - Debt Free: a debt with APR and minimum plus a `Debt Payments` item of $0 shows the prompt linking to the plan's edit page. Setting it to $500 shows `$10,000 remaining · Oct 2028 · on current plan`, which is 22 payments at 6.5%.
7. Rich Life Vision — PASS with synthetic drags. The author confirms real mouse dragging.
   - Unlock; add categories `Travel` and `Home`; add visions in each and in Uncategorized.
   - A blank vision shows `Enter a vision.`. Edit inputs autofocus with their text. Focus returns to the edit button after a rename.
   - After the add-vision Enter, focus goes to `+ Add a vision...`.
   - A synthetic slow fallback drag (native drag off) reorders categories (Home above Adventures) and visions. The new order is saved and survives a reload. A vision dragged toward another category stays in its own list.
   - Removing a category: the modal says `Visions in this category will become uncategorized.` Its vision moves to Uncategorized, and focus goes to a neighbouring Edit category.
   - Removing a vision: the modal reads `REMOVE ITEM Remove this item?`. Focus goes to a neighbouring Edit vision.
   - Lock shows read mode with `—` rows and the `UNCATEGORIZED` heading.
8. Read-only — PASS
   - A planted fresh lock from `Partner’s iMac` brings up the lock warning, then Open read-only.
   - Dashboard: only links are enabled; the goal and Unlock list are disabled.
   - Net Worth: 19 of 20 controls are disabled. The one enabled control, the cog, reveals editor fields that are all disabled.
   - All data still shows.
9. Another file — PASS: opening `Other.astute` shows its plan and its empty accounts, vision and expenses on both pages. Debt Payoff leaves the sidebar.

Drive artifacts, not app bugs:
- In a hidden window bits-ui never unmounts a closed dialog, so a script's `querySelector('[role=dialog]')` hit a stale one.
- Sortable's 50 ms fallback poll needs a slow drag in a hidden window.
- `fill()` fires `change` with no key, so it saves where a real keypress would also blur.

Left for the author:
- dragging both vision levels with a real mouse;
- the visual look: the `-m-10` edge-to-edge hero, hover and focus reveal, the DM Sans display type;
- the imported-backup copy compared side by side with v1.5.2.
