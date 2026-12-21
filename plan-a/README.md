# Plan A: full automation (prepared, not live)

Goal: a verified payment creates the code on the right lodge router by itself, and the site shows a real balance.

Nothing in this folder changes a router. `discover.py` only reads.

## Step 1: read the truth off each router

Run `discover.py` once per router (OKC Lodge first, router still named PINK LODGE ROUTER). It needs:

- a way to reach the router's REST API (`www-ssl` service). Options, in order of preference: Paschal's existing channel if he has one; from a laptop on the lodge network; later, our own WireGuard tunnel.
- a router user in a read-only group with the `read`, `api` and `rest-api` policies.

The output in `plan-a/output/` (not committed) is the plan catalogue: what "weekly", "3hrs", "Day plan", "2days 4gb", "2days 6gb" and the 1/2/3-device profiles really mean, and what is in each walled garden.

Note: MKController's adoption may restrict router services to its own gateway address. If the REST call is refused, check `/ip service` allowed addresses before changing anything.

## Step 2 onwards (not built yet, by design)

1. Backup and export the router. Create a limited automation user. Add a router-initiated WireGuard tunnel to our server. Restrict the API to the tunnel address. OKC Lodge only.
2. Generation service: after `fulfil_order` finds no uploaded stock, or instead of stock, create the User Manager user and user-profile on the router, store `router_user_id` on the `codes` row, deliver.
3. Usage sync: fill `first_used_at`, `time_left_seconds`, `data_left_bytes`, `last_synced_at` on `codes`. The My plan page already shows these when present.
4. Revoke on router directly, replacing the manual disable list.

Rules: back up before every change, one router at a time, never run MKController's portal link/deploy wizard on a live router, never expose the router API to the open internet.
