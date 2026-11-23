# Ledger — User guide

## Every day (under a minute)

1. Open the app from your home screen → **Unlock with passkey** (Face ID / fingerprint).
2. **Today** shows what you have left to spend this month, today's spending, your streak, and anything
   that needs attention (uncategorised entries, bills due, tight budgets).
3. Tap **+**:
   - type the amount on the keypad, tap a suggestion chip (your usual payees for this time of day), **Save**; or
   - type it: `chai 40`, `uber 14.5 visa`, `+500 stipend`, `rent 1.2k chase yesterday` and press return.
4. Tap **Nothing else today** to close the day and keep your streak.

No signal? Entries are kept on the phone and sync when you're back online.

## Typing entries

`<what> <amount> [account word] [yesterday]`

- Currency follows the account. `₹`, `rs`, `inr`, `$`, `usd` pick a currency; India-only words such as
  `chai`, `auto`, `swiggy`, `jio` pick a rupee account by themselves.
- Account words: any word from the account's name (`hdfc`, `chase`) or its **quick-add words**
  (Accounts → the account → ✎).
- `+` in front, or words like `salary`, `stipend`, `refund`, make it income.
- `k` means thousands: `rent 1.2k`.

## Accounts and transfers

- **More → Accounts → Add account.** Only a nickname and the last 4 digits are stored. Never a password,
  PIN, CVV or full number.
- Moving money between your own accounts is a **Transfer** (＋ → the sliders button → Transfer). Transfers
  are never income or spending. Between currencies, enter both amounts exactly as the banks show them; the
  app works out the real exchange rate you got.
- **Reconcile** (on an account): type the balance your bank shows. If it matches, those entries are locked;
  if not, the app tells you by how much you are off.

## Budget

- **Zero-based** ("give every dollar a job"): _Ready to assign_ is money without a job. Tap a category
  and assign some. Unused money rolls over; overspending comes out of next month.
- **Limits**: simple monthly limits per category.
- Tap a category to change it, move money to another category, or switch rollover off.
- Budgets are in your base currency; rupee spending counts at that day's rate.

## Searching

`chai >20` · `=12.99` · `category:groceries` · `account:hdfc` · `#trip` · `date:2026-11` ·
`date:lastmonth` · `is:uncategorized` · `is:transfer` · `currency:inr` · `status:pending` ·
`from:2026-11-01 to:2026-11-30`

Swipe a row left to delete (with Undo), right to categorise. **Select** edits many at once.

## Keyboard (laptop)

`n` add · `/` search · `⌘K` / `Ctrl K` jump anywhere · `g t` transactions · `g b` budget · `g r` reports ·
`g a` accounts · `g f` F-1 Hub · `g s` settings · `g d` today

## Importing a statement

**More → Import a statement.** Download the statement from your bank's website (CSV is best; OFX/QFX and
PDF also work — PDF is experimental) and choose the file. Rows you already logged are flagged as possible
duplicates and left unticked. An import can be undone as a whole.

## Recurring, goals, rules

- **Recurring & bills:** rent, phone, subscriptions, pay. When one is due it appears as a _pending_ entry
  to confirm. The app also spots repeating payments and offers to set them up.
- **Goals:** a target and a date → how much to set aside each month.
- **Rules** (Settings): "if the payee contains SAFEWAY → Groceries". Change a payee's category twice and
  the app offers to make a rule.

## Reports

Spending, cash flow, Sankey, net worth, runway and currencies — by month, semester, academic year, Indian
financial year or US tax year, in USD or INR. Every chart has a table, a CSV button and Print/PDF.

## Staying safe

- The lock button (top right) locks immediately; the app locks itself after 30 idle minutes.
- The eye button blurs all amounts until you tap them.
- **Settings → Security:** add a passkey on each device, keep the authenticator app as a backup, keep the
  recovery codes in your password manager, review signed-in devices and recent activity.
- **Settings → Data & backups:** download your data; see when the last automatic backup ran.
- Lost everything (phone, authenticator and codes)? See "Locked out" in `docs/RUNBOOK.md`.

## What the app never does

It never asks for bank passwords, never talks to your bank, has no ads, analytics or trackers, and makes
only one kind of outside request: currency codes and dates to a public exchange-rate service.
