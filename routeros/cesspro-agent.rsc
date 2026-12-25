# Cesspro router panel agent (DRAFT for Muse to review and test on ONE router first).
# RouterOS 7.13 or later (uses :serialize / :deserialize). Tested target: hEX, RouterOS 7.25.
#
# Install (needs Clemence's yes in the project):
#   1. Set the two values below: the site address and this router's key from Admin > Router panel > Router key.
#   2. /import cesspro-agent.rsc   (adds two scripts and two scheduler entries; nothing else is changed)
#
# Rules this agent keeps (from Muse, 24 Dec):
#   - Nothing is written to flash on each cycle: results stay in memory (fetch output=user, global variables).
#   - Failures are silent: no log line every 30 seconds onto a nearly full flash.
#   - Existing profiles, codes and Muse's v3 expiry script are never edited or deleted.
#   - Every fetch checks the site's certificate (check-certificate=yes-without-crl). The router must trust the
#     site's CA: RouterOS 7.25's built-in trust anchors, or import the CA first. Never switch the check off.
#
# The key: it sits in this script and in a global, readable only by this router's admins. Never paste it into
# chat or Slack. Rotate it from Admin > Router panel > Router key whenever anyone with router access leaves.
#
# Both scripts stand down while the tunnel to the Oracle server is up (see routeros/cesspro-tunnel.rsc).
# Every 30 s  cesspro-poll  : GET /api/router/poll -> "-" nothing, "r" send a report, "c" run commands then report.
# Every 30 min cesspro-report: full report (sessions, hotspot users, counters, clock), then any commands it returns.

:local site "https://cesspronet-wifi.vercel.app"
:local key "PASTE_ROUTER_KEY_HERE"

/system script remove [find name~"^cesspro-(poll|report)\$"]
/system scheduler remove [find name~"^cesspro-(poll|report)\$"]

