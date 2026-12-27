# Admin dashboard: design brief

Read this before changing any `/admin` screen. It is the fixed brief every admin change starts from, so the layout does not drift back to "jam-packed".

## Who and what for

- **Main user:** Paschal, who runs the lodges day to day, mostly on a phone, often on weak signal. Clemence checks in from a phone or laptop.
- **The yardstick:** MKController. Its first screen is a list of routers with a dot for online or offline; tap one to see clients, version and board, then act. Ours should feel at least that easy.
- **Top jobs, in order:** is every lodge router up and how many people are on it; help a guest: find them under Users by name, phone or code, see what plan they are on and what is left, then top up, disable or end the session; upload or make codes when stock runs low; see today's sales and anything that needs attention.

## Layout rules

1. **Eight sections, no more:** Home, Routers, Codes, Sales, Users, Notices, Services, Settings. A new page goes inside a section as a tab (`sections` in `src/app/admin/(panel)/layout.tsx`), not as a new menu item.
2. **Phones get a bottom bar** with Home, Routers, Users and Codes, plus More for the rest (Sales is on Home too). Keep it to five slots.
3. **Lodges first.** Home and Routers open with one tile per lodge (`lodge-tiles.tsx`): status dot plus words, people online now, and the last report as "x min ago".
4. **One job per screen.** A long page becomes tabs that live in the address bar (`?tab=`), like one router's page: Online, Codes, Make codes, History, Key. An action sends you back to the tab you were on.
5. **Tables turn into cards on phones** automatically (`table-labels.tsx` plus the CSS under `.admin-main table`). Put the row's name, such as the code, in the first column, because it becomes the card's title.
6. **Danger asks twice.** Anything that cuts a router off or cannot be undone opens a plain warning first and needs a second tap.
7. **Plain words.** "Online now", "Not reporting", "To switch off", not system terms. Status is never shown by colour alone.

## Look

- Colours, radii and type come from the variables at the top of `src/app/globals.css` (`--blue`, `--night`, `--ok`, `--warn`, `--bad`, `--r-md` …). Don't add new colours for one screen.
- The dark navy sidebar and top bar, white cards on light grey, and blue for the one main action on a screen.
- No new UI libraries or icon packs. The icons are inline SVG paths in `admin-nav.tsx`.

## Before you hand it over

- Screenshot every changed screen at 1366 px and 390 px (Playwright) and look at both.
- Check against Vercel's Web Interface Guidelines (github.com/vercel-labs/web-interface-guidelines): visible focus rings, tap targets of 44 px on phones, inputs of 16 px or larger, numbers in tables with `tabular-nums`, Escape closes the drawer, a skip link, and safe areas on iPhones.
- Empty states: every list says what to do when it is empty.
- Gilfoyle passes the exact commit before merge. Going live needs Clemence's yes.
