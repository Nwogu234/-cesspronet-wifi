# Give the cesspro-api user a new random password, when the one the tunnel script printed was lost.
# Changes only that user's password: not its group, its address limit (10.77.0.1/32) or anything else.
# Paste from "{" to "}" as one piece in one Safe Mode session. Copy the password straight into
# add-router.py on the server (never into chat or Slack), then clear the screen and commit Safe Mode.
{
:if ([:len [/user find where name="cesspro-api"]] != 1) do={ :error "cesspro: no cesspro-api user here, stopping" }
:if ([:tostr [/user get cesspro-api address]] != "10.77.0.1/32") do={ :error "cesspro: cesspro-api is not limited to the Oracle server, stopping (tell Claude)" }
:local pw [:rndstr length=32 from="ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"]
/user set [find where name="cesspro-api"] password=$pw
:put ("New API password (copy into add-router.py over SSH, then clear the screen): " . $pw)
}
