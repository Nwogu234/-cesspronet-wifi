#!/usr/bin/env bash
# Adds one WireGuard peer: a lodge router. People never get peers (they use the Cesspro admin site).
#   sudo bash add-peer.sh <name> <tunnel-address> <public-key>
# Routers use 10.77.0.11-.99 only (.15 and up are normally handed out by router joins). Each peer gets exactly one /32.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
NAME="$1"; ADDR="$2"; PUB="$3"
[[ "$NAME" =~ ^[A-Za-z0-9_-]{1,32}$ ]] || { echo "name: letters, digits, - and _ only"; exit 1; }
[[ "$ADDR" =~ ^10\.77\.0\.(1[1-9]|[2-9][0-9])$ ]] || { echo "address must be 10.77.0.11-99 (routers only)"; exit 1; }
[[ "$PUB" =~ ^[A-Za-z0-9+/]{42,43}=$ ]] || { echo "that does not look like a WireGuard public key"; exit 1; }
grep -q "AllowedIPs = ${ADDR}/32" /etc/wireguard/wg0.conf && { echo "${ADDR} is already used"; exit 1; }
printf '\n[Peer]\n# %s\nPublicKey = %s\nAllowedIPs = %s/32\n' "$NAME" "$PUB" "$ADDR" >> /etc/wireguard/wg0.conf
wg syncconf wg0 <(wg-quick strip wg0)
echo "added ${NAME} at ${ADDR}"
