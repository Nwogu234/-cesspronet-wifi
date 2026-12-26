#!/usr/bin/env bash
# lockdown.sh v4 (26 Dec 2026). Close public SSH. After this, SSH reaches the server only through Oracle's
# free Bastion service.
#   sudo bash lockdown.sh <subnet CIDR the Bastion targets, e.g. 10.0.0.0/24>
#   sudo bash lockdown.sh --undo          (puts public SSH back, the way setup left it)
# Clemence's rule: this locks access, so explain it to her in plain words and get her yes before running it.
#
# Run it from a Bastion session, never the public IP. It refuses to close anything unless:
#   - your own SSH session comes from inside that CIDR (so the Bastion route is proven to work), and
#   - the accept rule for that CIDR is in place and saved first.
# Then, in the console, replace the security list's "TCP 22 from 0.0.0.0/0" rule with "TCP 22 from <that CIDR>".
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
PUBLIC=(-p tcp -m state --state NEW -m tcp --dport 22 -j ACCEPT)

if [ "${1:-}" = "--undo" ]; then
  iptables -C INPUT "${PUBLIC[@]}" 2>/dev/null || iptables -I INPUT 2 "${PUBLIC[@]}"
  netfilter-persistent save
  echo "Public SSH is back. Also set the security list back to TCP 22 from 0.0.0.0/0 if you changed it."
  exit 0
fi

CIDR="${1:-}"
[[ "$CIDR" =~ ^(10|172|192)\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}/(1[6-9]|2[0-9])$ ]] \
  || { echo "give the Bastion's private subnet CIDR, e.g. 10.0.0.0/24"; exit 1; }

# 1. Prove this session came in through the Bastion (its address is inside the CIDR).
# sudo usually drops SSH_CLIENT, so fall back to the login record of this terminal.
SRC="${SSH_CLIENT%% *}"
[ -z "$SRC" ] && SRC="$(who -m 2>/dev/null | sed -n 's/.*(\([0-9.]*\)).*/\1/p')"
python3 - "$SRC" "$CIDR" <<'PY' || { echo "STOPPED, nothing changed: this session is not from $CIDR (it is from '${SRC:-unknown}'). Connect through the Bastion and run it again."; exit 1; }
import ipaddress, sys
src, net = sys.argv[1], sys.argv[2]
sys.exit(0 if src and ipaddress.ip_address(src) in ipaddress.ip_network(net, strict=False) else 1)
PY

# 2. Add the Bastion accept first, and check it is really there.
iptables -C INPUT -s "$CIDR" -p tcp --dport 22 -j ACCEPT 2>/dev/null || iptables -I INPUT 2 -s "$CIDR" -p tcp --dport 22 -j ACCEPT
iptables -C INPUT -s "$CIDR" -p tcp --dport 22 -j ACCEPT || { echo "STOPPED: could not add the accept for $CIDR"; exit 1; }
netfilter-persistent save
grep -q -- "-s $CIDR -p tcp -m tcp --dport 22 -j ACCEPT" /etc/iptables/rules.v4 \
  || { echo "STOPPED: the accept for $CIDR is not in the saved rules; public SSH left open"; exit 1; }

# 3. Only now remove the public SSH accept, in both forms (setup's, and the plain one a manual restore writes).
PLAIN=(-p tcp -m tcp --dport 22 -j ACCEPT)
for R in PUBLIC PLAIN; do
  declare -n RULE="$R"
  while iptables -C INPUT "${RULE[@]}" 2>/dev/null; do iptables -D INPUT "${RULE[@]}"; done
done
iptables -S INPUT | grep -- "--dport 22" | grep -v -- "-s $CIDR" && { echo "WARNING: another port-22 accept is still there (above); public SSH may still be open"; }
netfilter-persistent save
echo "SSH now only from $CIDR (the Bastion). WireGuard UDP 51820 is the only public port."
echo "Before closing this window: open a SECOND, new Bastion session and log in. If that fails, run: sudo bash lockdown.sh --undo"
