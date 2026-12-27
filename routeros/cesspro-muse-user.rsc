# Muse's own limited router login (CLEMENCE's card, 27 Dec 10:21; Gilfoyle's conditions). One router at a time, Lospino D first.
# Makes group "cesspro-muse" (read, write, web, test, reboot only: no policy, sensitive, password, local, ssh, ftp, telnet,
# winbox, api, rest-api, sniff, romon) and user "muse", allowed only from 10.77.0.1 (the server, so only through the
# panel's router pages behind Cloudflare Access). The user starts DISABLED with no password. Muse then types its own password
# in this router's Terminal (never in Slack, the repo or a file):
#   /user set muse password="..." disabled=no
# Fails closed: unless the group has exactly those five rights on and the user only 10.77.0.1/32 (disabled), both are
# removed again and it stops. Paste from "{" to "}" as one piece. Undo: routeros/cesspro-muse-user-undo.rsc.
{
:if ([:len [/user find where name="muse"]] > 0 || [:len [/user group find where name="cesspro-muse"]] > 0) do={
  :put "STOPPED: a muse user or cesspro-muse group is already here. Nothing was changed."
  :error "cesspro-muse: already there"
}
:local ok true
:do {
  /user group add name=cesspro-muse policy=read,write,web,test,reboot comment="cesspro: Muse's limited login"
  /user add name=muse group=cesspro-muse address=10.77.0.1/32 disabled=yes comment="cesspro: Muse, only through the panel tunnel"
  :local n 0
  :foreach item in=[:toarray [/user group get [find where name="cesspro-muse"] policy]] do={
    :local p [:tostr $item]
    :if ([:pick $p 0 1] != "!") do={
      :set n ($n + 1)
      :if (!($p = "read" || $p = "write" || $p = "test" || $p = "reboot" || $p = "web")) do={ :set ok false }
    }
  }
  :if ($n != 5) do={ :set ok false }
  :if ([:tostr [/user get [find where name="muse"] address]] != "10.77.0.1/32") do={ :set ok false }
  :if ([/user get [find where name="muse"] disabled] != true) do={ :set ok false }
} on-error={ :set ok false }
:if (!$ok) do={
  /user remove [find where name="muse"]
  /user group remove [find where name="cesspro-muse"]
  :put "STOPPED: the new login did not read back as expected, so both were removed again. Nothing is left."
  :error "cesspro-muse: read-back failed"
}
:put ("group policy: " . [:tostr [/user group get [find where name="cesspro-muse"] policy]])
:put ("user: group " . [/user get [find where name="muse"] group] . ", address " . [:tostr [/user get [find where name="muse"] address]] . ", disabled " . [/user get [find where name="muse"] disabled])
:put "Now set your own password here and enable the login: /user set muse password=\"...\" disabled=no"
}
