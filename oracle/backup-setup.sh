#!/usr/bin/env bash
# Adds one lodge router to the weekly backup drop box on the Oracle server (design: docs/agent-and-2fa-design.md, 4b).
#   sudo bash backup-setup.sh <bastion-subnet-cidr> <slug> <router-tunnel-ip> [--sha1]
#   e.g. sudo bash backup-setup.sh 10.0.0.0/24 lospino-d 10.77.0.12
# The router pushes its encrypted .backup over SFTP, inside the tunnel, into its own drop box; the worker moves it
# out at once, encrypts it with age and deletes the plain file. Prints the drop-box password ONCE: Muse types it into
# the router's cesspro-backup script, never into chat or Slack. Re-running for the same slug makes a new password.
# --sha1 adds hmac-sha1 at the END of the SSH MAC list, only if RouterOS's SFTP can't do sha2 (Muse checks first).
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
BASTION="${1:-}"; SLUG="${2:-}"; IP="${3:-}"; SHA1="${4:-}"
[[ "$BASTION" =~ ^(10|172|192)\.[0-9]+\.[0-9]+\.[0-9]+/[0-9]+$ ]] || { echo "first: the Bastion subnet CIDR (private)"; exit 1; }
[[ "$SLUG" =~ ^[a-z0-9-]{1,40}$ ]] || { echo "second: a short lodge name such as lospino-d"; exit 1; }
[[ "$IP" =~ ^10\.77\.0\.(1[1-9]|[2-9][0-9])$ ]] || { echo "third: the router's tunnel address, 10.77.0.11 to 10.77.0.99"; exit 1; }
[ -z "$SHA1" ] || [ "$SHA1" = "--sha1" ] || { echo "fourth (optional): --sha1"; exit 1; }
# This limits the admin's SSH login to the Bastion subnet, so it locks access: Clemence's yes first, and it only
# runs from a session that already comes in through the Bastion (otherwise it could shut the admin out).
SRC="${SSH_CLIENT%% *}"
[ -z "$SRC" ] && SRC="$(who -m 2>/dev/null | sed -n 's/.*(\([0-9.]*\)).*/\1/p')"
python3 - "$SRC" "$BASTION" <<'PY' || { echo "STOPPED, nothing changed: this session is not from $BASTION (it is from '${SRC:-unknown}'). Connect through the Bastion first."; exit 1; }
import ipaddress, sys
src, net = sys.argv[1], sys.argv[2]
sys.exit(0 if src and ipaddress.ip_address(src) in ipaddress.ip_network(net, strict=False) else 1)
PY
command -v age >/dev/null || apt-get -yq install age
USER_NAME="bk-$SLUG"
LIST=/etc/cesspro/backup-routers   # one "slug ip" per line; the sshd rules are rebuilt from it
CONF=/etc/ssh/sshd_config.d/50-cesspro-backup.conf
SHA1_FLAG=/etc/cesspro/backup-sha1   # once --sha1 is given it stays on for every router; delete this file to drop it
[ "$SHA1" = "--sha1" ] && touch "$SHA1_FLAG"

echo "== folders"
install -d -o root -g root -m 755 /var/lib/cesspro /var/lib/cesspro/drop "/var/lib/cesspro/drop/$SLUG"
install -d -o cesspro-worker -g cesspro-worker -m 700 /var/lib/cesspro/backups /var/lib/cesspro/state "/var/lib/cesspro/backups/$SLUG"

echo "== drop-box user $USER_NAME (SFTP only, no shell)"
id "$USER_NAME" >/dev/null 2>&1 || useradd --system --no-create-home --home-dir / --shell /usr/sbin/nologin "$USER_NAME"
# incoming/: the router writes, the worker reads and deletes. setgid so files belong to the worker's group.
install -d -o "$USER_NAME" -g cesspro-worker -m 2770 "/var/lib/cesspro/drop/$SLUG/incoming"
PASS="$(head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 28)"
echo "$USER_NAME:$PASS" | chpasswd

echo "== sshd rules"
touch "$LIST"; chmod 600 "$LIST"
grep -v "^$SLUG " "$LIST" > "$LIST.new" || true
echo "$SLUG $IP" >> "$LIST.new"; mv "$LIST.new" "$LIST"
OLD="$(mktemp)"; [ -f "$CONF" ] && cp "$CONF" "$OLD"
ADMIN_USER="${SUDO_USER:-ubuntu}"
{
  echo "# Made by backup-setup.sh. Routers may only ever log in as their own bk- user, from their own tunnel address."
  # AllowUsers: the admin login only from the Bastion subnet, each router user only from its /32.
  printf 'AllowUsers %s@%s' "$ADMIN_USER" "$BASTION"
  while read -r s ip; do printf ' bk-%s@%s' "$s" "$ip"; done < "$LIST"
  echo
  [ -f "$SHA1_FLAG" ] && echo "# Only because RouterOS SFTP can't do sha2 yet: remove once it can." && \
    echo "MACs hmac-sha2-512-etm@openssh.com,hmac-sha2-256-etm@openssh.com,umac-128-etm@openssh.com,hmac-sha2-512,hmac-sha2-256,hmac-sha1"
  while read -r s ip; do
    cat <<CONF
Match User bk-$s Address $ip/32
    PasswordAuthentication yes
    ChrootDirectory /var/lib/cesspro/drop/$s
    ForceCommand internal-sftp -u 0027
    AllowTcpForwarding no
    AllowAgentForwarding no
    AllowStreamLocalForwarding no
    PermitTunnel no
    PermitTTY no
    X11Forwarding no
CONF
  done < "$LIST"
  echo "# Close the last Match block so nothing after this file is caught by it."
  echo "Match all"
} > "$CONF"
if ! sshd -t; then
  echo "sshd refused the new rules; putting the old ones back"
  if [ -s "$OLD" ]; then cp "$OLD" "$CONF"; else rm -f "$CONF"; fi
  exit 1
fi
systemctl reload ssh

echo "== firewall: SSH from this router's tunnel address only"
iptables -C INPUT -i wg0 -s "$IP/32" -p tcp --dport 22 -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -i wg0 -s "$IP/32" -p tcp --dport 22 -j ACCEPT
netfilter-persistent save

echo
echo "Done. Drop-box login for the $SLUG router (shown once; Muse types it into the router script, never chat or Slack):"
echo "  user: $USER_NAME   password: $PASS"
echo "Check for Gilfoyle: iptables -S INPUT | grep -c 'dport 22'"
