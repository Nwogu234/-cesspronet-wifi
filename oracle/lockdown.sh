#!/usr/bin/env bash
# Close public SSH. After this, SSH reaches the server only through Oracle's free Bastion service.
# Usage: sudo bash lockdown.sh <subnet CIDR the Bastion targets, e.g. 10.0.0.0/24>
# Run it from a Bastion session (not the public IP), so you prove the new way in works first.
# Then, in the console, replace the security list's "TCP 22 from 0.0.0.0/0" rule with "TCP 22 from <that CIDR>".
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
CIDR="${1:-}"
[[ "$CIDR" =~ ^(10|172|192)\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}/(1[6-9]|2[0-9])$ ]] \
  || { echo "give the Bastion's private subnet CIDR, e.g. 10.0.0.0/24"; exit 1; }
iptables -C INPUT -s "$CIDR" -p tcp --dport 22 -j ACCEPT 2>/dev/null || iptables -I INPUT 2 -s "$CIDR" -p tcp --dport 22 -j ACCEPT
while iptables -C INPUT -p tcp -m state --state NEW -m tcp --dport 22 -j ACCEPT 2>/dev/null; do
  iptables -D INPUT -p tcp -m state --state NEW -m tcp --dport 22 -j ACCEPT
done
netfilter-persistent save
echo "SSH now only from $CIDR (the Bastion). WireGuard UDP 51820 is the only public port."
