# Undo a part-run of cesspro-tunnel.rsc. Removes ONLY what that script adds (matched by its exact names and comments).
# Touches no hotspot, code, user other than cesspro-api, or rule without a "cesspro" comment. www-ssl is turned off only if it uses our cesspro-api certificate.
# Paste from "{" to "}" as one piece, in Safe Mode; then check guest login and commit Safe Mode.
{
/user remove [find where name="cesspro-api"]
/user group remove [find where name="cesspro-api"]
:if ([/ip service get www-ssl certificate] = "cesspro-api") do={ /ip service set www-ssl disabled=yes certificate=none }
/certificate remove [find where name="cesspro-api"]
/certificate remove [find where name="cesspro-ca"]
/ip firewall filter remove [find where comment="cesspro worker API"]
/ip firewall filter remove [find where comment="cesspro tunnel: nothing else"]
/ip firewall filter remove [find where comment="cesspro tunnel: no forwarding"]
/ip address remove [find where comment="cesspro tunnel"]
/interface wireguard peers remove [find where comment="cesspro oracle"]
/interface wireguard remove [find where name="wg-cesspro"]
:put ("cesspro items left (all must be 0): wg " . [:len [/interface wireguard find where name="wg-cesspro"]] . ", addr " . [:len [/ip address find where comment="cesspro tunnel"]] . ", rules " . [:len [/ip firewall filter find where (comment="cesspro worker API" || comment="cesspro tunnel: nothing else" || comment="cesspro tunnel: no forwarding")]] . ", certs " . [:len [/certificate find where name~"^cesspro-"]] . ", user " . [:len [/user find where name="cesspro-api"]])
}
