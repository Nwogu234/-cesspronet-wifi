# Free days in one code: first test at BGL New (with Paschal there)

Written 27 Dec 2026. CLEMENCE chose BGL New for the first test (card, 10:21 UTC), in place of Lospino D. The steps
run only **after BGL New has joined the panel**. No live lodge is touched. Until a lodge has these codes, a 2 or 3
day voucher there gives one Day code per day.

Rules: one router session only (WebFig or terminal, never both), Safe Mode on, and never post a code, password or
key in Slack or chat. The backup files hold the router's secrets, so download them to a private place only, never
Slack, then delete them from the router.

## 1. Backup

```
/system backup save name=pre-free-days
/export file=pre-free-days
```

Download both, then delete them from Files on the router.

## 2. Look only: is the Day plan and the expiry script there?

```
/ip hotspot user profile print detail
/system script print detail where name~"expir"
/system scheduler print detail where on-event~"expir"
```

Send back, without any codes: the profile names, the `rate-limit`, `shared-users` and `session-timeout` of
NEW-DAY-20M if it exists, and whether an expiry script and its scheduler exist.

- **NEW-DAY-20M and an expiry script that reads `HRS:` from the comment both exist:** go on to step 3a.
- **NEW-DAY-20M is missing, but the expiry script reads `HRS:`:** go on to step 3b.
- **There is no expiry script, or it doesn't read `HRS:`:** stop. Installing or changing the expiry script is its
  own change, needing its own check and CLEMENCE's yes. Without it, a free-days code would never run out.

## 3a. Add the two profiles, copied from the Day plan

```
/ip hotspot user profile add copy-from=NEW-DAY-20M name=NEW-FREE-2D
/ip hotspot user profile add copy-from=NEW-DAY-20M name=NEW-FREE-3D
```

If NEW-DAY-20M has a `session-timeout`, set `session-timeout=2d` and `3d` on the new two.

## 3b. Add the two profiles from scratch (only if there is no NEW-DAY-20M)

```
/ip hotspot user profile add name=NEW-FREE-2D shared-users=1 rate-limit=20M/20M
/ip hotspot user profile add name=NEW-FREE-3D shared-users=1 rate-limit=20M/20M
```

Check either way: `/ip hotspot user profile print detail where name~"^NEW-FREE-"` shows `shared-users=1`.

## 4. Test code (your own made-up name, never posted)

```
/ip hotspot user add name=<test name> profile=NEW-FREE-2D comment="NEWPLAN:NEW-FREE-2D;HRS:48"
```

Paschal logs in with it on a phone. Within a few minutes, `/ip hotspot user print detail where name=<test name>`
should show `ACT:` and `EXP:` stamps in the comment.

Pass means three things: `EXP` is exactly 48 hours after `ACT`, the phone browses, and a second phone with the same
code is refused. Send back only the two times and pass or fail. Then remove it:
`/ip hotspot user remove [find name=<test name>]`

## 5. Undo

```
/ip hotspot user remove [find profile~"^NEW-FREE-"]
/ip hotspot user profile remove [find name~"^NEW-FREE-"]
```

A full backup restore puts back the whole router as it was. Use it only as a last resort, and only after CLEMENCE
is told.

## After the test (site side)

- BGL New already has a Day plan on the site, so migration 0025 gives it the "2 free days" and "3 free days" plans
  too. It has no stock and sells nothing until it is on the panel and CLEMENCE says to load stock there.
- The four live lodges each get a look-only check of step 2 before their free-day codes are made, each with its own yes.
- Codes are made on the panel: Routers > lodge > Make codes, plan "2 free days" or "3 free days".
