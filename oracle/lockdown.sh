#!/usr/bin/env bash
# Run once SSH over the tunnel works (ssh ubuntu@10.77.0.1 from an admin peer).
# After this, SSH is reachable only from admin peers inside the tunnel; WireGuard is the only open port.
# Then also delete the port 22 ingress rule from the Oracle security list in the console.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
iptables -C INPUT -i wg0 -s 10.77.0.96/27 -p tcp --dport 22 -j ACCEPT 2>/dev/null || iptables -I INPUT 2 -i wg0 -s 10.77.0.96/27 -p tcp --dport 22 -j ACCEPT
while iptables -C INPUT -p tcp -m state --state NEW -m tcp --dport 22 -j ACCEPT 2>/dev/null; do
  iptables -D INPUT -p tcp -m state --state NEW -m tcp --dport 22 -j ACCEPT
done
netfilter-persistent save
echo "SSH now only from admin peers in the tunnel."
