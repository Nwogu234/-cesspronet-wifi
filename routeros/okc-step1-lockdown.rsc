# OKC Lodge, step 1: close router logins nobody needs. (Clemence said yes in the project, 24 Dec 13:00 UTC.)
# Only /ip service settings change. Nothing in the hotspot, profiles, users or firewall rules is touched.
# Run in MKController's terminal for OKC Lodge, one block at a time, and check guest login after each block.
#
# Before anything:
#   /interface list member print            (post the summary: which interfaces are in LAN and WAN)
#   /ip service print detail                (keep a note of the current state, so it can be put back)
#   /system backup save name=okc-before-lockdown dont-encrypt=no password=<choose one, keep it off chat>
#   /export file=okc-before-lockdown
#   Download both files from Files, then: /file remove [find name~"okc-before-lockdown"]
#
# The two values below: MKController's tunnel address (from the first input rule, "accept from MKController")
# and the admin LAN range Paschal uses on site (leave it as is, or empty, if there is none: then only MKController
# can reach these logins, until the tunnel adds Paschal's and Muse's own logins).
# Paste the top section (the :local and :if lines) together with each block: terminal variables do not carry over.

:local mkc "MKC_TUNNEL_ADDRESS/32"
:local adminLan "ADMIN_LAN_RANGE"
:local allow $mkc
:if ($adminLan != "" && $adminLan != "ADMIN_LAN_RANGE") do={ :set allow $allow }
:if ($mkc = "MKC_TUNNEL_ADDRESS/32") do={ :error "fill in the MKController tunnel address first" }

# Block A: switch off what nobody uses. (telnet and ftp send passwords in clear; api 8728 is unencrypted.)
/ip service set telnet disabled=yes
/ip service set ftp disabled=yes
/ip service set api disabled=yes
# ---- check: a guest can still sign in to the hotspot, and MKController still shows OKC online.

# Block B: plain WebFig (www). The hotspot login page is served by the hotspot itself, not by this service,
# so limiting www does not affect guests. Limit it rather than switch it off, in case staff use it on site.
/ip service set www address=$allow
# ---- check: guest login, and MKController's Access Device into WebFig.

# Block C: keep api-ssl, winbox and ssh, but only from MKController and the admin LAN.
/ip service set api-ssl address=$allow
/ip service set winbox address=$allow
/ip service set ssh address=$allow
# ---- check: guest login, MKController view and Access Device.
#
# To undo any line: the same command with address="" (or disabled=no), or restore okc-before-lockdown.backup.
