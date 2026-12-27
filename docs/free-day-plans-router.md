# Free days in one code: two router profiles (Lospino D first)

Written 27 Dec 2026 for Muse. CLEMENCE chose one code for 2 or 3 free days (card, 10:01 UTC). Each router needs two
hotspot user profiles, NEW-FREE-2D and NEW-FREE-3D, the same as the Day plan's NEW-DAY-20M (unlimited, 1 device),
lasting 48 and 72 hours. Codes are made ahead of time, so they work even if the router is offline when someone pays.

Lospino D first. The other three lodges wait until this test works and CLEMENCE says go.

Rules: one router session only (WebFig or terminal, never both), Safe Mode on, and never post a code, password or
key in Slack or chat. This adds two profiles and one test user. It changes nothing else, and it locks no one out.

## 1. Backup

```
/system backup save name=pre-free-days
/export file=pre-free-days
```

Download both files from Files, then delete them from the router.

## 2. Look at the Day plan profile and the expiry script (read only)

```
/ip hotspot user profile print detail where name="NEW-DAY-20M"
/system script print detail where name~"expir"
/system scheduler print detail where on-event~"expir"
```

In the expiry script, find how it works out a code's hours. Today every code's comment looks like
`NEWPLAN:NEW-DAY-20M;HRS:24`.

- **It reads `HRS:` from the comment:** good, go on to step 3.
- **It has a list of profile names or hours:** stop here. Send me the part that picks the hours (no codes in it).
  The script needs a change, and that needs its own check and CLEMENCE's yes.

Also note the Day profile's `session-timeout`. If it is set (for example `1d`), a 2-day code would be cut off after
1 day, so step 3 sets it per profile.

## 3. Add the two profiles

```
/ip hotspot user profile add copy-from=NEW-DAY-20M name=NEW-FREE-2D
/ip hotspot user profile add copy-from=NEW-DAY-20M name=NEW-FREE-3D
```

Only if the Day profile had a `session-timeout` in step 2:

```
/ip hotspot user profile set [find name="NEW-FREE-2D"] session-timeout=2d
/ip hotspot user profile set [find name="NEW-FREE-3D"] session-timeout=3d
```

Check: `/ip hotspot user profile print detail where name~"^NEW-FREE-"` shows `shared-users=1` and the same
`rate-limit` as NEW-DAY-20M.

## 4. Test code (your own made-up name, never posted)

```
/ip hotspot user add name=<test name> profile=NEW-FREE-2D comment="NEWPLAN:NEW-FREE-2D;HRS:48"
```

Log in with it on a phone at Lospino D. Within a few minutes the comment should gain `ACT:` and `EXP:` stamps:

```
/ip hotspot user print detail where name=<test name>
```

Pass: `EXP` is exactly 48 hours after `ACT` (for example ACT 202612271030, EXP 202612291030), the phone browses,
and a second phone with the same code is refused (1 device). Send me only the two times and pass or fail.

Then remove the test code: `/ip hotspot user remove [find name=<test name>]`

## 5. Undo (if anything looks wrong)

Before any real codes are made on these profiles:

```
/ip hotspot user remove [find profile~"^NEW-FREE-"]
/ip hotspot user profile remove [find name~"^NEW-FREE-"]
```

Or restore the `pre-free-days` backup.

## After the test passes

Staff make codes on the panel: Routers > Lospino D > Make codes, plan "2 free days" or "3 free days". Those plans are
never sold and only appear there. Until a lodge has these codes, a 2 or 3 day voucher there gives one Day code per day.
