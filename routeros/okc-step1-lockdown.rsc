# OKC Lodge, step 1: close router logins nobody needs. (Clemence said yes in the project, 24 Dec 13:00 UTC.)
# Only /ip service settings change. Nothing in the hotspot, profiles, users or firewall rules is touched.
# Run in MKController's terminal for OKC Lodge, one block at a time, and check guest login after each block.
#
# SAFE MODE (OKC is remote; a wrong address in Block C would cut off all remote access):
#   Press Ctrl-X in the terminal before pasting each block. The prompt shows <SAFE>.
#   If the session drops while in Safe Mode, RouterOS undoes everything done in it.
#   Leave Safe Mode (Ctrl-X again) only after that block's checks pass. If a check fails, press Ctrl-D
#   to leave Safe Mode AND undo the block.
#   Block C goes one service at a time (C1 api-ssl, C2 winbox, C3 ssh), each in its own Safe Mode,
#   with MKController's Access Device re-opened after each one.
#
# Before anything:
#   /interface list member print            (post the summary: which interfaces are in LAN and WAN)
#   /ip service print detail                (keep a note of the current state, so it can be put back)
#   /system backup save name=okc-before-lockdown dont-encrypt=no password=<choose one, keep it off chat>
#   /export file=okc-before-lockdown        (7.x hides passwords by default: never add show-sensitive)
#   Download both files from Files, then: /file remove [find name~"okc-before-lockdown"]
#
# The two values below: MKController's tunnel address (from the first input rule, "accept from MKController")
# and the admin LAN range Paschal uses on site (leave it as is, or empty, if there is none: then only MKController
# can reach these logins, until the tunnel adds Paschal's and Muse's own logins).
# Terminal :local values only last inside { }: paste each block wrapped in braces, with the top lines repeated
# inside, e.g.  { :local mkc "x/32" ... /ip service set www address=$mkc }

:local mkc "MKC_TUNNEL_ADDRESS/32"
:if ($mkc = "MKC_TUNNEL_ADDRESS/32") do={ :error "fill in the MKController tunnel address first" }
:local adminLan "ADMIN_LAN_RANGE"
:local allow $mkc
:if ($adminLan != "" && $adminLan != "ADMIN_LAN_RANGE") do={ :set allow ($mkc . "," . $adminLan) }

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
# One service at a time, each in its own Safe Mode, with the top section pasted again each time.
# C1:
/ip service set api-ssl address=$allow
# ---- check: guest login, MKController view and Access Device. Then leave Safe Mode.
# C2:
/ip service set winbox address=$allow
# ---- check: guest login, MKController view and Access Device. Then leave Safe Mode.
# C3:
/ip service set ssh address=$allow
# ---- check: guest login, MKController view and Access Device. Then leave Safe Mode.
#
# To undo any line: the same command with address="" (or disabled=no), or restore okc-before-lockdown.backup.
