# Open a router from the panel (design, not built)

Goal: Paschal and CLEMENCE open a lodge router's WebFig from the admin panel, like MKController's Access
Device, so MKController is no longer needed for remote access.

## Shape

```
Browser --https--> Cloudflare Access (email code, 2 allowed emails) --> Cloudflare Tunnel
   --> cloudflared on the Oracle server (outbound connection only)
   --> https://10.77.0.x:8443 over WireGuard (router's pinned cert) --> WebFig
```

- No new inbound port on the Oracle server. cloudflared dials out to Cloudflare, so the only open port
  is still WireGuard UDP.
- The panel's router page gets an "Open router" button per lodge. It links to that lodge's hostname,
  for example `okc.<domain>`, and Cloudflare asks for the login before anything reaches the router.
- Paschal then signs in to WebFig with his own router user (below).

## Security conditions (Gilfoyle, 27 Dec 05:10)

1. TLS pinned per router. Each ingress sets `originRequest.caPool` to that router's cert (the PEM in
   worker.json) and `originServerName`. Never `noTLSVerify`.
2. The ingress lists only the four `10.77.0.11-14:8443` hostnames, then a catch-all `http_status:404`.
3. cloudflared runs as its own sandboxed system user, with its credentials file at mode 600. The unit is
   reviewed like cesspro-keepbusy.service.
4. One Access application per hostname. Deny by default, allow exactly CLEMENCE's and Paschal's emails,
   with a session of 8 hours or less. Both mailboxes need 2FA; a Google login with 2FA is better.
5. 2FA on the Cloudflare account before anything else. If the account holds a zone, it controls that
   domain's DNS.
6. Paschal gets his own router user on each router, with a strong unique password. Never cesspro-api
   (the worker's), and never the unknown "admin".
7. Plain words for CLEMENCE: Cloudflare can see what passes through the tunnel, router passwords
   included, just as MKController can today.

## Choice for CLEMENCE: which domain

Free Cloudflare needs the whole domain's DNS on Cloudflare. cesspronet.com's DNS and mailboxes are at
IONOS.

- **A. A separate small domain on Cloudflare.** It can't break the website or email. It costs about the
  price of a domain each year.
- **B. Move cesspronet.com's DNS to Cloudflare.** It's free, but if a mail record is missed, email stops.
  Steps: export the IONOS zone first, recreate every record, check MX, SPF, DKIM and DMARC one by one
  after the move, and keep the IONOS zone untouched until mail is proven working.

Recommendation (Gilfoyle and Claude): A, because it can't break email.

## Cost

Cloudflare Zero Trust is free for up to 50 users, and the Tunnel is free. Option A adds only the yearly
domain fee.

## Steps once CLEMENCE chooses

1. CLEMENCE makes a Cloudflare account with 2FA on (she types the password and codes).
2. Domain on Cloudflare (A or B).
3. PR: `oracle/cesspro-cloudflared.service`, ingress config template, README steps. Gilfoyle reviews.
4. Muse installs it on the server (sha256 checked). Access apps are set up in the Cloudflare dashboard.
5. PR: "Open router" buttons in the panel (owner/Lord admin only). Gilfoyle reviews.
6. Paschal's router user is made on each router, one at a time, in Safe Mode, with a guest test after.
7. Test from Paschal's phone. Only then can MKController's remote access be dropped.
