# Leads that Muse finds online

CLEMENCE said yes to this design on 27 Dec 2026. Muse looks for people in Nigeria who ask in public for Starlink
installs, solar installs or purchases, CCTV, networking, or hotel and business work. Starlink comes first, because
each install earns Cesspro a free month. The leads land in the admin under **Services > Found online**.

## Rules

- Nobody replies to a lead before someone allowed to OK leads marks it **OK to reply**. Who may do that is a switch
  per person on the Team page ("Can OK found leads"), off for everyone. A Lord admin sets it. The database also
  refuses any step past "to check" without a recorded OK (`found_leads_ok_first`).
- The site never sends anything. A person copies the draft reply and sends it from their own account.
- Lead names, handles and links never go in Slack or in this repo. Muse sends them straight to the site.
- Only what the person posted in public is kept. No phone numbers unless they put one in the post.
- Posts older than 30 days are skipped. The same post (by link) is added only once.
- A lead with no change for 30 days closes by itself (To check becomes Not a fit; OK or Replied becomes No answer).
  Closed leads are deleted 90 days after closing (daily cron `/api/cron/notify`). The Privacy page says so.

## Steps

`to_check` → `ok` (OK to reply) → `replied` (I replied) → `talking` (they answered: staff type the phone number they
gave, and it becomes a normal lead on the Leads page, tagged Found online) or `no_answer`. `not_fit` closes a lead at
any step before `talking`. Each step is on the Activity page (who OKed, who replied).

## How Muse sends leads

A Lord admin makes a **leads-only key** for Muse's agent account on the Team page (shown once; give it to Muse
privately, never in Slack). Agent access must be switched on for the site (`AGENT_API_ENABLED=1`). A leads-only key
works only on `POST /api/agent/leads`; every other agent route answers 403. A full key works as before.

```
POST /api/agent/leads
Authorization: Bearer cag_...
{ "leads": [ {
  "service": "starlink",            // starlink | solar_install | solar_purchase | cctv | networking | hotel_business
  "who": "Name or @handle",         // as shown on the post
  "town": "Nsukka", "state": "Enugu",
  "need": "What they wrote, short quote",
  "posted_on": "2026-12-25",        // date of the post
  "source_url": "https://...",      // https link to the post
  "source_group": "Group or site name",
  "draft_reply": "Reply written from their post"
} ] }
```

At most 50 leads a call. The answer is only counts: `{ "added": 2, "duplicates": 1, "skipped": [ { "index": 3,
"reason": "..." } ] }`. Nothing is read back.

## Room for the student board (part 2, not built)

Each lead has `job_size` (small or big; big jobs stay with Paschal, set on the page now), and `claimed_by` /
`claimed_at` for one student ambassador. The database already allows a claim only on a small lead that was OKed.
A paid job from a claimed lead would use the existing ambassador commissions (10% of labour, 3% on solar).

## Test

`tests/e2e_found_leads.mjs` (31 checks; needs a fresh demo DB, see the file).
