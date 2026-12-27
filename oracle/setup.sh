#!/usr/bin/env bash
# One-time setup of the free Oracle server for the Cesspro router panel.
# Ubuntu 24.04 on VM.Standard.E2.1.Micro. Run once as root:  sudo bash setup.sh
# It installs WireGuard and the worker, hardens SSH, turns on security updates, and opens only WireGuard.
# It does not touch any router. SSH (port 22) stays open until lockdown.sh is run, after SSH over the tunnel works.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
WG_PORT=51820
NET=10.77.0.0/24          # tunnel network: server .1, lodge routers .11-.99 (.15+ join by join file)

echo "== packages and security updates"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get -yq upgrade
apt-get -yq install wireguard-tools python3 unattended-upgrades iptables-persistent
dpkg-reconfigure -fnoninteractive unattended-upgrades

echo "== SSH: keys only, no root login"
cat > /etc/ssh/sshd_config.d/10-cesspro.conf <<'CONF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
CONF
systemctl reload ssh

echo "== WireGuard hub"
umask 077
if [ ! -f /etc/wireguard/wg0.conf ]; then
  KEY="$(wg genkey)"
  cat > /etc/wireguard/wg0.conf <<CONF
[Interface]
Address = 10.77.0.1/24
ListenPort = ${WG_PORT}
PrivateKey = ${KEY}
# Peers are added with add-peer.sh
CONF
fi
umask 022
echo 'net.ipv4.ip_forward=1' > /etc/sysctl.d/90-cesspro.conf
sysctl -q --system
systemctl enable --now wg-quick@wg0

echo "== firewall: add WireGuard, let admins reach routers through the tunnel, nothing else"
# Oracle's image already rejects everything else on INPUT and FORWARD; these rules go in front of that.
iptables -C INPUT -p udp --dport ${WG_PORT} -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p udp --dport ${WG_PORT} -j ACCEPT
iptables -C FORWARD -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT 2>/dev/null || iptables -I FORWARD 1 -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
netfilter-persistent save

echo "== worker"
id cesspro-worker >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin cesspro-worker
install -d -m 755 /opt/cesspro
install -m 755 "$HERE/cesspro-worker.py" /opt/cesspro/cesspro-worker.py
install -d -m 700 /etc/cesspro
# The unit lists these as ReadWritePaths, so they must exist before the worker can start (backup-setup.sh
# adds the per-lodge folders later, with the same owners and modes).
install -d -o root -g root -m 755 /var/lib/cesspro /var/lib/cesspro/drop
install -d -o cesspro-worker -g cesspro-worker -m 700 /var/lib/cesspro/backups /var/lib/cesspro/state
# Router joins (docs/router-join-design.md): the worker's requests and joined routers, and the root helper's answers.
install -d -o cesspro-worker -g cesspro-worker -m 700 /var/lib/cesspro/joins /var/lib/cesspro/state/routers
install -d -o root -g root -m 755 /var/lib/cesspro/joins-done
install -m 644 "$HERE/cesspro-worker.service" /etc/systemd/system/cesspro-worker.service
systemctl daemon-reload
systemctl enable cesspro-worker   # starts once /etc/cesspro/worker.json exists (see README)

echo
echo "Done. Server WireGuard public key (safe to share with Muse, it is public):"
wg show wg0 public-key
echo "Next: open UDP ${WG_PORT} in the Oracle security list, add peers with add-peer.sh, then write /etc/cesspro/worker.json."