/system script add name=cesspro-report dont-require-permissions=no policy=read,write,test source=(":global cpSite \"$site\"; :global cpKey \"$key\";" . {
  :global cpSite; :global cpKey;
  # Fail-safe only: while the WireGuard tunnel to the Oracle server is up (handshake in the last 3 minutes),
  # the server's worker does this router's reports and commands, so the check-in stays quiet.
  :local wgp [/interface wireguard peers find where interface="wg-cesspro"]
  :if ([:len $wgp] > 0) do={
    :local hs [/interface wireguard peers get ($wgp->0) last-handshake]
    :if ([:len $hs] > 0 && [:totime $hs] < 3m) do={ :return "" }
  }
  :local auth ("Authorization: Bearer " . $cpKey)
  # ---- build the report
  :local sessions [:toarray ""]
  :foreach a in=[/ip hotspot active find] do={
    :local s [/ip hotspot active get $a]
    :set sessions ($sessions, {{"user"=($s->"user"); "mac"=($s->"mac-address"); "address"=($s->"address");
      "uptime"=[:tonum [:totime ($s->"uptime")]]; "bytes_in"=($s->"bytes-in"); "bytes_out"=($s->"bytes-out")}})
  }
  :local users [:toarray ""]
  :foreach u in=[/ip hotspot user find where !default] do={
    :local x [/ip hotspot user get $u]
    :set users ($users, {{"name"=($x->"name"); "profile"=($x->"profile"); "comment"=($x->"comment");
      "disabled"=($x->"disabled"); "bytes_in"=($x->"bytes-in"); "bytes_out"=($x->"bytes-out");
      "limit_bytes_total"=($x->"limit-bytes-total"); "uptime"=[:tonum [:totime ($x->"uptime")]]}})
  }
  :local res [/system resource get]
  :local body [:serialize to=json value={
    "identity"=[/system identity get name]; "version"=($res->"version"); "board"=($res->"board-name");
    "uptime"=[:tonum [:totime ($res->"uptime")]]; "cpu"=($res->"cpu-load");
    "clock"=([/system clock get date] . " " . [/system clock get time]);
    "sessions"=$sessions; "users"=$users }]
  # ---- send it; the reply carries any waiting commands
  :local reply
  :do {
    :set reply ([/tool fetch url=($cpSite . "/api/router/report") http-method=post http-header-field=($auth . ",Content-Type: application/json")
      http-data=$body check-certificate=yes-without-crl output=user as-value]->"data")
  } on-error={ :return "" }
  :local cmds ([:deserialize from=json value=$reply]->"commands")
  # Ids already run since boot (in memory only), so a command offered twice never runs twice.
  :global cpDone
  :if ([:typeof $cpDone] != "array") do={ :set cpDone [:toarray ""] }
  :foreach c in=$cmds do={
    :local ok true; :local msg "done"
    :local p ($c->"payload"); :local kind ($c->"kind")
    # Payload values are only ever passed as values to commands below, never run as script text.
    :if ([:len [:find $cpDone ($c->"id")]] > 0) do={ :set kind "already-done"; :set msg "already run" }
    # Anything this script does not know (for example service_set, which only the tunnel worker runs) fails, never "done".
    :if ([:len [:find {"already-done";"disable_user";"enable_user";"kick";"top_up";"create_users"} $kind]] = 0) do={ :set ok false; :set msg "this command needs the tunnel worker" }
    :do {
      :if ($kind = "disable_user") do={
        /ip hotspot user set [find name=($p->"name")] disabled=yes
        /ip hotspot active remove [find user=($p->"name")]
      }
      :if ($kind = "enable_user") do={ /ip hotspot user set [find name=($p->"name")] disabled=no }
      :if ($kind = "kick") do={ /ip hotspot active remove [find user=($p->"name")] }
      :if ($kind = "top_up") do={
        :local id [/ip hotspot user find name=($p->"name")]
        :if ([:len $id] = 0) do={ :set msg "no such code on this router"; :error $msg }
        :local mb [:tonum ($p->"add_mb")]
        :if ($mb > 0) do={
          :local lim [/ip hotspot user get $id limit-bytes-total]
          :if ([:len $lim] > 0 && $lim > 0) do={ /ip hotspot user set $id limit-bytes-total=($lim + $mb * 1048576) }
        }
        :local mins [:tonum ($p->"add_minutes")]
        :if ($mins > 0) do={
          # Moving the EXP stamp and its expiry alarm belongs to Muse's v3 script.
          :if ([:len [/system script find name="cesspro-extend"]] = 0) do={ :set msg "time top-up needs the cesspro-extend script (Muse)"; :error $msg }
          :global cpExtendName ($p->"name"); :global cpExtendMinutes $mins
          /system script run cesspro-extend
        }
      }
      :if ($kind = "create_users") do={
        :foreach n in=($p->"names") do={
          :if ([:len [/ip hotspot user find name=$n]] > 0) do={ :set msg ("code already on router: " . $n . " (nothing was added)"); :error $msg }
        }
        :foreach n in=($p->"names") do={ /ip hotspot user add name=$n profile=($p->"profile") comment=($p->"comment") }
      }
    } on-error={ :set ok false; :if ($msg = "done") do={ :set msg "router refused the command" } }
    :if ($kind != "already-done") do={
      :set cpDone ($cpDone, ($c->"id"))
      :if ([:len $cpDone] > 100) do={ :set cpDone [:pick $cpDone ([:len $cpDone] - 100) [:len $cpDone]] }
    }
    :do {
      /tool fetch url=($cpSite . "/api/router/commands") http-method=post http-header-field=($auth . ",Content-Type: application/json")
        http-data=[:serialize to=json value={"id"=($c->"id"); "ok"=$ok; "result"=$msg}] check-certificate=yes-without-crl output=user as-value
    } on-error={}
  }
  # anything that changed is reported straight away on the next poll cycle
  :if ([:len $cmds] > 0) do={ :global cpReportSoon true }
})

/system script add name=cesspro-poll dont-require-permissions=no policy=read,write,test source=(":global cpSite \"$site\"; :global cpKey \"$key\";" . {
  :global cpSite; :global cpKey; :global cpReportSoon
  # Fail-safe only: while the WireGuard tunnel to the Oracle server is up (handshake in the last 3 minutes),
  # the server's worker does this router's reports and commands, so the check-in stays quiet.
  :local wgp [/interface wireguard peers find where interface="wg-cesspro"]
  :if ([:len $wgp] > 0) do={
    :local hs [/interface wireguard peers get ($wgp->0) last-handshake]
    :if ([:len $hs] > 0 && [:totime $hs] < 3m) do={ :return "" }
  }
  :local flag "-"
  :do {
    :set flag ([/tool fetch url=($cpSite . "/api/router/poll") http-header-field=("Authorization: Bearer " . $cpKey) check-certificate=yes-without-crl output=user as-value]->"data")
  } on-error={ :return "" }
  :if ($flag = "c" || $flag = "r" || $cpReportSoon = true) do={
    :set cpReportSoon false
    /system script run cesspro-report
  }
})

/system scheduler add name=cesspro-poll interval=30s start-time=startup on-event="/system script run cesspro-poll" policy=read,write,test
/system scheduler add name=cesspro-report interval=30m start-time=startup on-event="/system script run cesspro-report" policy=read,write,test
