# CessPoints and Cesspro Ambassadors

Approved by Clemence on 24 Dec 2026, build started 27 Dec 2026.

## CessPoints (WiFi buyers)

- Every paid plan earns 1 point per ₦10 of the plan price. The service fee earns nothing. Plans taken with points earn nothing.
- Each order makes one lot of points (`point_lots`) that lasts 90 days. Spending takes from the lot that runs out first. An expired lot simply stops counting; no clean-up job.
- A plan can be taken for points when `plans.points_cost` is set (Admin > Codes > Plans, "Free for CessPoints"). Migration 0018 sets 1,000 points on every plan with router profile `NEW-DAY-20M` (the day plan).
- Redeeming (`redeem()` in `src/lib/points.ts`) runs in one transaction: lock the customer, make an order with `amount_kobo = 0` and `points_spent`, take the points, `hold_code`, `fulfil_order`. Any failure (not enough points, sold out) rolls all of it back. Two taps at once spend once.
- Migration 0018 gives points for real plans bought in the last 90 days, each lot ending 90 days after its purchase.
- Lord admins can add or take away points, with a reason, on Admin > Sales > Customers.
- Not built (not agreed): weekly and monthly bonus points, raffle, movies, vendor rewards.

## Ambassadors (students, cash commission)

- Join at `/earn` with a customer account. Each gets a code (e.g. CHIOMA27) and a link `/r/CODE`, which remembers the code for 90 days and fills it in on the home page quote form.
- A quote request is linked to an active ambassador unless: the code is wrong or paused, the phone or email is the ambassador's own, or the same phone asked in the last 90 days without that ambassador.
- Commission: 10% of the job's labour fee (`service_jobs.labour_kobo`), or 3% of the whole quote when the job's service says Solar. Materials sourcing alone earns nothing (2% was not reconfirmed).
- A commission is made when the job is done and paid in full, waits 14 days, then a Lord admin approves it (amount can be corrected with a note) and marks it paid with the bank transfer reference. Rates are stored on each commission.
- Ambassadors see their introductions by first name or business, never phone numbers.
- Lord admins can pause an ambassador and remove an ambassador from a lead (cancels its open commission).

## Test

`tests/e2e_points.mjs` drives both in a browser against a local database; the set-up is in its header.
