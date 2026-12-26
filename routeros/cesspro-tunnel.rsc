# Cesspro tunnel to the free Oracle server (DRAFT for Muse; one router first, and only after Clemence's yes).
# RouterOS 7.25 on hEX. Adds things only: one WireGuard interface, a local CA and one certificate, one user group and user,
# and firewall rules for the tunnel (added first; the script stops if they are not in place). It edits no hotspot profile, code, script or existing rule.
#
# Before running (Gilfoyle's checklist):
#   - Take a backup and an export and keep them OFF the router (download, then delete the files).
#   - Check the hotspot login still works afterwards.
#   - If telnet, ftp or api (8728) is reachable from the WAN, close it at once. Turn off unused services before a
#     second router gets the tunnel. Leave plain www alone until Muse's check shows it is unused.
# The REST API is served by the www-ssl service, moved here to port 8443 so it never clashes with the reverse-proxy
# service some routers already run on 443 (leave that one alone). This script limits www-ssl to the tunnel network, so make sure
# nobody uses WebFig over HTTPS from the LAN or through MKController first (Muse's look-only check says).
#
# Fill in the three values, paste into the terminal, then:
#   - send the router's WireGuard public key (printed at the end; it is public) to whoever runs add-peer.sh;
#   - copy the API password printed at the end straight into the server's worker.json over SSH. Never into chat or Slack.

# Paste everything from the "{" below to the closing "}" as ONE piece: terminal :local values only last inside braces.
{
:local server "ORACLE_PUBLIC_IP"
:local serverKey "ORACLE_WG_PUBLIC_KEY"
:local me "10.77.0.12"

# Stop at once if an earlier run left anything behind (undo it first with cesspro-tunnel-undo.rsc).
:if ([:len [/interface wireguard find where name="wg-cesspro"]] > 0 || [:len [/certificate find where name~"^cesspro-"]] > 0 || [:len [/user find where name="cesspro-api"]] > 0) do={ :error "cesspro: an earlier run is still here; run cesspro-tunnel-undo.rsc first" }

/interface wireguard add name=wg-cesspro listen-port=13231 comment="cesspro tunnel"
/interface wireguard peers add interface=wg-cesspro public-key=$serverKey endpoint-address=$server endpoint-port=51820 \
  allowed-address=10.77.0.0/24 persistent-keepalive=25s comment="cesspro oracle"
/ip address add address=($me . "/24") interface=wg-cesspro comment="cesspro tunnel"

# Firewall. New rules go to the top of their chain (or simply in, if the chain is empty).
# Input: only the worker (10.77.0.1) reaches the API through the tunnel; nothing else on the tunnel is accepted.
:local first [/ip firewall filter find where chain=input dynamic=no]
:if ([:len $first] > 0) do={
  /ip firewall filter add chain=input in-interface=wg-cesspro action=drop comment="cesspro tunnel: nothing else" place-before=($first->0)
} else={ /ip firewall filter add chain=input in-interface=wg-cesspro action=drop comment="cesspro tunnel: nothing else" }
:local drop [/ip firewall filter find where comment="cesspro tunnel: nothing else"]
/ip firewall filter add chain=input in-interface=wg-cesspro src-address=10.77.0.1 protocol=tcp dst-port=8443 action=accept place-before=($drop->0) comment="cesspro worker API"
# Forward: nothing crosses between the tunnel and the lodge network, either way (guests never see the tunnel,
# and the server can never reach a guest's device).
:local fwd [/ip firewall filter find where chain=forward dynamic=no]
:if ([:len $fwd] > 0) do={
  /ip firewall filter add chain=forward in-interface=wg-cesspro action=drop comment="cesspro tunnel: no forwarding" place-before=($fwd->0)
} else={ /ip firewall filter add chain=forward in-interface=wg-cesspro action=drop comment="cesspro tunnel: no forwarding" }
:set fwd [/ip firewall filter find where chain=forward dynamic=no]
/ip firewall filter add chain=forward out-interface=wg-cesspro action=drop comment="cesspro tunnel: no forwarding" place-before=($fwd->0)

# Stop here, before any service or user changes, if the drop rules are not in place.
:if ([:len [/ip firewall filter find where comment="cesspro tunnel: nothing else"]] != 1) do={ :error "cesspro: input drop rule missing, stopping" }
:if ([:len [/ip firewall filter find where comment="cesspro tunnel: no forwarding"]] != 2) do={ :error "cesspro: forward drop rules missing, stopping" }

# Certificate for the API; the worker pins its fingerprint. RouterOS 7 signs a server certificate only with a CA, so
# make a small local CA on this router first (it signs this one certificate and nothing else), then the API certificate.
/certificate add name=cesspro-ca common-name=("cesspro-ca-" . $me) key-usage=key-cert-sign,crl-sign days-valid=3650
/certificate sign cesspro-ca
:local n 0
:while ([:len [/certificate find where name="cesspro-ca" private-key=yes]] = 0 && $n < 30) do={ :delay 1s; :set n ($n + 1) }
:if ([:len [/certificate find where name="cesspro-ca" private-key=yes]] = 0) do={ :error "cesspro: local CA was not signed, stopping" }
/certificate add name=cesspro-api common-name=$me subject-alt-name=("IP:" . $me) key-usage=digital-signature,key-encipherment,tls-server days-valid=3650
/certificate sign cesspro-api ca=cesspro-ca
:set n 0
:while ([:len [/certificate find where name="cesspro-api" private-key=yes]] = 0 && $n < 30) do={ :delay 1s; :set n ($n + 1) }
:if ([:len [/certificate find where name="cesspro-api" private-key=yes]] = 0) do={ :error "cesspro: API certificate was not signed, stopping" }
# One command, so if RouterOS refuses any part (for example the address limit), www-ssl stays as it was (off).
# RouterOS 7.24+ calls the address limit "available-from" (the old name "address" is deprecated and no longer reads back).
/ip service set www-ssl certificate=cesspro-api available-from=10.77.0.0/24 port=8443 disabled=no
:if ([/ip service get www-ssl disabled] || [:tostr [/ip service get www-ssl available-from]] != "10.77.0.0/24") do={ /ip service set www-ssl disabled=yes; :error "cesspro: www-ssl is not limited to the tunnel; turned it off again, stopping before the API user" }

# API user: hotspot read and write through REST only. No policy, sensitive, ssh, ftp, reboot or winbox rights.
/user group add name=cesspro-api policy=read,write,api,rest-api comment="cesspro worker"
:local pw [:rndstr length=32 from="ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"]
/user add name=cesspro-api group=cesspro-api address=10.77.0.1/32 password=$pw comment="cesspro worker, from the Oracle server only"
:if ([:tostr [/user get cesspro-api address]] != "10.77.0.1/32") do={ /user remove [find where name="cesspro-api"]; /user group remove [find where name="cesspro-api"]; /ip service set www-ssl disabled=yes; :error "cesspro: API user is not limited to the Oracle server; removed it and turned www-ssl off, stopping" }

:put ("Router WireGuard public key: " . [/interface wireguard get wg-cesspro public-key])
:put ("Certificate SHA-256: " . [/certificate get cesspro-api fingerprint])
:put ("API password (copy into worker.json over SSH, then clear the screen): " . $pw)
}
