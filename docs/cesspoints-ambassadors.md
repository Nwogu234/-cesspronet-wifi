# CessPoints and Cesspro Ambassadors

Approved by Clemence on 24 Dec 2026, build started 27 Dec 2026.

## CessPoints (WiFi buyers)

- Every paid plan earns 1 point per ₦10 of the plan price. The service fee earns nothing. Plans taken with points earn nothing.
- Each order makes one lot of points (`point_lots`) that lasts 90 days. Spending takes from the lot that runs out first. An expired lot simply stops counting; no clean-up job.
- A plan can be taken for points when `plans.points_cost` is set (Admin > Codes > Plans, "Free for CessPoints"). Migration 0018 sets 1,000 points on every plan with router profile `NEW-DAY-20M` (the day plan).
- Free days only come with a plan being bought (CLEMENCE, 27 Dec 2026). At checkout (`/pay/confirm`) a signed-in buyer with enough points sees "Add free days": 1 to `VOUCHER_MAX_DAYS` (3), limited by points and Day codes left at that lodge (`voucherOffer`).
- `beginCheckout` → `attachVoucher` makes one pending order per day (`amount_kobo = 0`, `points_spent`, `voucher_day`, `voucher_of` = day 1, `free_with` = the paid order) and holds a Day code for each. No points move. A cancelled or failed payment releases the holds.
- `settle` → `settleVoucher` after the paid order is fulfilled, in one transaction: lock the customer, take all the points, `fulfil_order` each day, set `use_by` = now + `VOUCHER_USE_DAYS` (30). Not enough points (spent elsewhere) or no code: the voucher is dropped and nothing is taken. Plan points are awarded after the voucher, so a plan never pays for its own free days.
- A voucher = 1 to 3 Day codes, used one after the other, before or after the plan. Listed on `/earn` (CessPoints) with state and start-by date, and on the receipt.
- `expireVouchers` (run by `/api/cron/notify`): a voucher never started by `use_by` has each unused code marked `revoked` and a `disable_user` router command queued with `requested_by` null (shown as "CessPoints (automatic)"). A code the router shows as used is left alone.
- Migration 0018 gives points for real plans bought in the last 90 days, each lot ending 90 days after its purchase.
- Lord admins can add or take away points, with a reason, on Admin > Sales > Customers.
- Not built (not agreed): weekly and monthly bonus points, raffle, movies, vendor rewards.

## Ambassadors (students, cash commission)

- Join at `/earn` with a customer account. Each gets a code (e.g. CHIOMA27) and a link `/r/CODE`. The link counts the opening (per ambassador per day, `ambassador_click_days`; unknown or paused codes are not counted) and opens Cesspro's WhatsApp with a written message that ends `Ambassador code: CODE`. The number is `SALES_WHATSAPP`, else `SUPPORT_WHATSAPP`, else the first `SUPPORT_PHONES` number (0705 231 3456 by default). `/r/CODE?to=form` is for people without WhatsApp: it remembers the code for 90 days and fills it in on the home page quote form.
- A WhatsApp chat becomes a lead when staff add it in Admin > Leads with the code from the message ("Ambassador code", or "Add code" on a lead that has none). A wrong, paused or self code is refused with a message. Removing a code stays Lord-admin only.
- A quote request is linked to an active ambassador unless: the code is wrong or paused, the phone or email is the ambassador's own, or the same phone asked in the last 90 days without that ambassador.
- Commission: 10% of the job's labour fee (`service_jobs.labour_kobo`), or 3% of the whole quote when the job's service says Solar. Materials sourcing alone earns nothing (2% was not reconfirmed).
- A commission is made when the job is done and paid in full, waits 14 days, then a Lord admin approves it (amount can be corrected with a note) and marks it paid with the bank transfer reference. Rates are stored on each commission.
- Ambassadors see their introductions by first name or business, never phone numbers.
- Lord admins can pause an ambassador and remove an ambassador from a lead (cancels its open commission).

## Test

`tests/e2e_points.mjs` drives both in a browser against a local database; the set-up is in its header.

## Main lodge and one code for 2 or 3 days (27 Dec, PR 60)

- Free days can only be added at the student's main lodge (`customers.main_lodge_id`, else the first lodge of a paid
  plan). Points are still earned at every lodge. A Lord admin changes it on the user's Points tab.
- Migration 0025 gives each lodge with a Day plan two free plans that are never sold (`plans.voucher_days` 2 and 3,
  `active = false`, profiles NEW-FREE-2D / NEW-FREE-3D). A 2 or 3 day voucher takes one of their codes when the
  lodge has one, else one Day code per day. Router steps: docs/free-day-plans-router.md.
